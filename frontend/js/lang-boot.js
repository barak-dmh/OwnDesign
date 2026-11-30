// Sets <html lang dir> before the first paint, so Hebrew never flashes left-to-right. A classic script on purpose:
// the CSP allows scripts from this origin only (no inline code), and a module would run after the first paint.
// Same rules as pickLanguage() in js/i18n.js; tests/i18n.test.js checks that they agree.
(function () {
  var language = null;
  try {
    var stored = JSON.parse(localStorage.getItem("od.lang"));
    if (stored === "en" || stored === "he") language = stored;
  } catch (error) {
    /* storage blocked or unreadable: fall back to the browser's language */
  }
  if (!language) {
    var list = [];
    try {
      list = typeof navigator.languages === "object" && navigator.languages && navigator.languages.length ? Array.prototype.slice.call(navigator.languages) : [navigator.language];
    } catch (error) {
      /* no navigator */
    }
    for (var i = 0; i < list.length && !language; i++) {
      if (typeof list[i] !== "string") continue;
      var primary = list[i].toLowerCase().split("-")[0];
      if (primary === "he" || primary === "iw") language = "he";
      else if (primary === "en") language = "en";
    }
  }
  language = language || "en";
  document.documentElement.lang = language;
  document.documentElement.dir = language === "he" ? "rtl" : "ltr";
})();
