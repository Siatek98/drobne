// Loads the browser scripts as they are, with the smallest page they need.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

function load(file, { native = false, local, stored = {}, fetch } = {}) {
  const el = { addEventListener() {}, querySelector: () => ({}) };
  const window = { Drobne: { NATIVE: native }, DROBNE_LOCAL: local, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(new URL(`../www/${file}`, import.meta.url), "utf8"), {
    window, fetch, structuredClone, document: { getElementById: () => el },
    localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
  });
  return window;
}
const item = (title, src = "BBC") => ({ title, text: "", src });

test("filters match word beginnings, whole words and Polish letters", () => {
  const { Filters } = load("filters.js");
  assert.equal(Filters.passes(item("Skandal w ministerstwie")), false);
  assert.equal(Filters.passes(item("He was found dead")), false);
  assert.equal(Filters.passes(item("The deadline is near")), true);
  assert.equal(Filters.passes(item("Nowa łąka pod miastem")), true);
});

test("own words and muted sources", () => {
  const stored = { "drobne.filters.v1": JSON.stringify({ presets: { polityka: false, tragedie: false, drama: false }, words: "bitcoin, c++", off: ["HN"] }) };
  const { Filters } = load("filters.js", { stored });
  assert.equal(Filters.passes(item("Bitcoin rośnie")), false);
  assert.equal(Filters.passes(item("Nowości w C++")), false);
  assert.equal(Filters.passes(item("Sejm")), true);
  assert.equal(Filters.passes(item("x", "HN · Show (12)")), false);
  Filters.muteSource("BBC");
  assert.equal(Filters.passes(item("x")), false);
});

test("model output cannot inject HTML or unsafe links", () => {
  const { AI } = load("ai.js");
  assert.equal(AI.md("<img src=x onerror=alert(1)>"), "<p>&lt;img src=x onerror=alert(1)&gt;</p>");
  assert.doesNotMatch(AI.md("[x](javascript:alert(1))"), /<a /);
  assert.doesNotMatch(AI.md('[x](https://a/"onclick="y)'), /"onclick/);
  assert.equal(AI.md("- a\n- **b**"), "<ul><li>a</li><li><strong>b</strong></li></ul>");
});

test("the app sends its token; the desktop page sends none", async () => {
  const calls = [];
  const fetch = async (url, opts) => { calls.push([url, { ...opts.headers }]); return { ok: true, json: async () => ({}) }; };
  const local = { server: "http://10.0.0.1:8787", token: "t" };
  await load("ai.js", { native: true, local, fetch }).AI.call("/ai/models");
  await load("ai.js", { local, fetch }).AI.call("/ai/models");
  assert.deepEqual(calls, [["http://10.0.0.1:8787/ai/models", { "X-Drobne-Token": "t" }], ["/ai/models", {}]]);
  await assert.rejects(load("ai.js", { native: true, fetch }).AI.call("/ai/models"), /nie ustawiono adresu/);
});
