/** Cabecera de todas las pantallas: logo, nombre, enlaces de la sesión y botón de tema. */
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle.tsx";

export function AppHeader({ nav }: { nav?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent text-panel"
      >
        <svg viewBox="0 0 24 24" className="im-icon">
          <path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      </span>
      <h1 className="text-base font-semibold whitespace-nowrap">Infra Map</h1>
      <div className="ml-auto flex items-center gap-4">
        {nav}
        <ThemeToggle />
      </div>
    </header>
  );
}
