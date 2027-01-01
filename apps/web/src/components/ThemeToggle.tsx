/**
 * Botón de tema claro u oscuro. Sin elegir nada, manda el sistema. Lo elegido va en `data-theme` de `<html>`
 * (`index.css`) y se guarda en este navegador; al cargar lo aplica `public/theme.js`. Si se vuelve al tema del
 * sistema, no se guarda nada y la web lo sigue otra vez.
 */
import { useEffect, useState } from "react";

type Theme = "light" | "dark";

/** La misma clave que lee `public/theme.js`. */
const KEY = "infra-map:theme";

const darkQuery = () => window.matchMedia?.("(prefers-color-scheme: dark)");

const systemTheme = (): Theme => (darkQuery()?.matches ? "dark" : "light");

function chosenTheme(): Theme | undefined {
  const theme = document.documentElement.dataset["theme"];
  return theme === "light" || theme === "dark" ? theme : undefined;
}

function saveTheme(theme: Theme | undefined) {
  if (theme) document.documentElement.dataset["theme"] = theme;
  else delete document.documentElement.dataset["theme"];
  try {
    if (theme) localStorage.setItem(KEY, theme);
    else localStorage.removeItem(KEY);
  } catch {
    // Sin almacenamiento, dura hasta recargar.
  }
}

const BUTTON =
  "grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-panel text-muted hover:border-accent hover:text-ink";

export function ThemeToggle({
  className = BUTTON,
  iconClass = "",
  textClass,
}: {
  className?: string;
  iconClass?: string;
  /** Clases del texto, que solo sale si se dan: en el menú el botón lleva su nombre. */
  textClass?: string | undefined;
}) {
  const [chosen, setChosen] = useState(chosenTheme);
  const [system, setSystem] = useState(systemTheme);

  useEffect(() => {
    const query = darkQuery();
    const update = () => setSystem(systemTheme());
    query?.addEventListener?.("change", update);
    return () => query?.removeEventListener?.("change", update);
  }, []);

  const next: Theme = (chosen ?? system) === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Cambiar a modo oscuro" : "Cambiar a modo claro";
  const toggle = () => {
    const theme = next === system ? undefined : next;
    saveTheme(theme);
    setChosen(theme);
  };

  return (
    <button type="button" aria-label={label} title={label} onClick={toggle} className={className}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`im-icon shrink-0 ${iconClass}`}>
        {next === "dark" ? (
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        ) : (
          <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        )}
      </svg>
      {textClass !== undefined && (
        <span className={textClass}>{next === "dark" ? "Modo oscuro" : "Modo claro"}</span>
      )}
    </button>
  );
}
