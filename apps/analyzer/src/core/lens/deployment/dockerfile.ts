/**
 * Lectura de un Dockerfile para la lente de despliegue (ADR-031, E2). Línea a línea, sin parser
 * externo ni expresiones con retroceso. Solo se miran `FROM`, `USER`, `ADD` y `RUN`, y de ellos
 * solo se devuelven hechos (imagen normalizada, números de línea, sí/no): nunca el texto.
 */
import { normalizeImage } from "../../manifest/compose.ts";
import { PIPE_TO_SHELL } from "./rules.ts";

/** Instrucciones máximas que se miran de un archivo. */
export const MAX_INSTRUCTIONS = 2000;

/** Imagen de una etapa `FROM`. */
export type BaseImage =
  | { kind: "image"; full: string; short: string; tag?: string | undefined; digest: boolean }
  /** `scratch`: sin imagen base. */
  | { kind: "scratch" }
  /** Otra etapa del mismo archivo (`FROM build`). */
  | { kind: "stage"; index: number }
  /** Con variables (`FROM $BASE`) o sin formato válido: no se juzga. */
  | { kind: "unknown" };

export interface Stage {
  base: BaseImage;
  line: number;
  /** Último `USER` de la etapa: `root`, otro usuario o con variables (`unknown`). */
  user?: "root" | "user" | "unknown" | undefined;
}

export interface DockerfileFacts {
  stages: Stage[];
  /** Líneas de `ADD` con una URL como origen. */
  addUrlLines: number[];
  /** Líneas de `RUN` que descargan y pasan a un shell (`curl … | sh`). */
  pipeShellLines: number[];
}

interface Instruction {
  keyword: string;
  args: string;
  line: number;
}

/** Hechos del Dockerfile, o `undefined` si no tiene ningún `FROM`. */
export function readDockerfile(text: string): DockerfileFacts | undefined {
  const stages: Stage[] = [];
  const stageNames = new Map<string, number>();
  const facts: DockerfileFacts = { stages, addUrlLines: [], pipeShellLines: [] };
  for (const { keyword, args, line } of instructions(text)) {
    const current = stages.at(-1);
    switch (keyword) {
      case "FROM": {
        const { image, alias } = fromArgs(args);
        stages.push({ base: baseImage(image, stageNames), line });
        if (alias !== undefined) stageNames.set(alias, stages.length - 1);
        break;
      }
      case "USER":
        if (current) current.user = userKind(args);
        break;
      case "ADD":
        if (current && addsUrl(args)) facts.addUrlLines.push(line);
        break;
      case "RUN":
        if (current && PIPE_TO_SHELL.test(args)) facts.pipeShellLines.push(line);
        break;
    }
  }
  return stages.length === 0 ? undefined : facts;
}

/**
 * Instrucciones con sus líneas de continuación (`\` al final) unidas. Los comentarios y las líneas
 * vacías no cuentan; un comentario dentro de una continuación tampoco (como hace Docker).
 */
function* instructions(text: string): Generator<Instruction> {
  let pending: Instruction | undefined;
  let count = 0;
  let lineNumber = 0;
  for (const raw of text.split("\n")) {
    lineNumber++;
    const trimmed = raw.trim();
    if (trimmed.startsWith("#") || (trimmed === "" && pending === undefined)) continue;
    const continues = trimmed.endsWith("\\");
    const body = continues ? trimmed.slice(0, -1) : trimmed;
    if (pending === undefined) {
      const space = body.search(/\s/);
      const keyword = (space === -1 ? body : body.slice(0, space)).toUpperCase();
      pending = { keyword, args: space === -1 ? "" : body.slice(space + 1), line: lineNumber };
    } else {
      pending.args += ` ${body}`;
    }
    if (continues) continue;
    yield pending;
    pending = undefined;
    if (++count >= MAX_INSTRUCTIONS) return;
  }
  if (pending !== undefined) yield pending;
}

/** `[--platform=…] imagen [AS nombre]`. */
function fromArgs(args: string): { image: string | undefined; alias: string | undefined } {
  const words = args.split(/\s+/).filter((w) => w !== "" && !w.startsWith("--"));
  const image = words[0];
  const alias = words[1]?.toUpperCase() === "AS" ? words[2]?.toLowerCase() : undefined;
  return { image, alias };
}

function baseImage(image: string | undefined, stageNames: ReadonlyMap<string, number>): BaseImage {
  if (image === undefined || image.includes("$")) return { kind: "unknown" };
  const lower = image.toLowerCase();
  if (lower === "scratch") return { kind: "scratch" };
  const stage = stageNames.get(lower);
  if (stage !== undefined) return { kind: "stage", index: stage };
  const normalized = normalizeImage(image);
  if (normalized === undefined) return { kind: "unknown" };
  return { kind: "image", ...normalized, digest: image.includes("@sha256:") };
}

/** `USER nombre[:grupo]`: `root` y `0` son root; con variables no se sabe. */
function userKind(args: string): Stage["user"] {
  const user = args.trim().split(/[\s:]/)[0] ?? "";
  if (user === "" || user.includes("$")) return "unknown";
  return user === "root" || user === "0" ? "root" : "user";
}

/** `ADD [--opciones] origen… destino` con algún origen `http(s)://`. */
function addsUrl(args: string): boolean {
  const words = args.split(/\s+/).filter((w) => w !== "" && !w.startsWith("--"));
  return words.slice(0, -1).some((w) => /^https?:\/\//i.test(w));
}

/** La imagen de la que parte la etapa final, siguiendo `FROM <etapa>`. */
export function finalBase(stages: readonly Stage[]): BaseImage | undefined {
  let stage = stages.at(-1);
  for (let hops = 0; stage !== undefined && hops < stages.length; hops++) {
    if (stage.base.kind !== "stage") return stage.base;
    stage = stages[stage.base.index];
  }
  return undefined;
}

/**
 * Usuario con el que corre la imagen final: el último `USER` de la etapa final o, si no tiene, de
 * la etapa de la que parte (`FROM build`). Sin ninguno, root.
 */
export function finalUser(stages: readonly Stage[]): "root" | "user" | "unknown" {
  let stage = stages.at(-1);
  for (let hops = 0; stage !== undefined && hops < stages.length; hops++) {
    if (stage.user !== undefined) return stage.user;
    if (stage.base.kind !== "stage") return baseUser(stage.base);
    stage = stages[stage.base.index];
  }
  return "root";
}

/** Usuario por defecto de una imagen base: root, salvo las variantes `nonroot` (distroless). */
function baseUser(base: BaseImage): "root" | "user" | "unknown" {
  if (base.kind === "unknown") return "unknown";
  if (base.kind !== "image") return "root";
  return base.tag?.includes("nonroot") === true || base.short.includes("nonroot") ? "user" : "root";
}
