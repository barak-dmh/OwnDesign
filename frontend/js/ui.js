import { getLanguage, setLanguage, t } from "./i18n.js";
import { KEYS, load } from "./store.js";

export const $ = (selector, root = document) => root.querySelector(selector);

// Tiny DOM builder. Text always goes in as text nodes, never as HTML, so user content cannot inject markup.
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

export function toast(message, kind = "info") {
  let region = $("#toasts");
  if (!region) {
    region = h("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.append(region);
  }
  const note = h("div", { class: `toast ${kind}` }, message);
  region.append(note);
  setTimeout(() => note.remove(), kind === "error" ? 8000 : 4000);
}

// Runs a page's async entry point and surfaces any failure to the user instead of failing silently.
export async function run(main) {
  try {
    await main();
  } catch (error) {
    toast(error.message || t("common.error.generic"), "error");
  }
}

// Wraps a form submit / button handler: disables the control while busy and reports errors.
export const action = (handler) => async (event) => {
  event.preventDefault();
  const control = event.submitter ?? event.currentTarget;
  control.disabled = true;
  try {
    await handler(event);
  } catch (error) {
    toast(error.message || t("common.error.generic"), "error");
  } finally {
    control.disabled = false;
  }
};

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t("common.copied"));
  } catch {
    toast(t("common.copyFailed"), "error");
  }
}

export { formatDate } from "./i18n.js";

export const pageUrl = (page) => new URL(page, location.href).href;

// The studio a visitor is working with, shown as a chip beside the product name.
export function showStudio(name) {
  const chip = $("#studio-brand");
  chip.textContent = name;
  chip.dir = "auto"; // the studio's name is the studio's own text, in either language
  chip.hidden = false;
}

// ---- language ---------------------------------------------------------------------------------------

// Fills the elements a page marks for translation. English stays in the HTML as the fallback:
//   data-i18n="key"                      the element's text
//   data-i18n-attr="aria-label:key;..."  attributes (aria-label, placeholder, title, alt)
//   data-i18n-title="key"                document.title
export function applyTranslations(root = document) {
  for (const node of root.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
  for (const node of root.querySelectorAll("[data-i18n-attr]")) {
    for (const pair of node.dataset.i18nAttr.split(";")) {
      const [attribute, key] = pair.split(":").map((part) => part.trim());
      if (attribute && key) node.setAttribute(attribute, t(key));
    }
  }
  const titled = document.querySelector("[data-i18n-title]");
  if (titled) document.title = t(titled.dataset.i18nTitle);
}

// A page with work that a reload would lose (the plan editor) registers a check here; the switch asks first.
let leaveGuard = null;
let reloading = false;
export const setLeaveGuard = (isDirty) => (leaveGuard = isDirty);
export const isLanguageReload = () => reloading; // lets a page's beforeunload prompt stand down: the user already agreed

function switchLanguage(language) {
  if (language === getLanguage()) return;
  if (leaveGuard?.() && !confirm(t("lang.unsavedLeave"))) return;
  setLanguage(language);
  // Storage blocked: a reload would come back in the old language, so say so instead of reloading.
  if (load(KEYS.lang) !== language) return toast(t("lang.storageBlocked"), "error");
  reloading = true;
  location.reload();
}

// Two buttons at the end of the app bar. Each label is in its own language, so it can be found from either.
export function mountLanguageSwitch() {
  const bar = $(".appbar");
  if (!bar || $(".lang-switch", bar)) return;
  const current = getLanguage();
  const option = (language, label) =>
    h("button", { type: "button", lang: language, "aria-pressed": String(language === current), onclick: () => switchLanguage(language) }, label);
  bar.append(h("div", { class: "lang-switch", role: "group", "aria-label": t("lang.label") }, option("en", "English"), option("he", "עברית")));
}

if (typeof document !== "undefined") {
  applyTranslations();
  mountLanguageSwitch();
}
