// Czat z AI: pytania, wyszukiwanie w sieci i wybór modelu jak w aplikacjach czatowych.
// Z czytnika („Zapytaj AI”) rozmowa dostaje treść artykułu. Historia zostaje w localStorage.
"use strict";

(() => {
  const KEY = "drobne.chat.v1";
  const el = document.getElementById("chat");
  const log = el.querySelector(".c-log");
  const form = el.querySelector(".c-form");
  const input = el.querySelector(".c-input");
  const modelSel = el.querySelector(".c-model");
  const webBox = el.querySelector(".c-web");
  const artEl = el.querySelector(".c-article");
  const { esc, md } = window.AI;

  let st = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  st = { model: "", web: true, messages: [], article: null, ...st };
  const save = () => localStorage.setItem(KEY, JSON.stringify({ ...st, messages: st.messages.slice(-40) }));
  let busy = false, models = null;

  async function loadModels() {
    if (models) return;
    try {
      models = (await window.AI.call("/ai/models")).models;
    } catch {
      models = [{ id: "codex:gpt-6-luna", label: "GPT-6 Luna", note: "szybki i tani" }];
    }
    modelSel.innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.label)} · ${esc(m.note)}</option>`).join("");
    if (!models.some((m) => m.id === st.model)) st.model = models[0].id;
    modelSel.value = st.model;
  }

  function render() {
    artEl.hidden = !st.article;
    if (st.article) artEl.querySelector("b").textContent = st.article.title || "artykuł";
    log.innerHTML = st.messages.length ? st.messages.map((m) => m.role === "user"
      ? `<div class="c-msg me">${esc(m.content).replace(/\n/g, "<br>")}</div>`
      : `<div class="c-msg ai${m.error ? " err" : ""}">${m.error ? esc(m.content) : md(m.content)}${
          m.label ? `<div class="c-by">${esc(m.label)}</div>` : ""}</div>`).join("")
      : `<div class="c-empty"><b>Zapytaj o cokolwiek.</b><span>Model wyszuka w sieci, gdy trzeba (przełącznik „Sieć”).
         ${st.article ? "Pytania dotyczą też otwartego artykułu." : "Z czytnika: przycisk „Zapytaj AI” dołącza artykuł."}</span></div>`;
    if (busy) log.insertAdjacentHTML("beforeend", `<div class="c-msg ai c-wait"><span></span><span></span><span></span></div>`);
    log.scrollTop = log.scrollHeight;
  }

  function open(article) {
    // nowy artykuł = nowa rozmowa o nim; bez artykułu wracamy do ostatniej rozmowy
    if (article && article.url !== st.article?.url) { st.article = article; st.messages = []; save(); }
    el.hidden = false;
    document.body.classList.add("reading");
    history.pushState({ chat: 1 }, "");
    loadModels().then(render);
    render();
    if (!window.Drobne.NATIVE) input.focus();
  }

  function close() {
    if (el.hidden) return;
    el.hidden = true;
    if (document.getElementById("reader").hidden) document.body.classList.remove("reading");
  }

  async function send(text) {
    if (busy || !text.trim()) return;
    st.messages.push({ role: "user", content: text.trim() });
    busy = true; save(); render();
    try {
      const history = st.messages.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
      const d = await window.AI.call("/ai/chat", { model: st.model, web: st.web, messages: history, article: st.article });
      st.messages.push({ role: "assistant", content: d.text, label: d.label });
    } catch (e) {
      st.messages.push({ role: "assistant", content: `Nie udało się: ${e.message}`, error: true });
    } finally {
      busy = false; save(); render();
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = input.value;
    input.value = ""; input.style.height = "";
    send(t);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !window.Drobne.NATIVE) { e.preventDefault(); form.requestSubmit(); }
  });
  input.addEventListener("input", () => { input.style.height = ""; input.style.height = Math.min(input.scrollHeight, 160) + "px"; });
  modelSel.onchange = () => { st.model = modelSel.value; save(); };
  webBox.checked = st.web;
  webBox.onchange = () => { st.web = webBox.checked; save(); };
  el.querySelector(".c-new").onclick = () => { st.messages = []; st.article = null; save(); render(); input.focus(); };
  artEl.querySelector("button").onclick = () => { st.article = null; save(); render(); };
  el.querySelector(".c-close").onclick = () => history.back();
  log.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (a) { e.preventDefault(); window.Reader.openExternal(a.href); }
  });
  window.addEventListener("popstate", (e) => { if (!e.state?.chat) close(); });

  window.Chat = { open };
})();
