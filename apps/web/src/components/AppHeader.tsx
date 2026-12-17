/** Cabecera de todas las pantallas: logo, nombre y versión del contrato. */
import { SCHEMA_VERSION } from "@infra-map/graph-schema/constants";

export function AppHeader() {
  return (
    <header className="flex items-center gap-3 px-5 py-3">
      <span
        aria-hidden="true"
        className="grid size-7 place-items-center rounded-lg bg-accent text-panel"
      >
        <svg viewBox="0 0 24 24" className="im-icon">
          <path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
      </span>
      <h1 className="text-base font-semibold">Infra Map</h1>
      <p className="font-mono text-xs text-muted">contrato {SCHEMA_VERSION}</p>
    </header>
  );
}
