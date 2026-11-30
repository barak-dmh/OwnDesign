import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { FURNITURE, ROOM_TYPES } from "../js/catalog.js";
import { PRESETS } from "../js/branding-logic.js";
import { DICTIONARIES, LANGUAGES, direction, formatArea, formatDate, formatNumber, getLanguage, has, pickLanguage, plural, setLanguage, t, tn } from "../js/i18n.js";

const { en, he } = DICTIONARIES;
const params = (text) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort();

// Every test leaves the language as it found it (English: node has no localStorage and no navigator language is read).
const inHebrew = (body) => {
  setLanguage("he");
  try {
    return body();
  } finally {
    setLanguage("en");
  }
};

// ---- dictionaries ------------------------------------------------------------------------------------

test("every key exists in both dictionaries", () => {
  assert.deepEqual(Object.keys(he).filter((key) => !(key in en)), [], "keys only in Hebrew");
  assert.deepEqual(Object.keys(en).filter((key) => !(key in he)), [], "keys only in English");
});

test("both versions of a key use the same {params}", () => {
  const bad = Object.keys(en).filter((key) => {
    const a = params(en[key]);
    const b = params(he[key] ?? "");
    // Hebrew "one" forms may say "one room" without the number.
    return key.endsWith(".one") ? !b.every((name) => a.includes(name)) : a.join() !== b.join();
  });
  assert.deepEqual(bad, []);
});

test("no value is empty and none is left untranslated by accident", () => {
  for (const [key, value] of Object.entries(en)) assert.ok(value.trim().length > 0, `en ${key}`);
  for (const [key, value] of Object.entries(he)) assert.ok(value.trim().length > 0, `he ${key}`);
  // Hebrew values must contain Hebrew letters, except for deliberate pure-symbol or Latin-only strings.
  const exempt = new Set(["design.styleCount"]);
  const missing = Object.entries(he).filter(([key, value]) => !exempt.has(key) && !/[֐-׿]/.test(value));
  assert.deepEqual(missing.map(([key]) => key), []);
});

test("every .one plural key has its .other partner, in both languages", () => {
  for (const dictionary of [en, he]) {
    for (const key of Object.keys(dictionary).filter((name) => name.endsWith(".one"))) assert.ok(key.replace(/\.one$/, ".other") in dictionary, key);
  }
});

test("every key used by the code exists", () => {
  // Keys written as literals in t("...") / data-i18n attributes across the app must be real.
  const files = ["js/ui.js", "js/api.js", "js/catalog.js", "js/studio-data.js", "js/design-logic.js", "js/branding-logic.js", "js/pages/auth.js", "js/pages/branding.js", "js/pages/consultant.js", "js/pages/design.js", "js/pages/entry.js", "js/pages/projects.js", "js/pages/studio.js", "js/pages/wizard.js", "js/editor/main.js", "js/editor/panel.js", "js/editor/pointer.js", "js/editor/render.js", "js/editor/view3d.js", "js/thumbnail.js", "js/plan3d.js", "index.html", "auth.html", "branding.html", "consultant.html", "design.html", "editor.html", "entry.html", "projects.html", "studio.html", "wizard.html"];
  const used = new Set();
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""); // comments quote example keys
    for (const match of source.matchAll(/\bt[np]?\(\s*"([\w.-]+)"/g)) used.add(match[1]);
    for (const match of source.matchAll(/data-i18n(?:-title)?="([\w.-]+)"/g)) used.add(match[1]);
    for (const match of source.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of match[1].split(";")) used.add(pair.split(":")[1]);
  }
  const unknown = [...used].filter((key) => !(key in en) && !(`${key}.other` in en));
  assert.deepEqual(unknown, []);
});

test("keys built at run time exist for every id the app knows", () => {
  const ids = [
    ...FURNITURE.flatMap((item) => [`furniture.${item.type}`]),
    ...["Living", "Bedroom", "Kitchen", "Bathroom"].map((group) => `furniture.group.${group}`),
    ...ROOM_TYPES.map(([id]) => `roomType.${id}`),
    ...PRESETS.map((preset) => `preset.${preset.id}`),
    ...["floor", "walls", "ceiling", "cabinets"].map((surface) => `design.surface.${surface}`),
    ...["walls", "openings", "furniture", "rooms"].map((kind) => `panel.kind.${kind}`),
    ...["living", "primary", "kitchen", "bathroom", "office", "custom"].map((id) => `wizard.preset.${id}`),
    ...["couch", "chair", "bed", "dining_table", "tv", "toilet", "sink", "refrigerator", "oven", "microwave", "potted_plant", "vase", "clock", "book"].map((name) => `detect.${name}`),
    ...["modern", "scandinavian", "industrial", "mid-century", "japandi", "classic", "mediterranean", "bohemian"].flatMap((id) => [`style.${id}.label`, `style.${id}.description`]),
    ...["oak-floor", "walnut-floor", "polished-concrete", "porcelain-stone", "terracotta-tile", "white-paint", "sage-paint", "navy-paint", "lime-plaster", "black-metal"].map((id) => `material.${id}`),
  ];
  assert.deepEqual(ids.filter((key) => !(key in en) || !(key in he)), []);
});

// ---- t, interpolation and fallback --------------------------------------------------------------------

test("t returns English by default and Hebrew when asked", () => {
  assert.equal(getLanguage(), "en");
  assert.equal(t("common.signIn"), "Sign in");
  assert.equal(inHebrew(() => t("common.signIn")), "כניסה");
  assert.equal(inHebrew(() => getLanguage()), "he");
});

test("t fills {params}, including repeated, numeric and zero values", () => {
  assert.equal(t("studio.signedInAs", { email: "a@b.co" }), "Signed in as a@b.co");
  assert.equal(t("studio.versionRole", { n: 0, role: "x" }), "v0 · x");
  assert.equal(inHebrew(() => t("studio.signedInAs", { email: "a@b.co" })), "מחובר/ת כ-a@b.co");
});

test("a parameter that is not supplied is left visible, never 'undefined'", () => {
  assert.equal(t("studio.signedInAs"), "Signed in as {email}");
  assert.equal(t("studio.signedInAs", {}), "Signed in as {email}");
  assert.equal(t("studio.signedInAs", { other: 1 }), "Signed in as {email}");
});

test("parameter values are inserted as plain text and are never interpreted", () => {
  assert.equal(t("studio.signedInAs", { email: "{n} $& <b>x</b>" }), "Signed in as {n} $& <b>x</b>");
  assert.equal(t("studio.signedInAs", { email: null }), "Signed in as null");
});

test("a key missing from both dictionaries returns the key itself", () => {
  assert.equal(t("no.such.key"), "no.such.key");
  assert.equal(inHebrew(() => t("no.such.key")), "no.such.key");
  assert.equal(t(""), "");
});

test("inherited object properties are not keys", () => {
  for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(t(key), key);
    assert.equal(has(key), false);
  }
});

test("a key missing only from Hebrew falls back to English", () => {
  const original = he["common.cancel"];
  delete he["common.cancel"];
  try {
    assert.equal(inHebrew(() => t("common.cancel")), "Cancel");
  } finally {
    he["common.cancel"] = original;
  }
});

// ---- plural ------------------------------------------------------------------------------------------

test("plural picks one or other in English", () => {
  const forms = { one: "room", other: "rooms" };
  for (const [n, word] of [[0, "rooms"], [1, "room"], [2, "rooms"], [5, "rooms"], [21, "rooms"], [1000000, "rooms"], [1.5, "rooms"], [-1, "room"]]) assert.equal(plural(n, forms), word, String(n));
});

test("plural in Hebrew uses one, two and falls back to other", () => {
  inHebrew(() => {
    assert.equal(plural(1, { one: "a", other: "z" }), "a");
    assert.equal(plural(2, { one: "a", other: "z" }), "z");
    assert.equal(plural(2, { one: "a", two: "b", other: "z" }), "b");
    assert.equal(plural(0, { one: "a", other: "z" }), "z");
    assert.equal(plural(100, { one: "a", other: "z" }), "z");
  });
});

test("plural survives junk numbers", () => {
  const forms = { one: "one", other: "other" };
  for (const n of [NaN, Infinity, -Infinity, undefined, null, "3", {}]) assert.equal(plural(n, forms), "other", String(n));
});

test("tn builds counted messages from key.one / key.other", () => {
  assert.equal(tn("consult.rooms", 1), "1 room");
  assert.equal(tn("consult.rooms", 0), "0 rooms");
  assert.equal(tn("consult.rooms", 12), "12 rooms");
  assert.equal(inHebrew(() => tn("consult.rooms", 1)), "חדר אחד");
  assert.equal(inHebrew(() => tn("consult.rooms", 2)), "2 חדרים");
  assert.equal(inHebrew(() => tn("consult.rooms", 0)), "0 חדרים");
  assert.equal(tn("no.such.key", 3), "no.such.key.other");
});

// ---- numbers, areas, dates -----------------------------------------------------------------------------

test("formatNumber and formatArea follow the active language", () => {
  assert.equal(formatNumber(1234567.5), "1,234,567.5");
  assert.equal(formatArea(12.34), "12.3 m²");
  assert.equal(formatArea(12.34, 2), "12.34 m²");
  assert.equal(formatArea(0), "0.0 m²");
  assert.equal(formatArea(12), "12.0 m²");
  inHebrew(() => {
    assert.equal(formatArea(12.34), "12.3 מ״ר");
    assert.equal(formatNumber(1234567.5), "1,234,567.5");
  });
});

test("formatNumber and formatArea refuse junk without throwing", () => {
  for (const value of [NaN, Infinity, undefined, null, "x", {}]) {
    assert.equal(formatNumber(value), "—", String(value));
    assert.equal(formatArea(value), "—", String(value));
  }
  assert.equal(formatArea(-3.04), "-3.0 m²");
});

test("formatDate formats in the active language", () => {
  const iso = "2026-03-05T14:30:00Z";
  const english = formatDate(iso, { timeZone: "UTC" });
  assert.match(english, /2026/);
  assert.match(english, /Mar/);
  assert.match(english, /14:30|2:30/);
  const hebrew = inHebrew(() => formatDate(iso, { timeZone: "UTC" }));
  assert.match(hebrew, /2026/);
  assert.match(hebrew, /[֐-׿]/);
  assert.match(hebrew, /14:30/);
});

test("formatDate returns a dash for a missing or invalid date", () => {
  for (const value of [undefined, null, "", "not a date", "2026-13-45", {}]) assert.equal(formatDate(value), "—", String(value));
});

// ---- pickLanguage ---------------------------------------------------------------------------------------

test("a stored choice wins over the browser", () => {
  assert.equal(pickLanguage("he", ["en-US"]), "he");
  assert.equal(pickLanguage("en", ["he-IL"]), "en");
});

test("with nothing stored the browser's language decides", () => {
  assert.equal(pickLanguage(null, ["he-IL", "en"]), "he");
  assert.equal(pickLanguage(null, ["he"]), "he");
  assert.equal(pickLanguage(null, ["HE-il"]), "he");
  assert.equal(pickLanguage(null, ["iw"]), "he"); // the legacy code for Hebrew
  assert.equal(pickLanguage(null, ["en-GB"]), "en");
  assert.equal(pickLanguage(null, ["fr-FR", "he"]), "he"); // first supported language in the list
  assert.equal(pickLanguage(null, ["fr", "de"]), "en");
  assert.equal(pickLanguage(undefined, undefined), "en");
  assert.equal(pickLanguage(null, []), "en");
  assert.equal(pickLanguage(null, "he-IL"), "he"); // navigator.language is a string
});

test("anything stored that is not exactly en or he is ignored", () => {
  for (const stored of ["fr", "", "HE", "he-IL", " he", "he ", "EN", 'he"', '{"lang":"he"}', "__proto__", "<script>", 0, 1, true, [], ["he"], {}, { lang: "he" }, NaN]) {
    assert.equal(pickLanguage(stored, ["en"]), "en", JSON.stringify(stored));
    assert.equal(pickLanguage(stored, ["he"]), "he", JSON.stringify(stored));
  }
});

test("junk in the browser's list is skipped", () => {
  assert.equal(pickLanguage(null, [null, 3, {}, "", "he"]), "he");
  assert.equal(pickLanguage(null, [null, 3, {}, ""]), "en");
  assert.equal(pickLanguage(null, { 0: "he", length: 1 }), "en");
  assert.equal(pickLanguage(null, ["x".repeat(10_000)]), "en");
});

// ---- setLanguage and direction ---------------------------------------------------------------------------

test("setLanguage accepts only the two languages", () => {
  for (const lang of ["fr", "", "HE", undefined, null, {}, 5, "he-IL"]) {
    assert.equal(setLanguage(lang), false, String(lang));
    assert.equal(getLanguage(), "en");
  }
  assert.equal(setLanguage("he"), true);
  assert.equal(getLanguage(), "he");
  assert.equal(setLanguage("en"), true);
});

test("direction is rtl for Hebrew only", () => {
  assert.equal(direction("he"), "rtl");
  assert.equal(direction("en"), "ltr");
  assert.equal(direction("fr"), "ltr");
  assert.deepEqual(LANGUAGES, ["en", "he"]);
});

// ---- lang-boot.js must behave exactly like pickLanguage ----------------------------------------------------

const boot = readFileSync(new URL("../js/lang-boot.js", import.meta.url), "utf8");

function runBoot({ stored, languages, throwing = false }) {
  const root = {};
  const sandbox = {
    document: { documentElement: root },
    navigator: { languages, language: languages?.[0] },
    localStorage: {
      getItem(key) {
        if (throwing) throw new Error("blocked");
        return key === "od.lang" ? stored : null;
      },
    },
  };
  vm.runInNewContext(boot, sandbox);
  return root;
}

test("lang-boot sets lang and dir like pickLanguage does", () => {
  const cases = [
    [JSON.stringify("he"), ["en-US"]],
    [JSON.stringify("en"), ["he-IL"]],
    [null, ["he-IL"]],
    [null, ["en-US"]],
    [null, ["fr", "he"]],
    [null, []],
    [JSON.stringify("fr"), ["he"]],
    [JSON.stringify("HE"), ["en"]],
    ["not json {", ["he"]],
    ['{"lang":"he"}', ["en"]],
    [JSON.stringify(["he"]), ["en"]],
    ["", ["he"]],
  ];
  for (const [stored, languages] of cases) {
    let parsed = null;
    try {
      parsed = JSON.parse(stored);
    } catch {
      /* unreadable storage counts as nothing stored */
    }
    const expected = pickLanguage(parsed, languages);
    const root = runBoot({ stored, languages });
    assert.equal(root.lang, expected, `${stored} ${languages}`);
    assert.equal(root.dir, direction(expected), `${stored} ${languages}`);
  }
});

test("lang-boot survives blocked storage and a missing navigator", () => {
  assert.equal(runBoot({ stored: null, languages: ["he"], throwing: true }).lang, "he");
  assert.equal(runBoot({ stored: null, languages: ["en"], throwing: true }).dir, "ltr");
  const root = {};
  vm.runInNewContext(boot, { document: { documentElement: root }, localStorage: { getItem: () => { throw new Error("blocked"); } } });
  assert.equal(root.lang, "en");
  assert.equal(root.dir, "ltr");
});
