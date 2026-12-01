// Źródła feedu. Działa w APK (CapacitorHttp omija CORS) i na desktopie (przez /proxy serwera).
"use strict";

const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const MAX_TEXT = 240;

async function get(url, { json = false, headers = {} } = {}) {
  const u = NATIVE ? url : "/proxy?url=" + encodeURIComponent(url);
  const r = await fetch(u, { headers });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return json ? r.json() : r.text();
}
const getJSON = (url, headers) => get(url, { json: true, headers });

function strip(s) {
  if (!s) return "";
  const d = new DOMParser().parseFromString(String(s), "text/html");
  return (d.body.textContent || "").replace(/\s+/g, " ").trim();
}
function clip(s, n = MAX_TEXT) {
  s = strip(s);
  return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
}
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
const domain = (u) => { try { return new URL(u).hostname.replace(/^(www|m)\./, ""); } catch { return ""; } };
const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Jedna karta feedu.
 * src     — nazwa źródła („społeczność”), np. „RMF24”
 * sub     — dopisek przy źródle, np. „Filozofia” dla StackExchange
 * score   — punkty/głosy/gwiazdki (null, gdy źródło ich nie ma)
 * comments— liczba komentarzy/odpowiedzi (null, gdy brak)
 * time    — znacznik czasu w ms (0, gdy nieznany)
 * link    — adres treści, którą czytnik pokaże (domena idzie pod tytuł)
 */
function item(src, cat, o = {}) {
  const url = o.url || "";
  return {
    id: hash(src + "|" + (url || (o.title || "") + (o.text || ""))),
    src, sub: o.sub || "", cat,
    title: clip(o.title || "", 220), text: clip(o.text || ""),
    url, img: o.img || "", author: o.author || "",
    score: o.score ?? null, scoreLabel: o.scoreLabel || "pkt", comments: o.comments ?? null,
    time: toMs(o.time), tags: [...new Set((o.tags || []).map((t) => String(t).toLowerCase()))].slice(0, 4),
    domain: domain(o.link || url),
    read: o.read || (url ? { type: "article", url } : null),
  };
}
const today = () => new Date();
const pad = (n) => String(n).padStart(2, "0");

// --- RSS / Atom ---------------------------------------------------------------
// opts.readable=false: karta bez czytnika (dotknięcie otwiera stronę), np. Wykop,
// gdzie RSS i HTML nie podają linku do oryginalnego artykułu.
async function rss(url, src, cat, limit = 15, opts = {}) {
  const xml = new DOMParser().parseFromString(await get(url), "text/xml");
  const entries = [...xml.querySelectorAll("item, entry")].slice(0, limit);
  return entries.map((e) => {
    const q = (sel) => e.querySelector(sel)?.textContent || "";
    const title = q("title");
    const link = q("link") || e.querySelector("link")?.getAttribute("href") || "";
    let desc = q("description") || q("summary");
    if (strip(desc) === strip(title)) desc = "";
    let img = "";
    for (const c of e.children) {
      const tag = c.localName;
      if (["content", "thumbnail", "enclosure"].includes(tag) && c.getAttribute("url")) {
        const t = c.getAttribute("type") || "image";
        if (t.startsWith("image") || tag === "thumbnail") { img = c.getAttribute("url"); break; }
      }
    }
    if (!img) img = /<img[^>]+src="([^"]+)"/.exec(desc)?.[1] || "";
    const tags = [...e.querySelectorAll("category")].map((c) => c.textContent.trim()).filter((t) => t && t.length < 25);
    const read = opts.readable === false ? { type: "link" } : null;
    return item(src, cat, {
      title, text: desc, url: link.trim(), img, read, tags,
      time: q("pubDate") || q("updated") || q("published") || q("date"),
    });
  });
}

// --- Źródła -------------------------------------------------------------------
async function srcHN() {
  const d = await getJSON("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=25");
  return d.hits.map((h) => item("Hacker News", "tech", {
    title: h.title,
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    score: h.points || 0, comments: h.num_comments || 0, time: h.created_at_i, author: h.author,
    read: { type: "hn", id: h.objectID, url: h.url },
  }));
}

async function srcAskHN() {
  const since = Math.floor(Date.now() / 1000) - 14 * 86400;
  const d = await getJSON(`https://hn.algolia.com/api/v1/search?tags=ask_hn&numericFilters=points%3E40,created_at_i%3E${since}&hitsPerPage=15`);
  return d.hits.map((h) => item("Ask HN", "mysli", {
    title: h.title.replace(/^Ask HN:\s*/, ""), text: h.story_text,
    url: `https://news.ycombinator.com/item?id=${h.objectID}`,
    score: h.points || 0, comments: h.num_comments || 0, time: h.created_at_i, author: h.author,
    read: { type: "hn", id: h.objectID },
  }));
}

const SE_SITES = {
  philosophy: "Filozofia", history: "Historia", physics: "Fizyka", english: "Język angielski",
  cogsci: "Psychologia", skeptics: "Sceptycy", worldbuilding: "Worldbuilding", travel: "Podróże",
  cooking: "Gotowanie", linguistics: "Lingwistyka", astronomy: "Astronomia", biology: "Biologia",
  money: "Pieniądze", workplace: "Praca", interpersonal: "Relacje", lifehacks: "Lifehacki", scifi: "Sci-fi",
};
async function srcStackExchange() {
  const res = await Promise.allSettled(Object.keys(SE_SITES).map(async (site) => {
    const d = await getJSON(`https://api.stackexchange.com/2.3/questions?order=desc&sort=hot&site=${site}&pagesize=4&filter=withbody`);
    return (d.items || []).map((q) => item("Pytania", "mysli", {
      sub: SE_SITES[site], title: q.title, text: q.body, url: q.link,
      score: q.score || 0, scoreLabel: "głosów", comments: q.answer_count || 0,
      time: q.creation_date, author: strip(q.owner?.display_name), tags: q.tags,
      read: { type: "se", site, id: q.question_id },
    }));
  }));
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

const wikiUrl = (lang, title) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

async function srcWikiFeatured() {
  const t = today();
  const d = await getJSON(`https://en.wikipedia.org/api/rest_v1/feed/featured/${t.getFullYear()}/${pad(t.getMonth() + 1)}/${pad(t.getDate())}`);
  const out = [];
  const midnight = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  for (const x of (d.dyk || []).slice(0, 10)) {
    // Pogrubiony link w "Did you know" to temat — po niego sięga czytnik.
    const m = /<b>\s*<a[^>]*title="([^"]+)"/.exec(x.html || "");
    out.push(item("Czy wiesz, że…", "ciekawostki", {
      text: x.html || x.text, time: midnight,
      url: m ? wikiUrl("en", m[1]) : "",
      read: m ? { type: "wiki", lang: "en", title: m[1] } : { type: "none" },
    }));
  }
  for (const x of (d.onthisday || []).slice(0, 8)) {
    const p = (x.pages || [])[0] || {};
    out.push(item("Tego dnia", "ciekawostki", {
      sub: String(x.year || ""), title: x.text, time: midnight,
      url: p.content_urls?.desktop?.page || "", img: p.thumbnail?.source || "",
      read: p.title ? { type: "wiki", lang: "en", title: p.title } : { type: "none" },
    }));
  }
  for (const x of (d.news || []).slice(0, 6)) {
    const p = (x.links || [])[0];
    out.push(item("Świat", "newsy", {
      title: x.story, url: p?.content_urls?.desktop?.page || "", time: midnight,
      img: p?.thumbnail?.source || "",
      read: p ? { type: "wiki", lang: "en", title: p.title } : { type: "none" },
    }));
  }
  const tfa = d.tfa;
  if (tfa) out.push(item("Artykuł dnia", "ciekawostki", {
    title: tfa.titles?.normalized, text: tfa.extract, time: midnight,
    url: tfa.content_urls?.desktop?.page || "", img: tfa.thumbnail?.source || "",
    read: { type: "wiki", lang: "en", title: tfa.title },
  }));
  return out;
}

async function srcFacts() {
  const res = await Promise.allSettled(Array.from({ length: 8 }, () =>
    getJSON("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en")));
  return res.filter((r) => r.status === "fulfilled")
    .map((r) => item("Bezużyteczny fakt", "ciekawostki", { text: r.value.text, read: { type: "none" } }));
}

async function srcQuotes() {
  const d = await getJSON("https://zenquotes.io/api/quotes");
  return d.slice(0, 15).map((q) => item("Cytat", "mysli", { text: `„${q.q}”`, author: q.a, read: { type: "none" } }));
}

async function srcXkcd() {
  const d = await getJSON("https://xkcd.com/info.0.json");
  return [item("xkcd", "ciekawostki", {
    title: d.title, text: d.alt, url: `https://xkcd.com/${d.num}/`, img: d.img,
    time: new Date(+d.year, +d.month - 1, +d.day).getTime(), read: { type: "none" },
  })];
}

async function srcGitHub() {
  const since = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
  const d = await getJSON(`https://api.github.com/search/repositories?q=created:%3E${since}&sort=stars&order=desc&per_page=12`);
  return (d.items || []).map((r) => item("GitHub", "tech", {
    sub: "nowe i gorące", title: r.full_name, text: r.description || "", url: r.html_url,
    score: r.stargazers_count, scoreLabel: "★", time: r.created_at, author: r.owner?.login,
    tags: [r.language, ...(r.topics || [])].filter(Boolean),
    read: { type: "gh", repo: r.full_name },
  }));
}

async function srcLobsters() {
  const d = await getJSON("https://lobste.rs/hottest.json");
  return d.slice(0, 12).map((x) => item("Lobsters", "tech", {
    title: x.title, text: x.description_plain, url: x.url || x.short_id_url,
    score: x.score, comments: x.comment_count, time: x.created_at, tags: x.tags,
    author: x.submitter_user?.username || x.submitter_user,
  }));
}

const SOURCES = {
  hn: srcHN, ask_hn: srcAskHN, stackexchange: srcStackExchange, wiki: srcWikiFeatured,
  facts: srcFacts, quotes: srcQuotes, xkcd: srcXkcd, github: srcGitHub, lobsters: srcLobsters,
  rmf24: () => rss("https://www.rmf24.pl/feed", "RMF24", "newsy"),
  tvn24: () => rss("https://tvn24.pl/najnowsze.xml", "TVN24", "newsy"),
  bankier: () => rss("https://www.bankier.pl/rss/wiadomosci.xml", "Bankier", "newsy", 10),
  bbc: () => rss("https://feeds.bbci.co.uk/news/world/rss.xml", "BBC World", "newsy"),
  wykop: () => rss("https://www.wykop.pl/rss", "Wykop", "newsy", 25, { readable: false }),
  atlas: () => rss("https://www.atlasobscura.com/feeds/latest", "Atlas Obscura", "ciekawostki", 10),
  nautilus: () => rss("https://nautil.us/feed/", "Nautilus", "ciekawostki", 8),
};

async function collectAll() {
  const names = Object.keys(SOURCES);
  const res = await Promise.allSettled(names.map((n) => SOURCES[n]()));
  const stats = {}, seen = new Set(), items = [];
  res.forEach((r, i) => {
    if (r.status === "rejected") console.warn("[drobne] źródło padło:", names[i], r.reason);
    const list = r.status === "fulfilled" ? r.value : [];
    stats[names[i]] = list.length;
    for (const x of list) if (!seen.has(x.id)) { seen.add(x.id); items.push(x); }
  });
  return { items, stats, ts: Date.now() };
}

window.Drobne = { NATIVE, get, getJSON, strip, collectAll, wikiUrl };
