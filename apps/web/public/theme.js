/*
 * Aplica el tema elegido antes de pintar, para que la página no parpadee al cargar. Va en un archivo aparte porque
 * la CSP no admite scripts en línea. El botón que lo guarda está en `src/components/ThemeToggle.tsx`.
 */
try {
  const theme = localStorage.getItem("infra-map:theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {
  // Sin almacenamiento, manda el sistema.
}
