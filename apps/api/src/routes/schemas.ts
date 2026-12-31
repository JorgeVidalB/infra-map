import { FIXABLE_RULE_IDS } from "@infra-map/graph-schema/alert-rules";
import { LIGHTS, PENDING, PROBLEM_LEVELS } from "@infra-map/graph-schema/problems";
import { ID_MAX_LENGTH, ID_PATTERN, NODE_KINDS } from "@infra-map/graph-schema/constants";
import {
  EFFORTS,
  MAX_REVIEW_CHECKS,
  MAX_REVIEW_FINDINGS,
  REVIEW_LINE_MAX,
  REVIEW_PRIORITIES,
  REVIEW_TEXT_MAX,
  RISKS,
} from "@infra-map/graph-schema/review-report";
import { MAX_EDITS } from "@infra-map/override";
import { MAX_PIECE_FOLDER, MAX_PIECE_NAME, TEMPLATE_IDS } from "@infra-map/templates";
import { API_TEMPLATE_IDS } from "@infra-map/templates/project";
import { type TProperties, Type } from "typebox";

import {
  DELIVERY_TEXT_MAX,
  MAX_DELIVERY_SITES,
  MAX_DELIVERY_TASKS,
  MAX_FIX_FILES,
  MAX_TASK_PIECES,
  TOKEN_MAX_DAYS,
} from "../domain/limits.ts";
import {
  CHECK_STATES,
  FIX_ERRORS,
  FIX_STATES,
  JOB_ERRORS,
  JOB_STATES,
  PROPOSAL_STATES,
  REPOSITORY_ACCESS,
  TASK_DETAIL_MAX,
  TASK_KINDS,
  TASK_PRIORITIES,
  TASK_PULL_STATES,
  TASK_STATES,
  TASK_TITLE_MAX,
  HANDOVER_ACCOUNT_MAX,
  HANDOVER_NOTE_MAX,
  HANDOVER_STATES,
  HANDOVER_STEPS,
} from "../db/schema.ts";

// Esquemas de las rutas /v1 (ADR-033). Generan la validación de Fastify y el OpenAPI (B9).

const UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const UUID = new RegExp(UUID_PATTERN);
export const isUuid = (value: string): boolean => UUID.test(value);
const Uuid = Type.String({ pattern: UUID_PATTERN });
// Sin caracteres de control ni espacios al principio o al final. Ajv compila los patrones con la
// bandera `u`, así que `\p{Cc}` funciona.
const NAME_PATTERN = "^[^\\s\\p{Cc}](?:[^\\p{Cc}]*[^\\s\\p{Cc}])?$";

const RoleSchema = Type.Union([
  Type.Literal("owner"),
  Type.Literal("editor"),
  Type.Literal("viewer"),
]);

export const WorkspaceParams = Type.Object({ workspaceId: Uuid });
export const ProjectParams = Type.Object({ workspaceId: Uuid, projectId: Uuid });
export const AnalysisParams = Type.Object({ workspaceId: Uuid, projectId: Uuid, analysisId: Uuid });

export const CreateProjectBody = Type.Object(
  { name: Type.String({ minLength: 1, maxLength: 100, pattern: NAME_PATTERN }) },
  { additionalProperties: false },
);

export const ListAnalysesQuery = Type.Object(
  { limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 50 })) },
  { additionalProperties: false },
);

export const Project = Type.Object({
  id: Type.String(),
  name: Type.String(),
  createdAt: Type.String({ format: "date-time" }),
});

export const ProjectList = Type.Object({ items: Type.Array(Project) });

const Count = Type.Integer({ minimum: 0 });

export const HealthList = Type.Object({
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      /** El informe de su último mapa. */
      report: Type.Union([
        Type.Object({ light: Type.Enum([...LIGHTS]), problemCount: Count, urgentCount: Count }),
        Type.Null(),
      ]),
      /** Hay reglas que su último mapa no tuvo: conviene analizarlo otra vez. */
      newRules: Type.Boolean(),
      /** Tareas sin cerrar. */
      tasks: Type.Object({ open: Count, high: Count, review: Count }),
    }),
  ),
});

export const Analysis = Type.Object({
  id: Type.String(),
  projectId: Type.String(),
  schemaVersion: Type.String(),
  sizeBytes: Type.Integer(),
  sha256: Type.String(),
  createdAt: Type.String({ format: "date-time" }),
  commitSha: Type.Union([Type.String(), Type.Null()]),
  analyzerVersion: Type.Union([Type.String(), Type.Null()]),
  report: Type.Union([
    Type.Object({ light: Type.Enum(LIGHTS), problemCount: Count, urgentCount: Count }),
    Type.Null(),
  ]),
  changes: Type.Union([
    Type.Object({
      nodesAdded: Count,
      nodesRemoved: Count,
      nodesChanged: Count,
      edgesAdded: Count,
      edgesRemoved: Count,
      problemsAdded: Count,
      problemsRemoved: Count,
    }),
    Type.Null(),
  ]),
});

export const AnalysisList = Type.Object({ items: Type.Array(Analysis) });

export const UploadResult = Type.Object({ analysis: Analysis, duplicate: Type.Boolean() });

export const InvalidGraph = Type.Object({
  error: Type.Literal("invalid_graph"),
  issues: Type.Array(Type.Object({ path: Type.String(), message: Type.String() })),
});

export const Account = Type.Object({
  user: Type.Object({
    id: Type.String(),
    email: Type.String(),
    name: Type.Union([Type.String(), Type.Null()]),
    canCreateWorkspaces: Type.Boolean(),
  }),
  workspaces: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      role: RoleSchema,
    }),
  ),
});

// Respuestas de `navigator.credentials` en JSON (WebAuthn, `toJSON()`). Lo que no está aquí se
// descarta antes de llegar a la ruta.
const Base64Url = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: "^[A-Za-z0-9_-]+$" });
const CREDENTIAL_ID_MAX = 1364;
const Extensions = Type.Object({}, { additionalProperties: false });
const credential = <T extends TProperties>(response: T) =>
  Type.Object(
    {
      id: Base64Url(CREDENTIAL_ID_MAX),
      rawId: Base64Url(CREDENTIAL_ID_MAX),
      type: Type.Literal("public-key"),
      clientExtensionResults: Extensions,
      response: Type.Object(response, { additionalProperties: false }),
    },
    { additionalProperties: false },
  );

const NewCredential = credential({
  clientDataJSON: Base64Url(4096),
  attestationObject: Base64Url(16_384),
  transports: Type.Optional(
    Type.Array(Type.String({ pattern: "^[a-z-]{1,20}$" }), { maxItems: 7, uniqueItems: true }),
  ),
});

const Name = Type.String({ minLength: 1, maxLength: 100, pattern: NAME_PATTERN });

export const WorkspaceBody = Type.Object({ name: Name }, { additionalProperties: false });

export const CreatedWorkspace = Type.Object({ id: Type.String(), name: Type.String() });

export const WorkspaceSummaryList = Type.Object({
  items: Type.Array(
    Type.Object({
      workspaceId: Type.String(),
      projectCount: Count,
      /** Proyectos con algo que atender ya. */
      urgentCount: Count,
      /** Tareas sin cerrar de todos sus proyectos. */
      openTasks: Count,
    }),
  ),
});

/** Opciones de WebAuthn: las genera la librería y el navegador las entiende tal cual. */
export const PasskeyOptions = Type.Object({}, { additionalProperties: true });

export const LoginBody = Type.Object(
  {
    credential: credential({
      clientDataJSON: Base64Url(4096),
      authenticatorData: Base64Url(4096),
      signature: Base64Url(2048),
      userHandle: Type.Optional(Base64Url(128)),
    }),
  },
  { additionalProperties: false },
);

export const AddPasskeyBody = Type.Object(
  { keyName: Name, credential: NewCredential },
  { additionalProperties: false },
);

export const SignupBody = Type.Object(
  { name: Type.Optional(Name), keyName: Name, credential: NewCredential },
  { additionalProperties: false },
);

export const RecoveryCodes = Type.Object({ recoveryCodes: Type.Array(Type.String()) });

export const SignupResult = Type.Object({
  workspaceId: Type.String(),
  recoveryCodes: Type.Array(Type.String()),
});

export const RecoveryBody = Type.Object(
  { code: Type.String({ minLength: 1, maxLength: 64 }) },
  { additionalProperties: false },
);

export const PasskeyParams = Type.Object({ passkeyId: Uuid });

export const PasskeyList = Type.Object({
  items: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      backedUp: Type.Boolean(),
      createdAt: Type.String({ format: "date-time" }),
      lastUsedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
    }),
  ),
  recoveryCodesLeft: Type.Integer(),
});

export const NoContent = Type.Null();

export const MemberParams = Type.Object({ workspaceId: Uuid, userId: Uuid });
export const InvitationParams = Type.Object({ workspaceId: Uuid, invitationId: Uuid });
export const TokenParams = Type.Object({ workspaceId: Uuid, tokenId: Uuid });

export const MemberList = Type.Object({
  items: Type.Array(
    Type.Object({
      userId: Type.String(),
      email: Type.String(),
      name: Type.Union([Type.String(), Type.Null()]),
      role: RoleSchema,
      since: Type.String({ format: "date-time" }),
    }),
  ),
});

export const SetRoleBody = Type.Object({ role: RoleSchema }, { additionalProperties: false });

const Invitation = Type.Object({
  id: Type.String(),
  email: Type.String(),
  role: RoleSchema,
  createdAt: Type.String({ format: "date-time" }),
  expiresAt: Type.String({ format: "date-time" }),
});

export const InvitationList = Type.Object({ items: Type.Array(Invitation) });

// El correo de la persona invitada: una etiqueta. Solo ASCII visible.
export const EMAIL_PATTERN = "^[!-?A-~]{1,64}@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+$";

export const CreateInvitationBody = Type.Object(
  { email: Type.String({ maxLength: 254, pattern: EMAIL_PATTERN }), role: RoleSchema },
  { additionalProperties: false },
);

export const CreatedInvitation = Type.Object({ invitation: Invitation, url: Type.String() });

export const InvitationSecretBody = Type.Object(
  { secret: Type.String({ pattern: "^[A-Za-z0-9_-]{43}$" }) },
  { additionalProperties: false },
);

export const ReceivedInvitation = Type.Object({
  email: Type.String(),
  workspace: Type.Object({ name: Type.String() }),
  role: RoleSchema,
});

export const AcceptedInvitation = Type.Object({ workspaceId: Type.String() });

const Scopes = Type.Array(Type.Union([Type.Literal("read"), Type.Literal("write")]), {
  minItems: 1,
  maxItems: 2,
  uniqueItems: true,
});

export const TokenList = Type.Object({
  items: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      scopes: Scopes,
      createdAt: Type.String({ format: "date-time" }),
      expiresAt: Type.String({ format: "date-time" }),
    }),
  ),
});

export const CreateTokenBody = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 100, pattern: NAME_PATTERN }),
    scopes: Scopes,
    days: Type.Optional(Type.Integer({ minimum: 1, maximum: TOKEN_MAX_DAYS })),
  },
  { additionalProperties: false },
);

export const CreatedToken = Type.Object({
  id: Type.String(),
  token: Type.String(),
  expiresAt: Type.String({ format: "date-time" }),
});

// GitHub (ADR-055). Los ids de GitHub caben en un entero seguro.
const GithubId = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

export const ConnectionParams = Type.Object({ workspaceId: Uuid, connectionId: Uuid });

const Connection = Type.Object({
  id: Type.String(),
  githubId: GithubId,
  fullName: Type.String(),
  /** `removed`: en GitHub quitaron la app o el repositorio, y hay que conectarlo otra vez. */
  access: Type.Enum(REPOSITORY_ACCESS),
  project: Type.Object({ id: Type.String(), name: Type.String() }),
  connectedAt: Type.String({ format: "date-time" }),
});

export const ConnectionList = Type.Object({
  /** Si esta API tiene una GitHub App configurada. */
  enabled: Type.Boolean(),
  items: Type.Array(Connection),
});

export const StartGithubBody = Type.Object(
  { install: Type.Boolean() },
  { additionalProperties: false },
);

export const StartedGithub = Type.Object({ url: Type.String() });

export const OfferList = Type.Object({
  items: Type.Array(
    Type.Object({
      githubId: GithubId,
      fullName: Type.String(),
      private: Type.Boolean(),
      connected: Type.Boolean(),
    }),
  ),
});

export const ConnectBody = Type.Object(
  { githubId: GithubId, projectId: Type.Optional(Uuid) },
  { additionalProperties: false },
);

export const ConnectedRepository = Connection;

// Análisis en segundo plano (ADR-056).
export const JobParams = Type.Object({ jobId: Type.String() });

export const JobList = Type.Object({
  /** Si esta API puede analizar repositorios. */
  enabled: Type.Boolean(),
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      state: Type.Enum(JOB_STATES),
      error: Type.Union([Type.Enum(JOB_ERRORS), Type.Null()]),
      /** Terminó sin mapa nuevo: el código es el mismo que en el último. */
      unchanged: Type.Boolean(),
      createdAt: Type.String({ format: "date-time" }),
      /** En cola, cuándo puede empezar. Pedirlo a mano se salta esa espera. */
      startsAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
      finishedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
    }),
  ),
});

const GithubCheck = Type.Object({
  id: Type.Integer(),
  name: Type.String(),
  state: Type.Enum(CHECK_STATES),
  at: Type.String({ format: "date-time" }),
  url: Type.String(),
});

export const CheckList = Type.Object({
  /** Si esta API puede leer las comprobaciones. */
  enabled: Type.Boolean(),
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      /** Falso si falta aprobar en GitHub el permiso para leerlas. */
      allowed: Type.Boolean(),
      checkedAt: Type.String({ format: "date-time" }),
      checks: Type.Array(GithubCheck),
    }),
  ),
});

// Cambios del mapa por PR (ADR-060). Los textos se comprueban con las reglas de `.infra-map.yaml`. Va sin
// uniones: al quitar campos de más, el validador podría quitar los de la otra variante.
const EditFields = {
  id: Type.String({ minLength: 1, maxLength: 200 }),
  name: Type.Optional(Type.String({ maxLength: 1000 })),
  description: Type.Optional(Type.String({ maxLength: 10_000 })),
  hide: Type.Optional(Type.Literal(true)),
};

/** La tarea de la que sale el cambio (ADR-064): queda enlazada con su PR. */
const FromTask = Type.Optional(Uuid);

export const ProposeBody = Type.Object(
  {
    /** El mapa que está viendo la persona. */
    analysisId: Uuid,
    edits: Type.Array(Type.Object(EditFields, { additionalProperties: false }), {
      minItems: 1,
      maxItems: MAX_EDITS,
    }),
    taskId: FromTask,
  },
  { additionalProperties: false },
);

export const EditingList = Type.Object({
  /** Si esta API puede proponer cambios. */
  enabled: Type.Boolean(),
  /** Proyectos cuyo repositorio nos da permiso para proponerlos. */
  projects: Type.Array(Type.String()),
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      state: Type.Enum(PROPOSAL_STATES),
      url: Type.Union([Type.String(), Type.Null()]),
      edits: Type.Array(Type.Object(EditFields)),
      checks: Type.Array(GithubCheck),
      author: Type.Union([Type.String(), Type.Null()]),
      createdAt: Type.String({ format: "date-time" }),
      checkedAt: Type.String({ format: "date-time" }),
    }),
  ),
});

const PieceFields = {
  template: Type.Enum([...TEMPLATE_IDS]),
  name: Type.String({ minLength: 1, maxLength: MAX_PIECE_NAME }),
  /** Carpeta que la contiene; vacía, la raíz. */
  folder: Type.String({ maxLength: MAX_PIECE_FOLDER }),
};

export const PieceBody = Type.Object(PieceFields, { additionalProperties: false });

export const AddPieceBody = Type.Object(
  { ...PieceFields, taskId: FromTask },
  { additionalProperties: false },
);

export const PiecePreview = Type.Object({
  /** Carpeta de la pieza en el repositorio. */
  path: Type.String(),
  /** Sus archivos, dentro de esa carpeta. */
  files: Type.Array(Type.String()),
});

/** Con qué piezas nace un proyecto (ADR-063). */
export const StartBody = Type.Object(
  {
    web: Type.Boolean(),
    api: Type.Union([Type.Enum([...API_TEMPLATE_IDS]), Type.Null()]),
  },
  { additionalProperties: false },
);

export const StartPreview = Type.Object({ files: Type.Array(Type.String()) });

export const PieceList = Type.Object({
  /** Si esta API puede añadir piezas. */
  enabled: Type.Boolean(),
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      ...PieceFields,
      path: Type.String(),
      state: Type.Enum(PROPOSAL_STATES),
      url: Type.Union([Type.String(), Type.Null()]),
      checks: Type.Array(GithubCheck),
      author: Type.Union([Type.String(), Type.Null()]),
      createdAt: Type.String({ format: "date-time" }),
      checkedAt: Type.String({ format: "date-time" }),
    }),
  ),
});

export const FixBody = Type.Object(
  {
    /** El mapa que está viendo la persona. */
    analysisId: Uuid,
    ruleId: Type.Enum([...FIXABLE_RULE_IDS]),
  },
  { additionalProperties: false },
);

const FixPlaces = Type.Array(
  Type.Object({ path: Type.String(), lines: Type.Array(Type.Integer()) }),
);

export const FixList = Type.Object({
  /** Si esta API puede arreglar avisos. */
  enabled: Type.Boolean(),
  items: Type.Array(
    Type.Object({
      projectId: Type.String(),
      ruleId: Type.Enum([...FIXABLE_RULE_IDS]),
      state: Type.Enum(FIX_STATES),
      /** Por qué no se abrió el PR. */
      error: Type.Union([Type.Enum(FIX_ERRORS), Type.Null()]),
      url: Type.Union([Type.String(), Type.Null()]),
      fixed: FixPlaces,
      /** Lo que hay que arreglar a mano. */
      pending: FixPlaces,
      checks: Type.Array(GithubCheck),
      author: Type.Union([Type.String(), Type.Null()]),
      createdAt: Type.String({ format: "date-time" }),
      checkedAt: Type.String({ format: "date-time" }),
    }),
  ),
});

/** Qué repositorios repasar (ADR-058, P6); vacío, todos. */
export const RefreshBody = Type.Object(
  { githubId: Type.Optional(GithubId), installationId: Type.Optional(GithubId) },
  { additionalProperties: false },
);

export const ClaimJobBody = Type.Object(
  {
    schemaVersion: Type.String({ pattern: "^[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}$" }),
    analyzerVersion: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  },
  { additionalProperties: false },
);

/** Un análisis (`token`, `fullName` y `commit`) o un arreglo (`fix`, ADR-061). */
export const ClaimedJob = Type.Object({
  token: Type.Optional(Type.String()),
  fullName: Type.Optional(Type.String()),
  commit: Type.Optional(Type.String()),
  fix: Type.Optional(
    Type.Object({
      ruleId: Type.String(),
      files: Type.Array(
        Type.Object({
          path: Type.String(),
          text: Type.String(),
          lines: Type.Array(Type.Integer()),
        }),
      ),
    }),
  ),
});

const Position = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const MAX_LINES = 1000;

export const FixResultBody = Type.Object(
  {
    files: Type.Array(
      Type.Object({
        path: Type.String({ maxLength: 4096 }),
        patches: Type.Array(
          Type.Object({ start: Position, end: Position, text: Type.String({ maxLength: 10 }) }),
          { maxItems: MAX_LINES },
        ),
        fixed: Type.Array(Position, { maxItems: MAX_LINES }),
      }),
      { maxItems: MAX_FIX_FILES },
    ),
  },
  { additionalProperties: false },
);

export const IssuedJobKey = Type.Object({ secret: Type.String() });

/** Lo que puede contar un proceso; los demás motivos los pone la API. */
export const FailJobBody = Type.Object(
  { code: Type.Enum(["github", "too_large", "timeout", "internal"]) },
  { additionalProperties: false },
);

// Tareas (ADR-064). Texto sin caracteres de control, mitades sueltas de un par UTF-16 (Postgres no las
// admite en JSON) ni controles de dirección, que harían ver otra cosa. En el detalle valen los saltos.
const UNSAFE = "\\p{Cc}\\p{Cs}\\u202A-\\u202E\\u2066-\\u2069";
const LINE_PATTERN = `^[^\\s${UNSAFE}](?:[^${UNSAFE}]*[^\\s${UNSAFE}])?$`;
const TEXT_PATTERN = `^(?:[^${UNSAFE}]|[\\n\\t])*$`;

export const TaskParams = Type.Object({ workspaceId: Uuid, projectId: Uuid, taskId: Uuid });

const TaskFields = {
  title: Type.String({ minLength: 1, maxLength: TASK_TITLE_MAX, pattern: LINE_PATTERN }),
  detail: Type.String({ maxLength: TASK_DETAIL_MAX, pattern: TEXT_PATTERN }),
  priority: Type.Enum(TASK_PRIORITIES),
  pieces: Type.Array(
    Type.Object(
      {
        id: Type.String({ minLength: 1, maxLength: ID_MAX_LENGTH, pattern: ID_PATTERN }),
        name: Type.String({ minLength: 1, maxLength: 200, pattern: LINE_PATTERN }),
      },
      { additionalProperties: false },
    ),
    { maxItems: MAX_TASK_PIECES },
  ),
  assigneeId: Type.Union([Uuid, Type.Null()]),
};

export const CreateTaskBody = Type.Object(
  {
    ...TaskFields,
    kind: Type.Enum(TASK_KINDS),
    /** El aviso del informe del que sale; solo con `kind: problem`. */
    ruleId: Type.Union([
      Type.String({ minLength: 1, maxLength: 200, pattern: LINE_PATTERN }),
      Type.Null(),
    ]),
  },
  { additionalProperties: false },
);

/** Solo cambia lo que se manda. */
export const UpdateTaskBody = Type.Object(
  {
    ...Type.Partial(Type.Object(TaskFields)).properties,
    state: Type.Optional(Type.Enum(TASK_STATES)),
  },
  { additionalProperties: false, minProperties: 1 },
);

const Nullable = Type.Union([Type.String(), Type.Null()]);

export const Task = Type.Object({
  id: Type.String(),
  kind: Type.Enum(TASK_KINDS),
  title: Type.String(),
  detail: Type.String(),
  priority: Type.Enum(TASK_PRIORITIES),
  state: Type.Enum(TASK_STATES),
  pieces: Type.Array(Type.Object({ id: Type.String(), name: Type.String() })),
  ruleId: Nullable,
  /** El cambio de GitHub que la resuelve. */
  pull: Type.Union([
    Type.Object({
      number: Type.Integer(),
      state: Type.Enum(TASK_PULL_STATES),
      url: Type.String(),
      checkedAt: Type.String({ format: "date-time" }),
    }),
    Type.Null(),
  ]),
  assignee: Type.Union([Type.Object({ userId: Type.String(), name: Type.String() }), Type.Null()]),
  author: Nullable,
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
});

export const LinkPullBody = Type.Object(
  { number: Type.Integer({ minimum: 1, maximum: 2_147_483_647 }) },
  { additionalProperties: false },
);

export const TaskList = Type.Object({ items: Type.Array(Task) });

// Entregas (ADR-065). Cada campo está escrito aquí: lo que no esté no sale de la API.
export const DeliveryParams = Type.Object({ workspaceId: Uuid, projectId: Uuid, deliveryId: Uuid });

const DeliveryText = Type.String({ maxLength: DELIVERY_TEXT_MAX, pattern: TEXT_PATTERN });

const DeliveryTexts = Type.Object(
  {
    intro: DeliveryText,
    sites: Type.Array(Type.String({ maxLength: 300, pattern: `^https?://[^\\s${UNSAFE}]+$` }), {
      maxItems: MAX_DELIVERY_SITES,
      uniqueItems: true,
    }),
    support: DeliveryText,
    warranty: DeliveryText,
    urgentReason: DeliveryText,
  },
  { additionalProperties: false },
);

export const CreateDeliveryBody = Type.Object(
  {
    analysisId: Uuid,
    projectName: Name,
    texts: DeliveryTexts,
    taskIds: Type.Array(Uuid, { maxItems: MAX_DELIVERY_TASKS, uniqueItems: true }),
    sinceId: Type.Optional(Uuid),
  },
  { additionalProperties: false },
);

const DeliveryFields = {
  id: Type.String(),
  version: Type.Integer({ minimum: 1 }),
  createdAt: Type.String({ format: "date-time" }),
  author: Type.Union([Type.String(), Type.Null()]),
};

export const Delivery = Type.Object(DeliveryFields);

export const DeliveryList = Type.Object({ items: Type.Array(Delivery) });

const DeliveryParts = Type.Array(
  Type.Object({
    id: Type.String(),
    name: Type.String(),
    kind: Type.Enum([...NODE_KINDS]),
    tech: Type.Array(Type.String()),
    description: Type.Optional(Type.String()),
  }),
);

const DeliveryProblem = {
  ruleId: Type.Union([Type.String(), Type.Null()]),
  level: Type.Enum([...PROBLEM_LEVELS]),
  message: Type.String(),
  title: Type.Optional(Type.String()),
};

const DeliveryFacts = Type.Object({
  repository: Type.Union([Type.String(), Type.Null()]),
  commitSha: Type.Union([Type.String(), Type.Null()]),
  analyzedAt: Type.String(),
  report: Type.Object({
    light: Type.Enum([...LIGHTS]),
    problemCount: Count,
    urgentCount: Count,
    improvementCount: Type.Optional(Count),
    problems: Type.Array(
      Type.Object({ ...DeliveryProblem, why: Type.Optional(Type.String()), placeCount: Count }),
    ),
  }),
  parts: DeliveryParts,
  partCount: Count,
  services: DeliveryParts,
  databases: DeliveryParts,
  storedIn: Type.Optional(Type.Array(Type.String())),
  tableCount: Count,
  deployment: Type.Array(Type.String()),
  coverage: Type.Union([
    Type.Object({
      complete: Type.Boolean(),
      languages: Type.Array(Type.String()),
      fileCount: Count,
    }),
    Type.Null(),
  ]),
  review: Type.Optional(
    Type.Object({
      summary: Type.String(),
      looksFor: Type.Array(Type.String()),
      looksForNote: Type.String(),
      notReviewed: Type.Array(Type.String()),
      notReviewedNote: Type.String(),
      unanalyzed: Type.Array(Type.String()),
    }),
  ),
  lastReview: Type.Optional(
    Type.Object({
      version: Type.Integer({ minimum: 1 }),
      createdAt: Type.String({ format: "date-time" }),
      discardedCount: Type.Optional(Count),
      openCount: Type.Optional(Count),
      findings: Type.Optional(
        Type.Array(
          Type.Object({ title: Type.String(), risk: Type.Enum([...RISKS]), why: Type.String() }),
        ),
      ),
      checked: Type.Array(Type.Object({ topic: Type.String(), how: Type.String() })),
    }),
  ),
  checks: Type.Array(Type.Object({ name: Type.String(), state: Type.Enum(CHECK_STATES) })),
});

const PartChanges = Type.Object({
  added: Type.Array(Type.String()),
  removed: Type.Array(Type.String()),
  renamed: Type.Array(Type.Object({ from: Type.String(), to: Type.String() })),
});

const DeliveryChanges = Type.Object({
  version: Type.Integer({ minimum: 1 }),
  createdAt: Type.String({ format: "date-time" }),
  parts: PartChanges,
  services: PartChanges,
  databases: PartChanges,
  problems: Type.Object({
    added: Type.Array(Type.Object(DeliveryProblem)),
    gone: Type.Array(Type.Object(DeliveryProblem)),
    discarded: Type.Optional(Type.Array(Type.Object(DeliveryProblem))),
    moved: Type.Array(Type.Object({ ...DeliveryProblem, from: Count, to: Count })),
  }),
  doneBefore: Type.Array(Type.String()),
  sameAnalyzer: Type.Union([Type.Boolean(), Type.Null()]),
  complete: Type.Boolean(),
});

export const DeliveryPreview = Type.Object({
  analysisId: Type.String(),
  facts: DeliveryFacts,
  comparisons: Type.Array(Type.Object({ id: Type.String(), changes: DeliveryChanges })),
});

export const DeliveryWithContent = Type.Object({
  ...DeliveryFields,
  content: Type.Object({
    projectName: Type.String(),
    facts: DeliveryFacts,
    texts: DeliveryTexts,
    tasks: Type.Array(Type.Object({ title: Type.String(), state: Type.Enum(TASK_STATES) })),
    changes: Type.Optional(DeliveryChanges),
  }),
});

// Informe de revisión (ADR-068). Cada campo está escrito aquí: lo que no esté no sale de la API.
export const ReviewParams = Type.Object({ workspaceId: Uuid, projectId: Uuid, reviewId: Uuid });

const ReviewLine = Type.String({ maxLength: REVIEW_LINE_MAX, pattern: TEXT_PATTERN });
const ReviewText = Type.String({ maxLength: REVIEW_TEXT_MAX, pattern: TEXT_PATTERN });
const Effort = Type.Union([Type.Enum([...EFFORTS]), Type.Null()]);

const ReviewCheck = Type.Object(
  { topic: ReviewLine, how: ReviewText },
  { additionalProperties: false },
);

// Puede estar a medias: los textos vacíos valen hasta cerrarlo.
const ReviewDraftContent = Type.Object(
  {
    projectName: ReviewLine,
    conclusion: ReviewText,
    findings: Type.Array(
      Type.Object(
        {
          // El del aviso (SHA-256) o un UUID.
          id: Type.String({
            pattern: "^(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$",
          }),
          manual: Type.Boolean(),
          title: ReviewLine,
          risk: Type.Enum([...RISKS]),
          why: ReviewText,
          evidence: ReviewText,
          todo: ReviewText,
          effort: Effort,
          priority: Type.Enum([...REVIEW_PRIORITIES]),
          discarded: Type.Boolean(),
          discardReason: ReviewText,
        },
        { additionalProperties: false },
      ),
      { maxItems: MAX_REVIEW_FINDINGS },
    ),
    checked: Type.Array(ReviewCheck, { maxItems: MAX_REVIEW_CHECKS }),
  },
  { additionalProperties: false },
);

export const SaveReviewDraftBody = Type.Object(
  { revision: Count, content: ReviewDraftContent },
  { additionalProperties: false },
);

export const CloseReviewBody = Type.Object(
  { analysisId: Uuid, revision: Type.Integer({ minimum: 1 }) },
  { additionalProperties: false },
);

const ReviewDraftFields = {
  revision: Type.Integer({ minimum: 1 }),
  updatedAt: Type.String({ format: "date-time" }),
};

export const ReviewDraftSaved = Type.Object(ReviewDraftFields);

const ReviewPlaces = {
  places: Type.Array(
    Type.Object({
      repo: Type.Optional(Type.String()),
      path: Type.String(),
      line: Type.Optional(Count),
    }),
  ),
  placeCount: Count,
};

/** Lo que el informe toma del mapa sin cambiarlo. */
const ReviewMapFields = {
  repository: Type.Union([Type.String(), Type.Null()]),
  commitSha: Type.Union([Type.String(), Type.Null()]),
  analyzedAt: Type.String(),
  omittedCount: Count,
  languages: Type.Array(Type.String()),
  looksFor: Type.Array(Type.String()),
  looksForNote: Type.String(),
  notReviewed: Type.Array(Type.String()),
  notReviewedNote: Type.String(),
  unanalyzed: Type.Array(Type.String()),
};

export const ReviewDraftView = Type.Object({
  analysisId: Type.String(),
  map: Type.Object({
    ...ReviewMapFields,
    analyzerVersion: Type.String(),
    alerts: Type.Array(
      Type.Object({
        id: Type.String(),
        level: Type.Enum([...PROBLEM_LEVELS]),
        title: Type.String(),
        why: Type.String(),
        todo: Type.String(),
        ...ReviewPlaces,
      }),
    ),
    pending: Type.Enum([...PENDING]),
    scriptCount: Count,
  }),
  draft: Type.Union([
    Type.Object({ ...ReviewDraftFields, content: ReviewDraftContent }),
    Type.Null(),
  ]),
});

const ReviewFields = DeliveryFields;

export const Review = Type.Object(ReviewFields);

export const ReviewList = Type.Object({ items: Type.Array(Review) });

export const ReviewWithContent = Type.Object({
  ...ReviewFields,
  content: Type.Object({
    ...ReviewMapFields,
    projectName: Type.String(),
    light: Type.Enum([...LIGHTS]),
    summary: Type.String(),
    conclusion: Type.String(),
    findings: Type.Array(
      Type.Object({
        id: Type.String(),
        manual: Type.Boolean(),
        title: Type.String(),
        risk: Type.Enum([...RISKS]),
        why: Type.String(),
        evidence: Type.String(),
        ...ReviewPlaces,
        todo: Type.String(),
        effort: Effort,
        priority: Type.Enum([...REVIEW_PRIORITIES]),
      }),
    ),
    discarded: Type.Array(Type.Object({ title: Type.String(), reason: Type.String() })),
    checked: Type.Array(ReviewCheck),
  }),
});

// Traspaso (ADR-065)

export const HandoverAccountParams = Type.Object({
  workspaceId: Uuid,
  projectId: Uuid,
  accountId: Uuid,
});

const HandoverMark = {
  state: Type.Enum(HANDOVER_STATES),
  note: Type.String({ maxLength: HANDOVER_NOTE_MAX, pattern: TEXT_PATTERN }),
};

export const HandoverStepParams = Type.Object({
  workspaceId: Uuid,
  projectId: Uuid,
  step: Type.Enum(HANDOVER_STEPS),
});

export const HandoverStepBody = Type.Object(HandoverMark, { additionalProperties: false });

export const HandoverAccountBody = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: HANDOVER_ACCOUNT_MAX, pattern: LINE_PATTERN }),
    ...HandoverMark,
  },
  { additionalProperties: false },
);

const HandoverItem = {
  state: Type.Enum(HANDOVER_STATES),
  note: Type.String(),
  closedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  closedBy: Type.Union([Type.String(), Type.Null()]),
};

export const Handover = Type.Object({
  steps: Type.Array(Type.Object({ step: Type.Enum(HANDOVER_STEPS), ...HandoverItem })),
  accounts: Type.Array(
    Type.Object({
      id: Type.Union([Type.String(), Type.Null()]),
      name: Type.String(),
      fromMap: Type.Boolean(),
      ...HandoverItem,
    }),
  ),
});
