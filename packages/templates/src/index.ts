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

/** Carpetas que el analizador se salta: la pieza no saldría en el mapa. */
const IGNORED: ReadonlySet<string> = new Set(
  "bower_components build coverage dist node_modules out target vendor venv __pycache__".split(" "),
);
/**
 * Otros nombres que no sirven: los paquetes de las propias plantillas (chocarían con la pieza) y los que Go
 * o Windows reservan.
 */
const RESERVED: ReadonlySet<string> = new Set(
  [
    "react react-dom vite vitest typescript",
    "fastapi uvicorn pytest httpx2",
    "all cmd internal main std test testdata tool work",
    "aux con nul prn",
  ].flatMap((names) => names.split(" ")),
);
const WINDOWS_DEVICE = /^(?:com|lpt)[0-9]$/;

/** Plantillas que no salen en el mapa si el proyecto agrupa sus piezas de JavaScript (P5). */
export const JS_WORKSPACE_TEMPLATES: ReadonlySet<TemplateId> = new Set(["web-react"]);

export const MAX_PIECE_FOLDER = 100;
const FOLDER_PART = /^[A-Za-z0-9_](?:[\w.-]*[\w-])?$/;

export function isTemplateId(value: string): value is TemplateId {
  return (TEMPLATE_IDS as readonly string[]).includes(value);
}

export function isPieceName(name: string): boolean {
  return (
    name.length <= MAX_PIECE_NAME &&
    PIECE_NAME.test(name) &&
    !IGNORED.has(name) &&
    !RESERVED.has(name) &&
    !WINDOWS_DEVICE.test(name)
  );
}

/** Carpeta que contiene la pieza; vacía, la raíz. Ninguna parte empieza por punto. */
export function isPieceFolder(folder: string): boolean {
  if (folder === "") return true;
  return (
    folder.length <= MAX_PIECE_FOLDER &&
    folder
      .split("/")
      .every((part) => FOLDER_PART.test(part) && !IGNORED.has(part) && !WINDOWS_DEVICE.test(part))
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
