// Interface language: English or Hebrew. Pure and importable in node (no DOM): the dictionaries live in
// js/locales, the choice is kept in the browser under "od.lang" (store.js guards every storage access).
// A page reloads when the language changes, so t() may be called once, at module load, for constant labels.
import { en } from "./locales/en.js";
import { he } from "./locales/he.js";
import { KEYS, load, save } from "./store.js";

export const LANGUAGES = ["en", "he"];
export const DICTIONARIES = { en, he };
const LOCALE = { en: "en", he: "he-IL" };
const DASH = "—";

export const direction = (language) => (language === "he" ? "rtl" : "ltr");

// The first browser language we support: "he-IL" and the legacy "iw" mean Hebrew, "en-*" English.
function fromBrowser(languages) {
  const list = typeof languages === "string" ? [languages] : Array.isArray(languages) ? languages : [];
  for (const tag of list) {
    if (typeof tag !== "string") continue;
    const primary = tag.toLowerCase().split("-")[0];
    if (primary === "he" || primary === "iw") return "he";
    if (primary === "en") return "en";
  }
  return null;
}

// A stored choice counts only when it is exactly "en" or "he". Mirrored by js/lang-boot.js, which runs before paint.
export function pickLanguage(stored, navigatorLanguages) {
  if (stored === "en" || stored === "he") return stored;
  return fromBrowser(navigatorLanguages) ?? "en";
}

let active = null;

// In node (no document) the browser's language is not consulted, so tests do not depend on the machine.
const browserLanguages = () =>
  typeof document === "undefined" || typeof navigator === "undefined" ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];

export function getLanguage() {
  active ??= pickLanguage(load(KEYS.lang), browserLanguages());
  return active;
}

export function setLanguage(language) {
  if (!LANGUAGES.includes(language)) return false;
  active = language;
  save(KEYS.lang, language);
  return true;
}

const own = (dictionary, key) => Object.hasOwn(dictionary, key);

export const has = (key) => own(DICTIONARIES[getLanguage()], key) || own(en, key);

// Hebrew falls back to English, and an unknown key is shown as the key so a gap is visible, not blank.
// An unsupplied {param} stays as written. Values are inserted as text and never re-read.
export function t(key, params = {}) {
  const dictionary = DICTIONARIES[getLanguage()];
  const text = own(dictionary, key) ? dictionary[key] : own(en, key) ? en[key] : key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name) => (params && own(params, name) ? String(params[name]) : placeholder));
}

// `forms` is { one, other } (and optionally two, few, many, zero). Anything that is not a finite number is "other".
export function plural(n, forms) {
  if (typeof n !== "number" || !Number.isFinite(n)) return forms.other;
  const category = new Intl.PluralRules(LOCALE[getLanguage()]).select(n);
  return forms[category] ?? forms.other;
}

// A counted message: t("consult.rooms", 3) reads "consult.rooms.one" or "consult.rooms.other" and fills {count}.
export function tn(key, n, params = {}) {
  const forms = {};
  for (const form of ["zero", "one", "two", "few", "many", "other"]) if (has(`${key}.${form}`)) forms[form] = `${key}.${form}`;
  forms.other ??= `${key}.other`;
  return t(plural(n, forms), { count: formatNumber(n), ...params });
}

export function formatNumber(value, options) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  return new Intl.NumberFormat(LOCALE[getLanguage()], options).format(value);
}

export function formatArea(squareMetres, digits = 1) {
  const number = formatNumber(squareMetres, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
  return number === DASH ? DASH : `${number} ${t("unit.sqm")}`;
}

export function formatDate(iso, options = {}) {
  const date = new Date(iso ?? NaN);
  if (typeof iso === "object" && iso !== null && !(iso instanceof Date)) return DASH;
  if (Number.isNaN(date.getTime())) return DASH;
  return date.toLocaleString(getLanguage() === "en" ? undefined : LOCALE.he, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", ...options });
}
