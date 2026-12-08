// Aplica tema y color primario guardados antes de pintar (evita parpadeo).
// Externo para cumplir la CSP. Por defecto: modo claro y Azul MODIRA.
(function () {
  try {
    var pref = localStorage.getItem("modira-theme") || "light";
    var dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var accent = localStorage.getItem("modira-accent");
    if (accent !== "verde" && accent !== "naranja" && accent !== "gris") accent = "azul";
    var root = document.documentElement;
    root.classList.add(dark ? "dark" : "light", "acc-" + accent);
    root.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
})();
