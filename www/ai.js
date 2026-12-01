// AI: wspólne dla czytnika (tłumaczenie, kontekst) i czatu. Liczy serwer Drobne na komputerze
// (server.py, /ai); telefon łączy się z nim przez WireGuard, adres i token pochodzą z android/local-config.js,
// a zmienić je można w localStorage („drobne.ai”, „drobne.token”).
"use strict";

(() => {
  const LOCAL = window.DROBNE_LOCAL || {};
  const BASE = window.Drobne.NATIVE ? (localStorage.getItem("drobne.ai") || LOCAL.server || "") : "";
  const TOKEN = window.Drobne.NATIVE ? (localStorage.getItem("drobne.token") || LOCAL.token || "") : "";
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  async function call(path, body) {
    if (window.Drobne.NATIVE && !BASE) throw new Error("nie ustawiono adresu komputera (android/local-config.js)");
    const headers = TOKEN ? { "X-Drobne-Token": TOKEN } : {};
    let r;
    try {
      r = await fetch(BASE + path, body === undefined ? { headers } : {
        method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
      });
    } catch (e) {
      throw new Error(window.Drobne.NATIVE
        ? `brak połączenia z komputerem (${BASE}). Czy jest włączony, a WireGuard połączony?`
        : `brak połączenia z serwerem (${e.message})`);
    }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `błąd ${r.status}`);
    return d;
  }

  // Prosty Markdown z odpowiedzi modelu: akapity, listy, nagłówki, cytaty, kod, **pogrubienie**, linki.
  function inline(t) {
    const links = [];
    let s = esc(t).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, txt, url) => {
      links.push(`<a href="${url}">${txt}</a>`);
      return `\u0000${links.length - 1}\u0000`;
    });
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, (_, pre, url) => {
      links.push(`<a href="${url}">${url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}</a>`);
      return `${pre}\u0000${links.length - 1}\u0000`;
    });
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => links[+i]);
  }

  function md(text) {
    let html = "", list = null, code = null;
    const close = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const raw of String(text || "").split("\n")) {
      if (/^```/.test(raw.trim())) {
        if (code === null) { close(); code = []; } else { html += `<pre><code>${esc(code.join("\n"))}</code></pre>`; code = null; }
        continue;
      }
      if (code !== null) { code.push(raw); continue; }
      const line = raw.trim();
      if (!line) { close(); continue; }
      const ul = /^[-*•]\s+(.*)/.exec(line), ol = /^\d+[.)]\s+(.*)/.exec(line);
      const kind = ul ? "ul" : ol ? "ol" : null;
      if (kind !== list) close();
      if (kind && !list) { html += `<${kind}>`; list = kind; }
      if (kind) html += `<li>${inline((ul || ol)[1])}</li>`;
      else if (/^#+\s/.test(line)) html += `<h3>${inline(line.replace(/^#+\s*/, ""))}</h3>`;
      else if (line.startsWith(">")) html += `<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`;
      else html += `<p>${inline(line)}</p>`;
    }
    if (code !== null) html += `<pre><code>${esc(code.join("\n"))}</code></pre>`;
    close();
    return html;
  }

  // Tekst artykułu z zachowaniem akapitów i nagłówków (tak też wraca tłumaczenie).
  function plainText(root) {
    const out = [];
    root.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,dt,dd,figcaption,.cmt-h").forEach((n) => {
      if (n.closest("li") && n.tagName !== "LI") return; // treść punktu już jest w <li>
      if (n.tagName === "P" && n.closest("blockquote,li")) return;
      const t = n.textContent.replace(/\s+/g, " ").trim();
      if (!t) return;
      const pre = /^H\d$/.test(n.tagName) ? "# " : n.tagName === "LI" ? "- " : n.tagName === "BLOCKQUOTE" ? "> " : "";
      out.push(pre + t);
    });
    return out.join("\n\n");
  }

  window.AI = { BASE, call, md, esc, plainText };
})();
