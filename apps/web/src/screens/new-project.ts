/**
 * Lo elegido al crear un proyecto desde cero (ADR-063). Hay que salir a GitHub y volver, así que se guarda en
 * esta pestaña (`sessionStorage`). No lleva ningún secreto, y al leerlo se comprueba como cualquier dato de fuera.
 */
import { START_APIS, type StartPieces } from "../api/parse.ts";

const KEY = "infra-map:proyecto-nuevo";

/** Los nombres que admite GitHub. */
export const REPOSITORY_NAME = "[A-Za-z0-9._\\-]{1,100}";
const NAME = new RegExp(`^${REPOSITORY_NAME}$`);

export interface NewProject {
  name: string;
  pieces: StartPieces;
  /** La persona dice que ya creó el repositorio en GitHub. */
  created: boolean;
  /** El repositorio que eligió para llenarlo. */
  githubId?: number | undefined;
}

export function readNewProject(workspaceId: string): NewProject | undefined {
  let data: unknown;
  try {
    data = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return undefined;
  }
  if (typeof data !== "object" || data === null) return undefined;
  const saved = data as Record<string, unknown>;
  const { name, web, created, githubId } = saved;
  if (saved["workspaceId"] !== workspaceId || typeof name !== "string" || !NAME.test(name)) {
    return undefined;
  }
  const api = START_APIS.find((id) => id === saved["api"]) ?? null;
  if (typeof web !== "boolean" || (!web && api === null)) return undefined;
  return {
    name,
    pieces: { web, api },
    created: created === true,
    githubId: Number.isSafeInteger(githubId) ? (githubId as number) : undefined,
  };
}

export function saveNewProject(workspaceId: string, project: NewProject | undefined): void {
  try {
    if (project === undefined) sessionStorage.removeItem(KEY);
    else {
      const { pieces, ...rest } = project;
      sessionStorage.setItem(KEY, JSON.stringify({ workspaceId, ...rest, ...pieces }));
    }
  } catch {
    // Sin almacenamiento, al volver de GitHub hay que elegirlo otra vez.
  }
}

/** La página de GitHub que crea el repositorio, ya rellenada. */
export function newRepositoryUrl(name: string): string {
  const params = new URLSearchParams({
    name,
    description: "Proyecto creado con Infra Map",
    visibility: "private",
  });
  return `https://github.com/new?${params.toString()}`;
}
