// Aplica el tema guardado antes de pintar (evita parpadeo). Externo para cumplir la CSP.
(function () {
  try {
    var pref = localStorage.getItem("modira-theme") || "system";
    var dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var root = document.documentElement;
    if (dark) root.classList.add("dark");
    root.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
})();
