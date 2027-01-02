/**
 * Bienvenida: lo primero que se ve sin sesión (ADR-071). Explica qué hace Infra Map y deja entrar, ver un
 * ejemplo o abrir un graph.json, que también se puede arrastrar.
 */
import { useState, type DragEvent, type ReactNode } from "react";
import { EXAMPLES, type GraphExample } from "../graph/examples.ts";
import { OpenFile } from "./OpenFile.tsx";
import { PRIMARY, SECONDARY } from "./ui.tsx";

/** Lo que se puede abrir sin un proyecto de la API. */
export interface OpenActions {
  onFile: (file: File) => void;
  onExample: (example: GraphExample) => void;
}

const [STORE, OWN_MAP] = EXAMPLES;

const BENEFITS = [
  {
    title: "Mira cómo está hecho",
    text: "Qué aplicaciones, bases de datos y servicios usa, y cómo se conectan.",
  },
  {
    title: "Sabe qué arreglar",
    text: "Los problemas, del más urgente al menos, y qué puede pasar si se dejan.",
  },
  {
    title: "Entrega con pruebas",
    text: "Un informe en PDF para el cliente, con lo que se revisó y lo que cambió.",
  },
];

export function Welcome({
  onFile,
  onExample,
  signIn,
}: OpenActions & {
  /** Enlace para entrar; sin API no hay. Recibe sus clases. */
  signIn?: ((className: string) => ReactNode) | undefined;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 py-4 md:py-8">
      <div className="flex flex-wrap items-center gap-10">
        <div className="min-w-0 flex-[1_1_20rem]">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight text-balance md:text-5xl">
            Entiende cómo está hecho tu software
          </h2>
          <p className="mt-4 max-w-prose text-xl text-muted">
            Infra Map lee el código, dibuja sus piezas en un mapa y te dice qué arreglar primero,
            con palabras sencillas.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {signIn?.(PRIMARY)}
            {STORE && (
              <button
                type="button"
                className={signIn ? SECONDARY : PRIMARY}
                onClick={() => onExample(STORE)}
              >
                Ver un proyecto de ejemplo
              </button>
            )}
          </div>
          {signIn && (
            <p className="mt-4 text-sm text-muted">
              ¿No tienes cuenta? Pide una invitación a quien lleve tu proyecto.
            </p>
          )}
        </div>
        <SampleMap />
      </div>

      <ul className="flex flex-wrap gap-x-10 gap-y-6 border-t border-line pt-8">
        {BENEFITS.map(({ title, text }) => (
          <li key={title} className="flex-[1_1_16rem]">
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-1 text-muted">{text}</p>
          </li>
        ))}
      </ul>

      <DropZone onFile={onFile} />
      {OWN_MAP && (
        <p className="text-sm text-muted">
          Para quien programa:{" "}
          <button
            type="button"
            className="text-accent underline"
            onClick={() => onExample(OWN_MAP)}
          >
            mira el mapa de Infra Map
          </button>
          , hecho con su propio código.
        </p>
      )}
    </div>
  );
}

function DropZone({ onFile }: Pick<OpenActions, "onFile">) {
  const [dragging, setDragging] = useState(false);
  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    // Si se sueltan varios archivos, solo se lee el primero.
    const file = event.dataTransfer.files[0];
    if (file) onFile(file);
  };
  return (
    <section
      aria-label="Abrir un mapa guardado"
      data-testid="drop-zone"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-dashed p-5 transition-colors ${
        dragging ? "border-accent bg-accent-soft" : "border-line"
      }`}
    >
      <p className="flex-[1_1_17rem] text-muted">
        <strong className="font-semibold text-ink">¿Ya tienes un mapa guardado?</strong> Arrastra
        aquí el archivo graph.json o elígelo. No sale de tu navegador.
      </p>
      <OpenFile onFile={onFile} className={SECONDARY}>
        Elegir archivo
      </OpenFile>
    </section>
  );
}

const NODE =
  "absolute flex h-16 w-[44%] flex-col justify-center rounded-lg border bg-panel px-3 leading-tight";

/** Un dibujo fijo, no un mapa de verdad: enseña qué se va a ver. */
function SampleMap() {
  return (
    <figure className="min-w-0 flex-[1_1_20rem] rounded-xl border border-line bg-panel">
      <figcaption className="border-b border-line px-5 py-3 font-semibold">
        Tienda en línea de ejemplo
      </figcaption>
      <div className="relative h-80">
        <svg aria-hidden="true" className="absolute inset-0 size-full text-muted">
          <g stroke="currentColor" strokeWidth="1.5">
            <line x1="50%" y1="84" x2="50%" y2="128" />
            <line x1="50%" y1="192" x2="26%" y2="236" />
            <line x1="50%" y1="192" x2="74%" y2="236" />
          </g>
        </svg>
        <SampleNode
          kind="k-frontend"
          name="Tienda web"
          role="Lo que ve el cliente"
          place="left-[28%] top-5"
        />
        <SampleNode
          kind="k-backend"
          name="API principal"
          role="Hace el trabajo"
          place="left-[28%] top-32"
        />
        <SampleNode
          kind="k-database"
          name="PostgreSQL"
          role="Guarda los datos"
          place="left-[4%] top-59"
        />
        <SampleNode
          kind="k-external"
          name="Stripe"
          role="Cobra los pagos"
          place="left-[52%] top-59"
        />
      </div>
      <p className="flex items-baseline gap-2.5 border-t border-line px-5 py-3 text-sm">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-err" />
        <span>
          <strong className="font-semibold">Ejemplo de aviso:</strong> la clave que protege los
          inicios de sesión está escrita en el código.
        </span>
      </p>
    </figure>
  );
}

function SampleNode({
  kind,
  name,
  role,
  place,
}: {
  /** Clase con el color del tipo de pieza. */
  kind: string;
  name: string;
  role: string;
  place: string;
}) {
  return (
    <div className={`${NODE} ${kind} border-[var(--k)] ${place}`}>
      <span className="text-sm font-semibold">{name}</span>
      <span className="text-xs text-muted">{role}</span>
    </div>
  );
}
