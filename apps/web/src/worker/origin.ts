/**
 * Origen aceptable para un mensaje a un worker: vacío (el de un worker dedicado, que solo recibe de
 * la página que lo creó) o el del propio sitio.
 */
export function isTrustedOrigin(origin: string, ownOrigin: string): boolean {
  return origin === "" || origin === ownOrigin;
}
