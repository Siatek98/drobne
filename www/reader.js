// Czytnik: pełny tekst wewnątrz aplikacji zamiast otwierania strony.
"use strict";

(() => {
  const { getJSON, get, wikiUrl } = window.Drobne;

  // --- Sanityzacja HTML (whitelist) -----------------------------------------
  const ALLOWED = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE",
    "EM", "STRONG", "B", "I", "U", "A", "IMG", "FIGURE", "FIGCAPTION", "BR", "HR", "TABLE", "THEAD", "TBODY",
    "TR", "TD", "TH", "SUP", "SUB", "SPAN", "DIV", "SECTION", "ARTICLE", "DL", "DT", "DD", "PICTURE", "SMALL", "MARK"]);
  const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "FORM", "INPUT", "BUTTON", "SELECT",
    "TEXTAREA", "SVG", "NOSCRIPT", "VIDEO", "AUDIO", "CANVAS", "LINK", "META", "SOURCE"]);

  function sanitize(html, base) {
    const doc = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html");
    const root = doc.body.firstElementChild;
    const abs = (u) => { try { return new URL(u, base || undefined).href; } catch { return ""; } };
    const walk = (el) => {
      for (const c of [...el.children]) {
        if (DROP.has(c.tagName)) { c.remove(); continue; }
        walk(c);
        if (!ALLOWED.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
        const keep = {};
        if (c.tagName === "A") keep.href = abs(c.getAttribute("href") || "");
        if (c.tagName === "IMG") {
          const src = c.getAttribute("src") || c.getAttribute("data-src") ||
            (c.getAttribute("srcset") || "").split(/\s+/)[0];
          keep.src = abs(src || "");
          keep.alt = c.getAttribute("alt") || "";
          keep.loading = "lazy";
        }
        for (const a of [...c.attributes]) c.removeAttribute(a.name);
        for (const [k, v] of Object.entries(keep)) if (v || k === "alt") c.setAttribute(k, v);
        if (c.tagName === "IMG" && !/^https?:/.test(c.getAttribute("src") || "")) c.remove();
        if (c.tagName === "A") { if (!/^https?:/.test(c.getAttribute("href") || "")) c.removeAttribute("href"); }
      }
    };
    walk(root);
    return root.innerHTML;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const ago = (sec) => {
    const d = Math.max(0, Date.now() / 1000 - sec);
    if (d < 3600) return `${Math.round(d / 60)} min temu`;
    if (d < 86400) return `${Math.round(d / 3600)} godz. temu`;
    return `${Math.round(d / 86400)} dni temu`;
  };

  // --- Ładowanie treści według typu ----------------------------------------
  async function article(url) {
    const html = await get(url);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const b = doc.createElement("base"); b.href = url; doc.head.prepend(b);
    const art = new Readability(doc, { charThreshold: 300 }).parse();
    if (!art || !art.content) throw new Error("Nie udało się wyciągnąć tekstu");
    return {
      title: art.title, byline: [art.byline, art.siteName || host(url)].filter(Boolean).join(" · "),
      html: sanitize(art.content, url),
      minutes: Math.max(1, Math.round((art.length || 0) / 1200)),
    };
  }

  async function hnComments(id, limit = 12) {
    const d = await getJSON(`https://hn.algolia.com/api/v1/items/${id}`);
    const kids = (d.children || []).filter((c) => c.text && c.author).slice(0, limit);
    const one = (c, depth) => {
      const reply = depth < 1 ? (c.children || []).filter((r) => r.text && r.author).slice(0, 1) : [];
      return `<div class="cmt${depth ? " reply" : ""}"><div class="cmt-h">${esc(c.author)} · ${ago(c.created_at_i)}</div>
        ${sanitize(c.text)}${reply.map((r) => one(r, depth + 1)).join("")}</div>`;
    };
    return { story: d, html: kids.map((c) => one(c, 0)).join("") || "<p class='muted'>Brak komentarzy.</p>" };
  }

  async function wiki(lang, title) {
    const q = new URLSearchParams({ action: "query", format: "json", prop: "extracts|pageimages", explaintext: 1,
      exsectionformat: "wiki", titles: title, pithumbsize: 800, redirects: 1, origin: "*" });
    const d = await getJSON(`https://${lang}.wikipedia.org/w/api.php?${q}`);
    const p = Object.values(d.query?.pages || {})[0] || {};
    const SKIP = /^(See also|References|External links|Further reading|Notes|Bibliography|Zobacz też|Przypisy|Bibliografia|Linki zewnętrzne|Uwagi)$/i;
    let html = p.thumbnail ? `<img src="${esc(p.thumbnail.source)}" alt="">` : "";
    let skipping = false;
    for (const raw of (p.extract || "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const m = /^(={2,})\s*(.*?)\s*\1$/.exec(line);
      if (m) {
        skipping = m[1].length === 2 ? SKIP.test(m[2]) : skipping;
        if (!skipping) html += `<h${Math.min(m[1].length + 1, 4)}>${esc(m[2])}</h${Math.min(m[1].length + 1, 4)}>`;
      } else if (!skipping) html += `<p>${esc(line)}</p>`;
    }
    return { title: p.title || title, byline: `Wikipedia (${lang})`, html,
      minutes: Math.max(1, Math.round((p.extract || "").length / 1200)) };
  }

  async function stackexchange(site, id) {
    const base = `https://api.stackexchange.com/2.3/questions/${id}`;
    const [q, a] = await Promise.all([
      getJSON(`${base}?site=${site}&filter=withbody`),
      getJSON(`${base}/answers?site=${site}&sort=votes&order=desc&pagesize=4&filter=withbody`),
    ]);
    const qq = q.items?.[0] || {};
    const answers = (a.items || []).map((x) => `<div class="answer">
        <div class="cmt-h">${x.is_accepted ? "✓ zaakceptowana · " : ""}${x.score} głosów · ${esc(x.owner?.display_name || "")}</div>
        ${sanitize(x.body, qq.link)}</div>`).join("");
    return {
      title: new DOMParser().parseFromString(qq.title || "", "text/html").body.textContent,
      byline: `${site}.stackexchange · ${qq.answer_count || 0} odpowiedzi`,
      html: sanitize(qq.body, qq.link) + `<h2>Odpowiedzi</h2>` + (answers || "<p class='muted'>Jeszcze nikt nie odpowiedział.</p>"),
    };
  }

  async function github(repo) {
    const html = await get(`https://api.github.com/repos/${repo}/readme`, { headers: { Accept: "application/vnd.github.html+json" } });
    return { title: repo, byline: "GitHub · README", html: sanitize(html, `https://github.com/${repo}/raw/HEAD/`) };
  }

  // --- UI ---------------------------------------------------------------------
  const el = document.getElementById("reader");
  const body = el.querySelector(".r-body");
  const titleEl = el.querySelector(".r-title");
  const openBtn = el.querySelector(".r-open");
  let current = null;

  function show(x) {
    current = x;
    el.hidden = false;
    document.body.classList.add("reading");
    titleEl.textContent = x.src;
    openBtn.hidden = !x.url;
    body.scrollTop = 0;
    body.innerHTML = `<div class="r-loading"><div class="skel-line"></div><div class="skel-line"></div><div class="skel-line short"></div></div>`;
    if (history.state?.reader !== x.id) history.pushState({ reader: x.id }, "");
    load(x).catch((e) => {
      if (current !== x) return;
      body.innerHTML = `<article><h1>${esc(x.title || x.src)}</h1>${x.text ? `<p>${esc(x.text)}</p>` : ""}
        <p class="muted">Nie udało się pobrać pełnego tekstu (${esc(e.message)}). Ta strona może blokować czytniki.</p>
        ${x.url ? `<p><a href="${esc(x.url)}">Otwórz oryginał →</a></p>` : ""}</article>`;
    });
  }

  function render(x, r, extra = "") {
    if (current !== x) return;
    body.innerHTML = `<article>
      <h1>${esc(r.title || x.title)}</h1>
      <div class="byline">${esc(r.byline || "")}${r.minutes ? ` · ${r.minutes} min czytania` : ""}</div>
      <div class="r-ai"><button data-ai="translate">Przetłumacz</button><button data-ai="context">Kontekst</button><button data-ai="ask">Zapytaj AI</button></div>
      <div class="r-ai-out"></div>
      <div class="r-text">${r.html}${extra}</div></article>`;
  }

  // --- AI: tłumaczenie z kontekstem, „o co chodzi” i pytania do czatu (ai.js, chat.js) ------
  const aiDone = new Map(); // klucz wpisu + tryb -> odpowiedź

  async function runAI(btn) {
    const x = current, mode = btn.dataset.ai;
    const art = body.querySelector("article");
    const text = body.querySelector(".r-text"), out = body.querySelector(".r-ai-out");
    if (!x || !text) return;
    if (mode === "ask") {
      const title = art.querySelector("h1")?.textContent || x.title || "";
      return window.Chat.open({ title, url: x.url || "", text: AI.plainText(text) });
    }
    // drugie kliknięcie „Przetłumacz” wraca do oryginału
    if (mode === "translate" && btn.classList.contains("on")) {
      btn.classList.remove("on"); btn.textContent = "Przetłumacz";
      text.hidden = false; art.querySelector(".r-tr")?.remove();
      return;
    }
    const key = `${x.id}|${mode}`;
    const title = art.querySelector("h1")?.textContent || x.title || "";
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = mode === "translate" ? "Tłumaczę…" : "Szukam kontekstu…";
    try {
      const d = aiDone.get(key) || await AI.call("/ai", { mode, title, text: AI.plainText(text) });
      aiDone.set(key, d);
      if (current !== x) return;
      if (mode === "translate") {
        const tr = document.createElement("div");
        tr.className = "r-tr";
        tr.innerHTML = AI.md(d.text) + (d.cut ? `<p class="muted">Przetłumaczono początek – tekst był bardzo długi.</p>` : "");
        text.hidden = true;
        text.after(tr);
        btn.classList.add("on");
        btn.textContent = "Oryginał";
      } else {
        out.innerHTML = `<div class="r-ctx"><div class="cmt-h">Kontekst (AI)</div>${AI.md(d.text)}</div>`;
        btn.remove();
      }
    } catch (e) {
      if (current !== x) return;
      btn.textContent = label;
      out.innerHTML = `<p class="muted">AI nie zadziałało: ${esc(e.message)}</p>`;
    } finally {
      btn.disabled = false;
    }
  }

  async function load(x) {
    const rd = x.read || {};
    if (rd.type === "wiki") return render(x, await wiki(rd.lang, rd.title));
    if (rd.type === "se") return render(x, await stackexchange(rd.site, rd.id));
    if (rd.type === "gh") return render(x, await github(rd.repo));
    if (rd.type === "hn") {
      if (rd.url) {
        // Artykuł + komentarze na żądanie.
        const btn = `<button class="r-more" data-hn="${esc(rd.id)}">Pokaż komentarze z HN</button><div class="r-cmts"></div>`;
        try { return render(x, await article(rd.url), btn); }
        catch { const c = await hnComments(rd.id); return render(x, { title: x.title, byline: host(rd.url) + " · komentarze HN", html: c.html }); }
      }
      const c = await hnComments(rd.id);
      return render(x, { title: c.story.title, byline: `Ask HN · ${esc(c.story.author || "")}`,
        html: (c.story.text ? sanitize(c.story.text) : "") + "<h2>Odpowiedzi</h2>" + c.html });
    }
    if (rd.type === "article") return render(x, await article(rd.url));
    throw new Error("brak treści");
  }

  function hide() {
    current = null;
    el.hidden = true;
    document.body.classList.remove("reading");
    body.innerHTML = "";
  }

  body.addEventListener("click", async (e) => {
    const aiBtn = e.target.closest("[data-ai]");
    if (aiBtn) return runAI(aiBtn);
    const more = e.target.closest(".r-more");
    if (more) {
      more.disabled = true; more.textContent = "Ładuję…";
      const box = body.querySelector(".r-cmts");
      try { box.innerHTML = "<h2>Komentarze</h2>" + (await hnComments(more.dataset.hn)).html; more.remove(); }
      catch { more.textContent = "Nie udało się"; }
      return;
    }
    const a = e.target.closest("a[href]");
    if (a) { e.preventDefault(); openExternal(a.href); }
  });
  el.querySelector(".r-back").onclick = () => history.back();
  openBtn.onclick = () => current?.url && openExternal(current.url);
  // wstecz z czatu otwartego z czytnika wraca do czytnika, a nie do feedu
  window.addEventListener("popstate", (e) => { if (!el.hidden && e.state?.reader !== current?.id) hide(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.hidden) history.back(); });

  function openExternal(url) {
    // W APK zmiana location na obcą domenę otwiera systemową przeglądarkę.
    if (window.Drobne.NATIVE) window.location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  // Android: systemowe „wstecz” zamyka czytnik/filtry zamiast wychodzić z aplikacji.
  const AppPlugin = window.Capacitor?.Plugins?.App;
  if (window.Drobne.NATIVE && AppPlugin) {
    AppPlugin.addListener("backButton", () => {
      const sheetOpen = !document.getElementById("filters")?.hidden || !document.getElementById("chat")?.hidden;
      if (!el.hidden || sheetOpen) history.back();
      else AppPlugin.minimizeApp();
    });
  }

  const canRead = (x) => x.read && x.read.type !== "none" && x.read.type !== "link";
  window.Reader = { show, canRead, openExternal };
})();
