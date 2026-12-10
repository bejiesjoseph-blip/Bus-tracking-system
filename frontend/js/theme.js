// Shared dark/light theme toggle, persisted in localStorage
(function () {
  const saved = localStorage.getItem("bus-tracker-theme") || "light";
  document.documentElement.setAttribute("data-theme", saved);

  function iconFor(theme) {
    return '<svg class="icon" aria-hidden="true"><use href="#i-' +
      (theme === "dark" ? "sun" : "moon") + '"/></svg>';
  }

  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("themeToggle");
    if (!btn) return;
    btn.innerHTML = iconFor(saved);
    btn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      const next = current === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("bus-tracker-theme", next);
      btn.innerHTML = iconFor(next);
    });
  });
})();
