/** Descarga de un commit desde GitHub (ADR-056, J5 y J8), con un permiso de lectura de un solo uso. */
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import { extractTar, TarError } from "./tar.ts";
import { WorkerError } from "./errors.ts";

const API = "https://api.github.com";
const API_VERSION = "2026-03-10";
/** De donde GitHub sirve los archivos. La redirección no puede llevar a otro sitio. */
const ARCHIVE_ORIGIN = "https://codeload.github.com";

export const DOWNLOAD_LIMITS = {
  /** Comprimido. */
  maxDownloadBytes: 200 * 1024 * 1024,
  maxBytes: 1024 * 1024 * 1024,
  maxEntries: 200_000,
} as const;

export interface Archive {
  /** Permiso de lectura para este repositorio. */
  token: string;
  /** `dueño/repo`. */
  fullName: string;
  commit: string;
}

export interface DownloadOptions {
  signal: AbortSignal;
  fetch?: typeof fetch;
  limits?: { maxDownloadBytes: number; maxBytes: number; maxEntries: number };
}

function githubHeaders(token: string) {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "user-agent": "infra-map",
    "x-github-api-version": API_VERSION,
  };
}

async function* capped(body: AsyncIterable<Uint8Array>, max: number): AsyncGenerator<Uint8Array> {
  let total = 0;
  for await (const chunk of body) {
    total += chunk.length;
    if (total > max) throw new WorkerError("too_large");
    yield chunk;
  }
}

/** Extrae el commit en `dir`. */
export async function downloadRepository(
  { token, fullName, commit }: Archive,
  dir: string,
  { signal, fetch: fetchImpl = fetch, limits = DOWNLOAD_LIMITS }: DownloadOptions,
): Promise<void> {
  try {
    const link = await fetchImpl(`${API}/repos/${fullName}/tarball/${commit}`, {
      headers: githubHeaders(token),
      redirect: "manual",
      signal,
    });
    await link.body?.cancel();
    const location = link.headers.get("location") ?? "";
    if (link.status !== 302 || !URL.canParse(location)) throw new WorkerError("github");
    const url = new URL(location);
    if (url.origin !== ARCHIVE_ORIGIN) throw new WorkerError("github");
    // Sin el permiso: la dirección ya lleva el suyo, que dura 5 minutos.
    const archive = await fetchImpl(url, {
      headers: { "user-agent": "infra-map" },
      redirect: "error",
      signal,
    });
    if (!archive.ok || archive.body === null) throw new WorkerError("github");
    const packed = Readable.from(capped(archive.body, limits.maxDownloadBytes));
    const unpacked = createGunzip();
    // `pipe` no pasa los errores: sin esto, un corte dejaría la lectura esperando.
    packed.once("error", (error) => unpacked.destroy(error));
    try {
      await extractTar(packed.pipe(unpacked), dir, limits);
    } finally {
      packed.destroy();
      unpacked.destroy();
    }
  } catch (error) {
    if (signal.aborted || error instanceof WorkerError) throw error;
    if (error instanceof TarError && error.code === "too_large") throw new WorkerError("too_large");
    // Un corte de red, o un archivo a medias.
    throw new WorkerError("github");
  }
}

/** Anula el permiso. Si no se puede, caduca solo en una hora. */
export async function revokeToken(token: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const response = await fetchImpl(`${API}/installation/token`, {
      method: "DELETE",
      headers: githubHeaders(token),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
  } catch {
    // Nada más que hacer.
  }
}
