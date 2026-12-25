// Enlace de una invitación (ADR-053, L6). El secreto va tras `#`: el navegador no lo manda al
// servidor de la web, así que no queda en sus registros ni en el `Referer`.
export const INVITATION_PATH = "/invitacion";

export function invitationUrl(webOrigin: string, secret: string): string {
  return `${webOrigin}${INVITATION_PATH}#${secret}`;
}
