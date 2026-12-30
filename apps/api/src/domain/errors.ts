// Errores del dominio (ADR-033, B8). No dependen de Fastify: la capa HTTP los traduce a un estado y
// un código estable. Nunca llevan datos de la petición.

export const DOMAIN_ERRORS = {
  not_found: 404,
  already_exists: 409,
  quota_exceeded: 409,
  // El único dueño no se puede quitar ni bajar de rol (ADR-053, L5).
  last_owner: 409,
  // La única llave de acceso no se puede borrar (ADR-054, P4).
  last_passkey: 409,
  // La persona no puede crear workspaces (ADR-065, C2).
  workspaces_not_allowed: 403,
  // Hay que volver a entrar antes de cambiar llaves o códigos.
  recent_login_required: 403,
  // Proponer cambios en el mapa (ADR-060). Falta el permiso de escritura en GitHub.
  editing_disabled: 409,
  // El proyecto ya tiene una propuesta sin aceptar ni cerrar.
  proposal_open: 409,
  // `.infra-map.yaml` cambió después de hacer el mapa que se está viendo.
  map_outdated: 409,
  invalid_edit: 422,
  // El archivo del repositorio está mal escrito o no se puede cambiar solo.
  invalid_file: 422,
  no_changes: 422,
  // Arreglar avisos (ADR-061). En ese mapa no hay nada de ese aviso que se pueda arreglar solo.
  nothing_to_fix: 422,
  // El workspace ya está preparando los que puede a la vez.
  fix_busy: 409,
  // Añadir piezas (ADR-062). El nombre o la carpeta no sirven.
  invalid_piece: 422,
  // Ya hay algo con ese nombre en el repositorio.
  folder_taken: 409,
  // El proyecto agrupa sus piezas de JavaScript: la nueva no saldría en el mapa.
  js_workspace: 409,
  // Crear desde cero (ADR-063). El repositorio ya tiene algo: solo se cambia con un PR.
  repository_not_empty: 409,
  // Tareas (ADR-064). El texto lleva algo con forma de clave.
  contains_secret: 422,
  // El responsable no es miembro del workspace.
  not_a_member: 422,
  // Entregas (ADR-065). Con problemas urgentes hay que decir por qué se entrega.
  reason_required: 422,
  // Informe de revisión (ADR-068). El borrador cambió en otra ventana.
  draft_changed: 409,
  // Falta algo por rellenar.
  review_incomplete: 422,
  // Ese cambio no existe en el repositorio.
  pull_not_found: 422,
} as const;

export type DomainErrorCode = keyof typeof DOMAIN_ERRORS;

export class DomainError extends Error {
  override name = "DomainError";
  readonly code: DomainErrorCode;
  readonly statusCode: number;

  constructor(code: DomainErrorCode) {
    super(code);
    this.code = code;
    this.statusCode = DOMAIN_ERRORS[code];
  }
}
