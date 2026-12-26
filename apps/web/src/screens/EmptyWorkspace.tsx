/**
 * Un workspace sin proyectos: qué falta, en palabras sencillas, y un mapa de ejemplo. Los pasos
 * técnicos quedan en la guía, y solo se ofrecen a quien puede subir un análisis.
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Role } from "../api/parse.ts";
import { SECONDARY } from "../components/ui.tsx";
import { EXAMPLE_PARAM, SCREEN_PARAM } from "../navigation/url.ts";

const GUIDE =
  "https://github.com/JorgeVidalB/infra-map/blob/develop/docs/guias/api.md#subir-un-grafo-desde-la-cli";

export function EmptyWorkspace({
  role,
  connectLink,
  createLink,
}: {
  role: Role;
  /** Si se analiza solo al conectar GitHub y esta persona puede hacerlo. */
  connectLink?: ReactNode;
  /** Si además puede crear uno desde cero (ADR-063). */
  createLink?: ReactNode;
}) {
  if (connectLink !== undefined) {
    return (
      <div className="flex flex-col items-start gap-3 text-sm">
        <p className="font-medium">Aquí aún no hay ningún mapa</p>
        <p className="text-muted">
          Conecta un repositorio de GitHub y su mapa se creará solo. Solo leemos el código: no se
          cambia nada.
        </p>
        {connectLink}
        {createLink && (
          <>
            <p className="text-muted">¿Todavía no tienes código? Empieza un proyecto desde cero.</p>
            {createLink}
          </>
        )}
        <ExampleLink />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <p className="font-medium">Aquí aún no hay ningún mapa</p>
      <p className="text-muted">
        El mapa de un proyecto aparece cuando se analiza su código y se sube el resultado.{" "}
        {role === "viewer"
          ? "Lo verás aquí en cuanto alguien de tu equipo lo suba."
          : "De momento se hace con un comando: si no programas, pídeselo a quien lleve el código."}
      </p>
      <ExampleLink />
      {role !== "viewer" && (
        <a href={GUIDE} target="_blank" rel="noreferrer" className="text-accent underline">
          Cómo subir un análisis (para quien programa)
        </a>
      )}
    </div>
  );
}

function ExampleLink() {
  return (
    <Link
      to="/"
      search={{ [EXAMPLE_PARAM]: "nova-store", [SCREEN_PARAM]: "mapa" }}
      className={SECONDARY}
    >
      Ver un mapa de ejemplo
    </Link>
  );
}
