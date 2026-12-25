/**
 * Rangos de versión que pueden ir al grafo. Cualquier otra cosa se descarta: un `git+https:`,
 * `file:`, `npm:`, `workspace:` o una URL puede llevar credenciales y nunca va al grafo (ADR-009).
 */
const SAFE_RANGE =
  /^(?:[~^]|[<>]=?|=)?v?\d{1,9}(?:\.(?:\d{1,9}|[xX*])){0,2}(?:-[0-9A-Za-z.]{1,30})?$/;

/** La versión declarada si es un rango simple; si no, `undefined`. */
export function safeVersion(declared: string | undefined): string | undefined {
  if (declared === undefined) return undefined;
  const version = declared.trim();
  return SAFE_RANGE.test(version) ? version : undefined;
}
