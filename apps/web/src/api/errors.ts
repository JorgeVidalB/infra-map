/**
 * Errores de la API y de las llaves de acceso, con mensaje fijo (ADR-034, D8): nunca se cita la
 * respuesta.
 */
export const ERROR_MESSAGES = {
  unauthorized: "tienes que volver a entrar",
  forbidden: "no tienes permiso para hacer esto",
  not_found: "no existe o no tienes acceso",
  rate_limited: "demasiadas peticiones; prueba de nuevo en un minuto",
  server: "la API ha fallado; prueba más tarde",
  network: "no se pudo conectar con la API",
  timeout: "la API tardó demasiado en responder",
  too_large: "la respuesta de la API es demasiado grande",
  bad_response: "la API respondió algo inesperado",
  unavailable: "esta web no tiene API",
  // Del dominio de la API.
  already_exists: "ya existe",
  quota_exceeded: "has llegado al máximo permitido",
  workspaces_not_allowed: "tu cuenta no puede crear workspaces",
  last_owner: "tiene que quedar al menos un dueño",
  last_passkey: "es tu única llave: añade otra antes de borrarla",
  recent_login_required: "confirma antes que eres tú",
  editing_disabled: "GitHub no nos da permiso para proponer cambios en este repositorio",
  proposal_open: "ya hay una propuesta sin aceptar en este proyecto",
  map_outdated:
    "las correcciones del repositorio cambiaron después de hacer este mapa; ábrelo otra vez cuando se actualice",
  invalid_edit: "algún texto no se admite: quita claves, enlaces raros o símbolos invisibles",
  invalid_file:
    "el archivo .infra-map.yaml del repositorio tiene errores; hay que corregirlo a mano",
  no_changes: "el repositorio ya tiene esos cambios",
  nothing_to_fix: "este aviso no se puede arreglar solo; hay que hacerlo a mano",
  fix_busy: "ya se están preparando otros arreglos; espera a que terminen",
  invalid_piece:
    "ese nombre no se admite: usa minúsculas, números y guiones, empieza por una letra y evita palabras como «test» o «dist»",
  folder_taken: "ya hay algo con ese nombre en esa carpeta; elige otro",
  js_workspace:
    "este proyecto agrupa sus piezas de JavaScript, y una web nueva no saldría en el mapa; de momento, tiene que añadirla quien programa",
  repository_not_empty: "ese repositorio ya tiene archivos, y no se ha cambiado nada",
  contains_secret:
    "el texto parece llevar una clave o una contraseña; quítala y vuelve a intentarlo",
  reason_required: "hay problemas urgentes: explica por qué se entrega así",
  draft_changed: "el borrador cambió en otra ventana; cárgalo otra vez para seguir",
  review_incomplete: "falta algo por rellenar en el informe",
  pull_not_found: "ese número no es de ninguna propuesta (PR) de este repositorio",
  not_a_member: "esa persona ya no está en el equipo",
  // Del navegador, al usar una llave.
  cancelled: "no se completó; puedes intentarlo otra vez",
  unsupported: "este navegador no admite llaves de acceso; actualízalo o usa otro",
  already_here: "este dispositivo ya tiene una llave de tu cuenta",
} as const;

export type ApiErrorCode = keyof typeof ERROR_MESSAGES;

export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: ApiErrorCode };

export function failed(error: ApiErrorCode): { ok: false; error: ApiErrorCode } {
  return { ok: false, error };
}
