// Cuotas y límites de la API (ADR-033, B4 y B6). El plan gratis de Neon tiene 0,5 GB: las cuotas
// acotan lo que un workspace puede guardar sin borrar historial (la fase 8 lo necesita).
export const MAX_PROJECTS_PER_WORKSPACE = 50;
// Los que tiene como dueña una persona (ADR-065).
export const MAX_WORKSPACES_PER_OWNER = 50;
export const MAX_ANALYSES_PER_PROJECT = 200;

// Grafos: 5 MiB por defecto (saleor ocupa 97 KB) y nunca más que el validador del contrato.
export const DEFAULT_GRAPH_MAX_BYTES = 5 * 1024 * 1024;
export const GRAPH_MAX_BYTES_CEILING = 50 * 1024 * 1024;

// Límite de peticiones por token (o por IP sin token), por minuto.
export const WRITE_RATE_PER_MINUTE = 60;
export const READ_RATE_PER_MINUTE = 600;

// Tokens: caducidad por defecto y máxima, en días.
export const TOKEN_DEFAULT_DAYS = 90;
export const TOKEN_MAX_DAYS = 365;

// Sesiones de la web, en días (ADR-053, L2).
export const SESSION_IDLE_DAYS = 7;
export const SESSION_MAX_DAYS = 30;

// Llaves de acceso (ADR-054): por persona, vida del reto y códigos de recuperación.
export const MAX_PASSKEYS_PER_USER = 10;
export const CHALLENGE_MINUTES = 5;
export const RECOVERY_CODES = 10;
export const ADMIN_RECOVERY_HOURS = 24;
// Cambiar cómo se entra exige haber entrado hace poco.
export const RECENT_LOGIN_MINUTES = 10;

// Invitaciones (ADR-053, L6): caducidad en días y pendientes a la vez por workspace.
export const INVITATION_DAYS = 7;
export const MAX_PENDING_INVITATIONS = 50;

// GitHub (ADR-055): vida de la lista de repositorios que se pueden conectar y su tamaño máximo.
export const GITHUB_OFFER_MINUTES = 60;
export const MAX_GITHUB_OFFERS = 1000;

// Tokens activos por workspace.
export const MAX_TOKENS_PER_WORKSPACE = 50;

// Análisis en segundo plano (ADR-056, J6). El proceso se corta solo a los 10 minutos; a quien no
// responde se le mata un poco después, y un trabajo sin noticias se da por perdido más tarde aún.
export const MAX_RUNNING_JOBS = 4;
export const MAX_RUNNING_JOBS_PER_WORKSPACE = 2;
export const MAX_JOB_ATTEMPTS = 3;
export const JOB_KILL_MS = 10.5 * 60_000;
export const JOB_LEASE_MINUTES = 12;
// Espera antes de cada reintento: por el número de intentos ya hechos.
export const JOB_RETRY_SECONDS = 20;

// Actualizar solo (ADR-057, K1 y K3): descanso entre dos análisis automáticos de un proyecto y cada
// cuánto se pregunta a GitHub si hay código nuevo.
export const AUTO_ANALYSIS_PAUSE_MINUTES = 5;
export const DEFAULT_REFRESH_MINUTES = 5;
export const REFRESH_MINUTES_CEILING = 1440;
// Avisos de GitHub: GitHub admite hasta 25 MB, y lo que no quepa lo recoge el repaso. Llama desde pocas
// direcciones, así que el límite por IP y minuto es más alto que el de las personas.
export const WEBHOOK_MAX_BYTES = 5 * 1024 * 1024;
export const WEBHOOK_RATE_PER_MINUTE = 1200;

// Propuestas de cambios (ADR-060): una que no acabó de crearse deja de contar pasado este tiempo.
export const PROPOSAL_STALE_MINUTES = 5;

// Arreglos de avisos (ADR-061): cuántos se preparan a la vez por workspace, cuántos archivos toca uno y
// cuándo se da por perdido uno que no acaba, algo después de matar su proceso.
export const MAX_PREPARING_FIXES = 2;
export const MAX_FIX_FILES = 20;
export const FIX_STALE_MINUTES = 12;

// Comprobaciones de GitHub Actions (ADR-059): cuántas se guardan por repositorio y el largo de su nombre.
export const MAX_CHECKS_PER_REPOSITORY = 20;
export const CHECK_NAME_MAX = 100;

// Entregas (ADR-065): cuántas guarda un proyecto y cuántas direcciones y tareas lleva una.
export const MAX_DELIVERIES_PER_PROJECT = 20;
export const MAX_DELIVERY_SITES = 10;
export const MAX_DELIVERY_TASKS = 100;
export const DELIVERY_TEXT_MAX = 3000;

// Informes de revisión cerrados que guarda un proyecto (ADR-068).
export const MAX_REVIEWS_PER_PROJECT = 20;

// Tareas (ADR-064): cuántas guarda un proyecto, cerradas incluidas, y cuántas piezas señala una.
export const MAX_TASKS_PER_PROJECT = 300;
export const MAX_TASK_PIECES = 20;
/** Cambios abiertos que se miran en GitHub de una vez; en la siguiente, primero los demás. */
export const MAX_TASK_PULLS_CHECKED = 20;

// Traspaso (ADR-065): cuentas de un proyecto que alguien ha marcado o añadido.
export const MAX_HANDOVER_ACCOUNTS = 100;
