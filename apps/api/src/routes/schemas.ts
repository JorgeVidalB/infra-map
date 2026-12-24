import { Type } from "typebox";

import { TOKEN_MAX_DAYS } from "../domain/limits.ts";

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

export const Analysis = Type.Object({
  id: Type.String(),
  projectId: Type.String(),
  schemaVersion: Type.String(),
  sizeBytes: Type.Integer(),
  sha256: Type.String(),
  createdAt: Type.String({ format: "date-time" }),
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
  }),
  workspaces: Type.Array(
    Type.Object({
      id: Type.String(),
      name: Type.String(),
      role: RoleSchema,
    }),
  ),
});

export const LogoutResult = Type.Object({ redirectTo: Type.String() });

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

// El correo con el que la persona entrará. Solo ASCII visible: es lo que devuelve el proveedor.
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
