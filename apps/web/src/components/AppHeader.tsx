/** Cabecera de las pantallas sin sesión: logo, nombre, enlace para entrar y botón de tema. */
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle.tsx";

/** Logo y nombre. */
export function Brand({
  nameClass = "",
  as: Name = "span",
}: {
  nameClass?: string;
  /** Con menú, el título principal es el de cada pantalla. */
  as?: "h1" | "span";
}) {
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
      <Name className={`text-xl font-bold whitespace-nowrap ${nameClass}`}>Infra Map</Name>
    </>
  );
}

export function AppHeader({ nav }: { nav?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:px-5.5">
      <Brand as="h1" />
      <div className="ml-auto flex items-center gap-4">
        {nav}
        <ThemeToggle />
      </div>
    </header>
  );
}
