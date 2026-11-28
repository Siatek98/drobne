// Filtry treści: gotowe zestawy słów + własne wyciszone słowa + wyłączanie źródeł.
"use strict";

(() => {
  const KEY = "drobne.filters.v1";

  // Słowa dopasowywane od początku wyrazu (prefiks), bez rozróżniania wielkości liter.
  // Słowo z „=” na końcu musi pasować w całości (np. „dead=” nie złapie „deadline”).
  // Skróty partii są osobno, z rozróżnianiem wielkości (inaczej „po” łapałoby wszystko).
  const PRESETS = {
    polityka: {
      label: "Polityka",
      hint: "partie, politycy, wybory, Sejm",
      words: ["Tusk", "Kaczyński", "Kaczyńsk", "Nawrock", "Trzaskowsk", "Mentzen", "Braun", "Hołowni", "Czarzast",
        "Morawieck", "Ziobr", "Macierewic", "Sejm", "posł", "poseł", "senator", "minister", "ministr", "rząd",
        "premier=", "premiera Tusk", "prezydent", "wybor", "partii=", "partia=", "partią=", "partie=", "polityk", "Konfederac", "koalicj", "opozycj",
        "Trump", "Biden", "Putin", "Zełensk", "Zelensk", "Netanjah", "Netanyah", "Orbán", "Orban", "Kreml",
        "election", "Congress", "Republican", "Democrat", "parliament", "lewactw", "prawactw", "Smoleńsk"],
      caseWords: ["PiS", "PSL", "KO", "PO", "PE", "UE", "KE", "IPN", "MAGA"],
    },
    tragedie: {
      label: "Tragedie i kryminał",
      hint: "śmierć, wypadki, ataki, przestępstwa, wojny",
      words: ["zgin", "nie żyje", "nie żyją", "śmier", "zmarł", "zabił", "zabity", "zabici", "zabij", "zabój",
        "zamord", "ofiar", "wypadk", "wypadek", "katastrof", "zamach", "atak", "gwałt", "pedofil", "zwłok",
        "postrzel", "nożown", "prokurat", "zarzut", "areszt", "skazan", "wyrok", "przemoc", "wojn", "ostrzał",
        "bombard", "kill", "crashed=", "explosion", "injured", "wounded", "dead=", "death=", "deaths=", "dies=", "died=", "murder", "shooting",
        "attack", "war=", "wars=", "airstrike", "massacre", "coup=", "terroris", "hostage", "crash="],
      caseWords: [],
    },
    drama: {
      label: "Dramy i patologia",
      hint: "patostreamy, afery, oburzenie, influencerzy",
      words: ["pato", "patus", "patol", "skandal", "afer", "oburz", "szok", "hejt", "youtuber", "influencer",
        "tiktoker", "drama", "awantur", "bójk", "pobił", "pobity", "pobici", "libk", "julk", "kukirin", "Dawid K", "patopsiar",
        "upokorz", "kompromit", "żenu", "śmierdzia", "obsik", "outrage", "slams", "backlash"],
      caseWords: [],
    },
  };

  const DEFAULTS = { presets: { polityka: true, tragedie: true, drama: true }, words: "", off: [] };

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s) return { ...DEFAULTS, ...s, presets: { ...DEFAULTS.presets, ...s.presets } };
    } catch {}
    return structuredClone(DEFAULTS);
  }
  let state = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Początek wyrazu: przed słowem nie może stać litera (działa też dla polskich znaków).
  const prefixRe = (list, flags) => list.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escRe).join("|")})`, flags) : null;
  const exactRe = (list, flags) => list.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escRe).join("|")})(?![\\p{L}\\p{N}])`, flags) : null;

  let compiled = [];
  function addWords(words) {
    const prefix = words.filter((w) => !w.endsWith("="));
    const exact = words.filter((w) => w.endsWith("=")).map((w) => w.slice(0, -1));
    for (const re of [prefixRe(prefix, "iu"), exactRe(exact, "iu")]) if (re) compiled.push(re);
  }
  function compile() {
    compiled = [];
    for (const [k, p] of Object.entries(PRESETS)) {
      if (!state.presets[k]) continue;
      addWords(p.words);
      const b = exactRe(p.caseWords, "u");
      if (b) compiled.push(b);
    }
    addWords(state.words.split(/[,\n]/).map((w) => w.trim()).filter(Boolean));
  }
  compile();

  const srcKey = (x) => x.src.split(" · ")[0].replace(/\s*\(.*\)$/, "");

  function passes(x) {
    if (state.off.includes(srcKey(x))) return false;
    const hay = `${x.title} ${x.text}`;
    return !compiled.some((re) => re.test(hay));
  }

  // --- Panel ---------------------------------------------------------------
  const el = document.getElementById("filters");
  let onChange = () => {};

  function open(items) {
    const sources = [...new Set(items.map(srcKey))].sort((a, b) => a.localeCompare(b, "pl"));
    const hidden = items.filter((x) => !passes(x)).length;
    const counts = {};
    for (const x of items) counts[srcKey(x)] = (counts[srcKey(x)] || 0) + 1;
    el.querySelector(".f-body").innerHTML = `
      <p class="muted f-sum">Ukryto <b>${hidden}</b> z ${items.length} rzeczy.</p>
      <h3>Wycisz tematy</h3>
      ${Object.entries(PRESETS).map(([k, p]) => `
        <label class="f-row"><input type="checkbox" data-preset="${k}" ${state.presets[k] ? "checked" : ""}>
          <span><b>${p.label}</b><small>${p.hint}</small></span></label>`).join("")}
      <h3>Własne słowa</h3>
      <textarea id="f-words" rows="3" placeholder="np. bitcoin, mecz, Kardashian (po przecinku, pasuje do początku wyrazu)">${
        state.words.replace(/</g, "&lt;")}</textarea>
      <h3>Źródła</h3>
      ${sources.map((s) => `
        <label class="f-row"><input type="checkbox" data-src="${s.replace(/"/g, "&quot;")}" ${state.off.includes(s) ? "" : "checked"}>
          <span><b>${s.replace(/</g, "&lt;")}</b><small>${counts[s]} w tej porcji</small></span></label>`).join("")}
      <button class="f-reset">Przywróć domyślne</button>`;
    el.hidden = false;
    document.body.classList.add("reading");
    history.pushState({ filters: 1 }, "");
  }

  function close() {
    if (el.hidden) return;
    el.hidden = true;
    document.body.classList.remove("reading");
    onChange();
  }

  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.preset) state.presets[t.dataset.preset] = t.checked;
    if (t.dataset.src) {
      state.off = state.off.filter((s) => s !== t.dataset.src);
      if (!t.checked) state.off.push(t.dataset.src);
    }
    if (t.id === "f-words") state.words = t.value;
    compile(); save();
  });
  el.addEventListener("input", (e) => { if (e.target.id === "f-words") { state.words = e.target.value; compile(); save(); } });
  el.addEventListener("click", (e) => {
    if (e.target.closest(".f-reset")) { state = structuredClone(DEFAULTS); compile(); save(); history.back(); }
  });
  el.querySelector(".f-close").onclick = () => history.back();
  window.addEventListener("popstate", close);

  function muteSource(key) {
    if (!state.off.includes(key)) state.off.push(key);
    save(); onChange();
  }
  function hiddenCount(items) { return items.filter((x) => !passes(x)).length; }

  window.Filters = { passes, open, srcKey, muteSource, hiddenCount, onChange: (fn) => { onChange = fn; } };
})();
