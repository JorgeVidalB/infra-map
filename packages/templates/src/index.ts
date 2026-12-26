/**
 * Plantillas de las piezas que se añaden desde el mapa (ADR-062). Lo único que entra de fuera es el
 * nombre, y solo con el formato de `isPieceName`.
 */
import templates from "./templates.generated.json" with { type: "json" };

export const TEMPLATE_IDS = ["web-react", "api-go", "api-python"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export interface TemplateFile {
  /** Ruta dentro de la carpeta de la pieza. */
  readonly path: string;
  readonly text: string;
}

/** Nombre que llevan las plantillas y que se cambia por el de la pieza. */
export const PLACEHOLDER = "nombre-pieza";

export const MAX_PIECE_NAME = 40;
const PIECE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Nombres que no sirven: las carpetas que el analizador se salta (la pieza no saldría en el mapa), los
 * paquetes de las propias plantillas (chocarían con la pieza) y los que Go o Windows reservan.
 */
const RESERVED: ReadonlySet<string> = new Set(
  [
    "build coverage dist out target vendor venv",
    "react react-dom vite vitest typescript",
    "fastapi uvicorn pytest httpx2",
    "all cmd internal main std test testdata tool work",
    "aux con nul prn",
  ].flatMap((names) => names.split(" ")),
);
const WINDOWS_DEVICE = /^(?:com|lpt)[0-9]$/;

export function isTemplateId(value: string): value is TemplateId {
  return (TEMPLATE_IDS as readonly string[]).includes(value);
}

export function isPieceName(name: string): boolean {
  return (
    name.length <= MAX_PIECE_NAME &&
    PIECE_NAME.test(name) &&
    !RESERVED.has(name) &&
    !WINDOWS_DEVICE.test(name)
  );
}

/** Los archivos de una pieza nueva. Falla si el nombre no sirve. */
export function renderTemplate(id: TemplateId, name: string): TemplateFile[] {
  if (!isPieceName(name)) throw new Error("Nombre de pieza no válido");
  return Object.entries(templates[id]).map(([path, text]) => ({
    path,
    text: text.replaceAll(PLACEHOLDER, name),
  }));
}
