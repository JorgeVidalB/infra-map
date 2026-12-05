import { SCHEMA_VERSION } from "@infra-map/graph-schema";

/** Página en blanco de la fase 1. El lienzo llega en la fase 4. */
export function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-slate-950 text-slate-100">
      <h1 className="text-3xl font-semibold">Infra Map</h1>
      <p className="text-sm text-slate-400">graph-schema {SCHEMA_VERSION}</p>
    </main>
  );
}
