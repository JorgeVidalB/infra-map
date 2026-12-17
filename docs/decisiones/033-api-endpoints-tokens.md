# ADR-033: Endpoints de la API y tokens por workspace

- **Estado:** Aceptada (6.2 implementada el 2026-12-17; la 6.3 en su PR)
- **Fecha:** 2026-12-17

## Contexto

La API base y el modelo de datos están en `main` ([ADR-032](032-api-base-modelo-datos.md)). La 6.2
expone proyectos y análisis, y la 6.3 (`infra-map push`) los sube desde la CLI. Las dos necesitan
saber quién llama, pero la autenticación de personas (login, proveedor, sesiones) es una decisión
diferida a la 7.1. Hace falta una identidad que sirva ya, que no condicione la 7.1 y que la CLI y
la CI puedan usar siempre.

## Opciones consideradas

| Tema              | Opción                                            | A favor                                                           | En contra                                           |
| ----------------- | ------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| B1 identidad      | **Tokens de API por workspace**                   | Los necesitarán la CLI y la CI con o sin login; no deciden la 7.1 | Hay que gestionarlos (alta, caducidad, revocación)  |
| B1 identidad      | Un token de administrador por variable de entorno | Mínimo                                                            | Un solo usuario; no sirve para un SaaS              |
| B1 identidad      | Adelantar la autenticación                        | Resuelto para siempre                                             | Mezcla la fase 6 con una decisión diferida          |
| B2 alta           | **Comando `admin` en el servidor**                | Nada que atacar por HTTP                                          | Requiere acceso a `DATABASE_URL`                    |
| B2 alta           | Endpoint de registro                              | Autoservicio                                                      | Sin login, cualquiera crearía workspaces            |
| B3 rutas          | **Workspace en la URL (`/v1/workspaces/:id/…`)**  | Sirve cuando un usuario tenga varios workspaces                   | URLs más largas; hoy es redundante con el token     |
| B3 rutas          | Workspace implícito por el token                  | URLs cortas                                                       | Cambio de rutas cuando llegue el login              |
| B4 subida         | **Texto validado con el validador del contrato**  | Mismo criterio que la web; SHA-256 de los bytes recibidos         | Fastify no valida el cuerpo con su esquema          |
| B4 subida         | Esquema JSON en la ruta (Ajv)                     | Validación nativa de Fastify                                      | Duplica el validador y pierde las reglas semánticas |
| B6 almacenamiento | **Cuotas fijas sin borrar historial**             | Coste acotado; la fase 8 conserva los diffs                       | Al llegar a la cuota hay que borrar a mano          |
| B6 almacenamiento | Retención automática (los N últimos)              | Sin intervención                                                  | Borra historial sin avisar                          |
| B9 OpenAPI        | **Archivo generado y versionado, con test**       | Sin superficie extra en el servidor                               | Hay que regenerarlo al cambiar rutas                |
| B9 OpenAPI        | `/docs` con Swagger UI                            | Navegable                                                         | Más superficie y una CSP propia                     |

## Decisión

Diseño B1–B13 aprobado el 2026-12-17.

- **B1 Tokens de API por workspace** (tabla `api_token`, migración `0001_tokens`):
  - `im_` + 32 bytes aleatorios en base64url; se muestran una vez y en la base solo queda su
    SHA-256 (con 256 bits de entropía no hace falta un hash lento);
  - caducidad obligatoria (90 días por defecto, 365 como máximo), revocación con `revoked_at`;
  - permisos `read` y `write`;
  - solo se acepta `Authorization: Bearer im_…` exacto.
  - Cuando llegue el login (7.1), las sesiones serán otra forma de identificarse; los tokens se
    quedan para la CLI y la CI.
- **B2 Comando `admin`** (`pnpm --filter @infra-map/api admin …`, con `DATABASE_URL`):
  `bootstrap --workspace <nombre>` crea usuario, workspace y un primer token; `token` crea otro;
  `revoke` lo revoca. Por HTTP no se crean workspaces ni tokens hasta que haya login.
- **B3 Rutas** bajo `/v1/workspaces/:workspaceId`:

  | Método | Ruta                                              | Permiso | Respuesta                                            |
  | ------ | ------------------------------------------------- | ------- | ---------------------------------------------------- |
  | POST   | `/projects`                                       | write   | 201 proyecto                                         |
  | GET    | `/projects`                                       | read    | `{ items }`                                          |
  | GET    | `/projects/:projectId`                            | read    | proyecto                                             |
  | POST   | `/projects/:projectId/analyses`                   | write   | 201 (o 200 si es repetido) `{ analysis, duplicate }` |
  | GET    | `/projects/:projectId/analyses`                   | read    | `{ items }` sin el grafo, del más reciente           |
  | GET    | `/projects/:projectId/graph`                      | read    | `graph.json` del último análisis                     |
  | GET    | `/projects/:projectId/analyses/:analysisId/graph` | read    | `graph.json` de ese análisis                         |

  Un workspace ajeno, un id mal formado o un recurso de otro workspace responden **404** (no 403),
  para no revelar qué existe. Sin token o con uno inválido, revocado o caducado: 401 con
  `WWW-Authenticate: Bearer`. Sin el permiso: 403.

- **B4 Subida:**
  - el cuerpo se lee como texto (`application/json`; otro tipo da 415) y se valida con
    `parseGraphJson` del contrato; si no es válido, 422 `{ error: "invalid_graph", issues }` con
    hasta 100 problemas (ruta y mensaje, que no citan valores);
  - 5 MiB como máximo (`GRAPH_MAX_BYTES`, de 1 KiB a 50 MiB); por encima, 413;
  - si el SHA-256 coincide con el del último análisis del proyecto, devuelve ese análisis con 200
    y `duplicate: true`;
  - en la misma transacción crea las filas de `repository` que falten a partir de
    `analysis.sources`;
  - la transacción bloquea el proyecto (`FOR UPDATE`): la cuota y la deduplicación son exactas
    aunque lleguen dos subidas a la vez.
- **B5 Lectura:** el JSONB sale como texto de Postgres (`graph::text`) sin volver a parsearse, con
  `ETag` = id del análisis (304 con `If-None-Match`) y `Cache-Control: private, no-cache`.
- **B6 Cuotas:** 50 proyectos por workspace y 200 análisis por proyecto; al superarlas, 409
  `quota_exceeded`. El alta de proyectos bloquea el workspace por la misma razón que B4.
- **B7 Límite de peticiones** (`@fastify/rate-limit`, en memoria): 60 escrituras y 600 lecturas
  por minuto; 429 `too_many_requests`. Corre antes de la autenticación, y la autenticación antes de
  leer el cuerpo (hook `preParsing`): sin token válido no se leen los 5 MiB.
- **B8 Capas:** rutas (`src/routes/`) → dominio sin Fastify (`src/domain/`: errores, cuotas,
  entrada del grafo, tokens) → repositorios (`src/db/`), que exigen `workspaceId` en cada función.
- **B9 OpenAPI:** `@fastify/swagger` (solo de desarrollo) genera `docs/api/openapi.json` con
  `pnpm --filter @infra-map/api openapi`; un test falla si no coincide con las rutas. El servidor
  no lo expone.
- **B10 Postgres real en la CI:** job `api-postgres` con `postgres:17-alpine` fijado por digest;
  ejecuta los tests de la API con `TEST_DATABASE_URL` (en serie y con la base vacía por archivo).
  En local, PGlite.
- **B11 `infra-map push` (6.3):** el token solo se lee de `INFRA_MAP_TOKEN`; `--api` exige https
  salvo `localhost`; sin redirecciones, con timeout y sin citar el token en los errores.
- **B12 Contrato:** `graph.json` no cambia. Los esquemas de las respuestas viven en `apps/api`
  (`src/routes/schemas.ts`) hasta la 6.4.
- **B13 Dependencias:** `@fastify/rate-limit` 11.3.0 y `@fastify/swagger` 9.10.0 (desarrollo).

### Cambios al implementar (2026-12-17)

- **B7:** el límite es **por IP**, no por token. Contar por token antes de verificarlo dejaría a un
  atacante saltárselo con tokens inventados, y verificarlo antes cuesta una consulta. Detrás de un
  proxy (6.5) hará falta `trustProxy` para ver la IP real. `buildApp` acepta otros límites (los
  tests los suben).
- **B3:** la lista de análisis no usa cursor: acepta `?limit=` (1–200, 50 por defecto). Con la
  cuota de 200 no hace falta paginar.
- **B2:** además de `bootstrap`, `admin token` y `admin revoke`.
- **Modelo:** el nombre de un repositorio admite hasta 200 caracteres, como `analysis.sources`
  (migración `0001_tokens`).
- **Lint:** `oxc/no-async-endpoint-handlers` (pensada para Express) se desactiva en `apps/api`:
  Fastify gestiona los handlers `async`.
- Los mensajes de `issues` (422) pueden nombrar una propiedad desconocida del grafo subido: son
  datos de quien sube, que es quien los recibe.

### Implementación de B11 (2026-12-17)

`infra-map push <archivo|->` (diseño C1–C10, aprobado el 2026-12-17):

- Es un comando aparte: `analyze` sigue sin conectarse a nada (ADR-009).
- El proyecto se elige por id (`--project`); buscarlo por nombre puede llegar más adelante.
- `--api`, `--workspace` y `--project` también se leen de `INFRA_MAP_API`,
  `INFRA_MAP_WORKSPACE` e `INFRA_MAP_PROJECT`; el token, solo de `INFRA_MAP_TOKEN`.
- `--api` no admite credenciales, query ni fragmento; http solo en `localhost`, `127.0.0.1` y
  `::1`.
- `fetch` nativo: las redirecciones no se siguen (`redirect: "manual"` y un 3xx es un error), un
  único plazo (30 s por defecto, `--timeout` hasta 600) y la respuesta se lee hasta 64 KiB.
- El grafo se valida en local antes de subirlo, para no gastar cuota.
- De la respuesta solo se muestran el id del análisis (UUID), el código de error (`[a-z_]`) y el
  número de `issues`.
- Salida: 0 subido o sin cambios, 1 rechazado (4xx), 2 entrada o configuración, 3 reintentable
  (red, plazo, 5xx y también **429**, que se aparta de "4xx = 1" porque basta con reintentar).

## Consecuencias

- La CLI y la CI pueden guardar y leer grafos con un token; un workspace no ve los datos de otro
  (comprobado en tests contra PGlite y Postgres).
- El login de la 7.1 se añade como otra forma de identificarse sin cambiar las rutas.
- Los límites en memoria valen para una instancia; con varias, pasarán a un almacén compartido
  (fase 7).
- Crear workspaces requiere acceso al servidor hasta que haya login.
