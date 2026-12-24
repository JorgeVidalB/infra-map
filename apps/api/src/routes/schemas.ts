import { Type } from "typebox";

// Esquemas de las rutas /v1 (ADR-033). Generan la validación de Fastify y el OpenAPI (B9).

const UUID_PATTERN = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
const UUID = new RegExp(UUID_PATTERN);
export const isUuid = (value: string): boolean => UUID.test(value);
const Uuid = Type.String({ pattern: UUID_PATTERN });
// Sin caracteres de control ni espacios al principio o al final. Ajv compila los patrones con la
// bandera `u`, así que `\p{Cc}` funciona.
const NAME_PATTERN = "^[^\\s\\p{Cc}](?:[^\\p{Cc}]*[^\\s\\p{Cc}])?$";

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
      role: Type.Union([Type.Literal("owner"), Type.Literal("editor"), Type.Literal("viewer")]),
    }),
  ),
});

export const LogoutResult = Type.Object({ redirectTo: Type.String() });
