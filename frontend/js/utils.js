/**
 * utils.js — small shared helpers, loaded before the page-specific scripts.
 */

// Escape a value before inserting it into innerHTML/template strings.
// Bus IDs, driver names and route names are user-controlled, so this prevents
// stored XSS from an account that posts malicious values.
(function () {
  const ENTITIES = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };

  window.escapeHtml = function (value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ENTITIES[ch];
    });
  };
})();
