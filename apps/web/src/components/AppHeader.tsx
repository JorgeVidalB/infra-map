/** Cabecera de las pantallas sin sesión: logo, nombre, enlace para entrar y botón de tema. */
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle.tsx";

/** Logo y nombre. */
export function Brand({ nameClass = "" }: { nameClass?: string }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent text-panel"
      >
        <svg viewBox="0 0 24 24" className="im-icon">
          <path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      </span>
      <h1 className={`text-base font-semibold whitespace-nowrap ${nameClass}`}>Infra Map</h1>
    </>
  );
}

export function AppHeader({ nav }: { nav?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
      <Brand />
      <div className="ml-auto flex items-center gap-4">
        {nav}
        <ThemeToggle />
      </div>
    </header>
  );
}
