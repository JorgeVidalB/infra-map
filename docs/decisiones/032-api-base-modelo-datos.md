# ADR-032: API base y modelo de datos

- **Estado:** Aceptada (implementada el 2026-12-16)
- **Fecha:** 2026-12-16

## Contexto

La fase 6 guarda proyectos y análisis en una API. Ya está decidido:

- Fastify y TypeScript, con la lógica de dominio fuera de Fastify ([ADR-004](004-backend-api.md)).
- PostgreSQL con Drizzle; cada análisis guarda su `graph.json` en JSONB y todas las tablas llevan `workspace_id` ([ADR-005](005-base-de-datos.md)).
- API en una imagen Docker en un PaaS de contenedores y Postgres en Neon ([ADR-006](006-nube-hosting.md)).

Este ADR concreta las tareas 6.0 (`apps/api` con `GET /health`) y 6.1 (modelo de datos con
`owner_id`). La autenticación, la cola, la GitHub App y el LLM siguen diferidos a la 7.1: nada de
aquí los decide ni los condiciona.

## Opciones consideradas

| Tema            | Opción                                                               | A favor                                            | En contra                                                     |
| --------------- | -------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| A1 alcance      | Toda la fase 6 en un ADR                                             | Una sola decisión                                  | Obliga a decidir los endpoints sin saber quién llama          |
| A1 alcance      | **Solo la 6.0 y la 6.1**                                             | Lo que se implementa ahora; la 6.2–6.5 con su ADR  | Otro ADR más adelante                                         |
| A3 health       | Un endpoint que también consulta la base                             | Un solo endpoint                                   | Revela más y falla con el arranque en frío de Neon            |
| A3 health       | **`/health` solo de proceso; `/ready` en 6.5**                       | Sin datos internos; liveness y readiness separados | Dos endpoints                                                 |
| A6 driver       | **`pg` (node-postgres)**                                             | El más maduro; Neon por TCP; portable a AWS        | Algo más lento que postgres.js                                |
| A6 driver       | `postgres` (postgres.js)                                             | Rápido                                             | Menos extendido                                               |
| A6 driver       | `@neondatabase/serverless`                                           | Pensado para Neon                                  | Ata la API a Neon, en contra del ADR-006                      |
| A8 tablas       | `node`, `edge` y `finding` ya                                        | Consultas cruzadas listas                          | Datos duplicados y sincronía sin ninguna consulta que los use |
| A8 tablas       | **Solo el grafo en JSONB**                                           | El grafo se lee entero; menos que mantener         | Las consultas cruzadas esperan a derivar las tablas           |
| A9 aislamiento  | RLS desde ya                                                         | Defensa en profundidad                             | Sin autenticación no hay con qué filtrar                      |
| A9 aislamiento  | **FKs compuestas e índices por workspace; RLS con la autenticación** | El esquema impide mezclar workspaces               | Una consulta sin `workspace_id` no la para la base            |
| A10 ids         | **UUID v4 con `gen_random_uuid()`**                                  | De serie en Postgres 13+; sin dependencias         | Peor localidad en los índices que v7                          |
| A10 ids         | UUID v7                                                              | Ordenados por tiempo                               | `uuidv7()` exige Postgres 18 (Neon y PGlite por confirmar)    |
| A12 tests de BD | **PGlite (Postgres en WASM)**                                        | Sin Docker; rápido; migraciones reales             | Una conexión; algún detalle distinto de Postgres              |
| A12 tests de BD | Testcontainers                                                       | Postgres real                                      | Docker en local; más lento                                    |

## Decisión

Diseño A1–A14 aprobado el 2026-12-16.

- **A1 Alcance:** solo la 6.0 y la 6.1.
- **A2 Estructura de `apps/api`:**
  - `buildApp(config)` monta la aplicación; `server.ts` solo arranca y cierra con `SIGTERM`.
  - Los tests usan `app.inject()`, sin puerto.
  - `src/routes/`, `src/db/` (esquema, cliente) y, desde la 6.2, `src/domain/` sin Fastify.
  - Build con tsdown (`dist/server.mjs` y `dist/migrate.mjs`), sin empaquetar dependencias.
- **A3 `GET /health`:** responde `{"status":"ok"}` y nada más; no consulta la base. `GET /ready`
  con la base llega en la 6.5.
- **A4 Configuración:** `HOST` (por defecto `127.0.0.1`), `PORT` (3000) y `LOG_LEVEL` (`info`) se
  validan al arrancar con formato estricto. Los errores nombran la variable, nunca su valor.
  `DATABASE_URL` no tiene valor por defecto y, por ahora, solo la lee `db:migrate`; el servidor la
  leerá en la 6.2.
- **A5 Seguridad base:**
  - cuerpo de 1 MiB como máximo (el límite de los grafos irá en su ruta, 6.2);
  - timeouts de conexión (10 s) y de petición (30 s);
  - pino oculta `authorization`, `cookie` y `set-cookie`;
  - un manejador de errores propio responde solo `{"error":"<código>"}` derivado del estado HTTP
    (`bad_request`, `not_found`, `payload_too_large`, `internal_server_error`…), sin mensaje, traza
    ni entrada;
  - `trustProxy` y CORS desactivados hasta la 6.4–6.5; sin Swagger UI (el OpenAPI llega en la 6.2);
  - los arranques fallidos muestran el mensaje de configuración o solo el código del error
    (`EADDRINUSE`), porque los errores de `pg` pueden citar la cadena de conexión.
- **A6 Driver:** `pg`, con un pool de 10 conexiones y `statement_timeout` de 15 s.
- **A7 Tablas** (migración `0000_inicial`):
  - `app_user (id, created_at)`: solo un identificador. La autenticación de la 7.1 añadirá columnas
    o una tabla de identidades que apunte aquí, sea cual sea el proveedor.
  - `workspace (id, owner_id → app_user, name, created_at)`; borrar un usuario con workspaces falla
    (`restrict`).
  - `project (id, workspace_id, name, created_at)`, con nombre único por workspace.
  - `repository (id, workspace_id, project_id, name, created_at)`, con nombre único por proyecto.
  - `analysis_run (id, workspace_id, project_id, schema_version, graph, size_bytes, sha256,
    created_at)`, que no se modifica. Restricciones `CHECK`: versión `x.y.z`, SHA-256 en
    hexadecimal, tamaño de 1 byte a 50 MiB (el máximo del validador del contrato) y `graph` como
    objeto JSON.
  - Nombres de 1 a 100 caracteres; el formato fino lo valida la API.
  - Borrar un workspace borra en cascada sus proyectos, repositorios y análisis.
- **A8:** `node`, `edge` y `finding` no se crean; se derivarán del JSONB cuando una consulta lo pida.
- **A9 Aislamiento:**
  - `workspace_id` en todas las tablas de un workspace;
  - `repository` y `analysis_run` apuntan a su proyecto con la clave compuesta
    `(workspace_id, project_id) → project (workspace_id, id)`: no pueden colgar de un proyecto de
    otro workspace;
  - índices que empiezan por `workspace_id` (`analysis_run` por proyecto y fecha descendente);
  - desde la 6.2, cada función de repositorio exige `workspaceId`;
  - RLS con el ADR de autenticación. _Nota (2026-12-24): hecho en el
    [ADR-053](053-login-sesiones-roles.md), que también cambia `owner_id` por un rol._
- **A10 Ids:** UUID v4 con `gen_random_uuid()`.
- **A11 Migraciones:** SQL generado con `drizzle-kit generate` y versionado en `apps/api/drizzle/`.
  Se aplican con `pnpm --filter @infra-map/api db:migrate`, nunca al arrancar. En la 6.5, un rol para
  migrar y otro para la aplicación sin permisos de DDL (ni de `UPDATE` en `analysis_run`).
- **A12 Tests de BD:** PGlite aplica las migraciones reales y prueba las restricciones. En la 6.2
  entra un job de la CI con Postgres como servicio para las consultas.
- **A13 CI:** sin cambios; turbo incluye `apps/api` en tipos, tests y build. Sin deploy hasta la 6.5.
- **A14 Dependencias:** `fastify` 5.12.10, `@fastify/type-provider-typebox` 6.3.1 (compatible con
  `typebox` 1.x), `drizzle-orm` 0.45.4 y `pg` 8.23.1; de desarrollo, `@types/pg`, `drizzle-kit`
  0.31.11, `@electric-sql/pglite` 0.6.3 y `tsdown`.

### Cambios al implementar (2026-12-16)

- `esbuild`, que llega con drizzle-kit, pide un script de instalación: se bloquea en `allowBuilds`
  (el binario ya viene como dependencia opcional por plataforma).
- drizzle-kit trae `esbuild` 0.18 por `@esbuild-kit`, con un aviso moderado en su servidor de
  desarrollo (GHSA-67mh-4wv8-2f99), que drizzle-kit no usa. Se corrige con un override limitado al
  rango vulnerable (`esbuild@<=0.24.2` → `^0.25.0`); `drizzle-kit generate` funciona igual.

## Consecuencias

- La API arranca y responde sin base de datos; la base solo hace falta para migrar (y, desde la 6.2,
  para servir datos).
- El esquema impide mezclar workspaces aunque una consulta futura se equivoque al unir tablas, pero
  no impide leer otro workspace si se olvida el filtro: eso lo cubren las funciones de repositorio y,
  más adelante, RLS.
- Cambiar el esquema es: editar `src/db/schema.ts`, `db:generate`, revisar el SQL y versionarlo.
- La lente de datos del analizador detecta las tablas de `apps/api` en el ejemplo de este repo,
  pero no las claves compuestas de `foreignKey()` de Drizzle (pendiente del analizador).
- Pendiente para la 6.2: el ADR de endpoints (identidad de quien llama sin decidir la
  autenticación definitiva, límite de los grafos, OpenAPI, Postgres en la CI).
