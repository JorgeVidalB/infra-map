/**
 * URL que se puede usar en un `href`. El contrato ya exige `^https?://`, pero se vuelve a
 * comprobar aquí: un `href` es donde una URL `javascript:` ejecutaría código (ADR-009).
 */
export function safeUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}
