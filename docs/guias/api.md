# Guía de la API

API de Infra Map (`apps/api`): guarda proyectos y sus análisis (`graph.json`). Diseño en el
[ADR-032](../decisiones/032-api-base-modelo-datos.md) y el [ADR-033](../decisiones/033-api-endpoints-tokens.md);
referencia completa en [`docs/api/openapi.json`](../api/openapi.json).

## Arrancar en local

Necesitas un Postgres (por ejemplo, en Docker) y su cadena de conexión en `DATABASE_URL`:

```sh
export DATABASE_URL=postgresql://…            # en .env o en la sesión, nunca en el repo
pnpm --filter @infra-map/api db:migrate       # aplica las migraciones
pnpm --filter @infra-map/api admin bootstrap --workspace "Mi equipo"
pnpm --filter @infra-map/api dev              # http://127.0.0.1:3000
```

`bootstrap` muestra el id del workspace y un token `im_…` **una sola vez**. Guárdalo en un gestor
de secretos.

| Variable          | Por defecto         | Qué es                                                   |
| ----------------- | ------------------- | -------------------------------------------------------- |
| `DATABASE_URL`    | —                   | Obligatoria. `postgres://` o `postgresql://`             |
| `HOST`, `PORT`    | `127.0.0.1`, `3000` | Dónde escucha                                            |
| `LOG_LEVEL`       | `info`              | `fatal` … `trace` o `silent`                             |
| `GRAPH_MAX_BYTES` | 5 MiB               | Tamaño máximo de un `graph.json` subido (1 KiB – 50 MiB) |

## Usarla

```sh
API=http://127.0.0.1:3000/v1/workspaces/<workspace-id>
AUTH="Authorization: Bearer $INFRA_MAP_TOKEN"

curl -s -X POST "$API/projects" -H "$AUTH" -H 'content-type: application/json' -d '{"name":"Nova Store"}'
curl -s -X POST "$API/projects/<project-id>/analyses" -H "$AUTH" -H 'content-type: application/json' --data-binary @graph.json
curl -s "$API/projects/<project-id>/graph" -H "$AUTH" > ultimo.graph.json
```

Errores: `{ "error": "<código>" }` (`unauthorized`, `forbidden`, `not_found`, `already_exists`,
`quota_exceeded`, `payload_too_large`, `too_many_requests`…). Un grafo inválido da 422 con
`issues`.

## Tokens

```sh
pnpm --filter @infra-map/api admin token --workspace-id <id> --name ci --scopes read --days 30
pnpm --filter @infra-map/api admin revoke --workspace-id <id> --token-id <token-id>
```

- Permisos: `read` (leer) y `write` (crear proyectos y subir análisis).
- Caducan siempre (90 días por defecto, 365 como máximo).

## Cambiar el esquema o las rutas

- Esquema: edita `src/db/schema.ts`, ejecuta `db:generate`, revisa el SQL y versiónalo.
- Rutas: después de cambiarlas, `pnpm --filter @infra-map/api openapi` (un test lo comprueba).
- Tests con Postgres real: `TEST_DATABASE_URL=postgresql://… pnpm --filter @infra-map/api test`
  (borra y recrea el esquema `public` de esa base: usa una base solo para tests).
