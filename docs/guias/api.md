# Guía de la API

API de Infra Map (`apps/api`): guarda proyectos y sus análisis (`graph.json`). Diseño en el
[ADR-032](../decisiones/032-api-base-modelo-datos.md) y el [ADR-033](../decisiones/033-api-endpoints-tokens.md);
referencia completa en [`docs/api/openapi.json`](../api/openapi.json).

## Arrancar en local

Necesitas un Postgres (por ejemplo, en Docker) y dos roles: el dueño de la base, que migra, y
`infra_map_app`, con el que se conecta la API. Créalo **antes** de migrar, con tu contraseña:

```sql
create role infra_map_app login password '…';
```

```sh
# Las cadenas de conexión, en la sesión y nunca en el repo.
DATABASE_URL=<la del dueño> pnpm --filter @infra-map/api db:migrate
export DATABASE_URL=<la de infra_map_app>
pnpm --filter @infra-map/api admin bootstrap --workspace "Mi equipo"
pnpm --filter @infra-map/api dev              # http://127.0.0.1:3000
```

`bootstrap` muestra el id del workspace y un token `im_…` **una sola vez**. Guárdalo en un gestor
de secretos.

| Variable                                                              | Por defecto         | Qué es                                                                                          |
| --------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                        | —                   | Obligatoria. `postgres://` o `postgresql://`                                                    |
| `HOST`, `PORT`                                                        | `127.0.0.1`, `3000` | Dónde escucha                                                                                   |
| `LOG_LEVEL`                                                           | `info`              | `fatal` … `trace` o `silent`                                                                    |
| `GRAPH_MAX_BYTES`                                                     | 5 MiB               | Tamaño máximo de un `graph.json` subido (1 KiB – 50 MiB)                                        |
| `TRUST_PROXY_HOPS`                                                    | `0`                 | Proxies de confianza delante (1 en Cloud Run)                                                   |
| `WEB_ORIGIN`                                                          | —                   | Login: origen exacto de la web, con dominio                                                     |
| `GATEWAY_KEYS`                                                        | —                   | Clave del Worker de la web (dos, con coma, al cambiarla); obligatoria con un `WEB_ORIGIN` https |
| `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_SLUG` | —                   | Conectar repositorios: las tres o ninguna, con `WEB_ORIGIN`                                     |

La API no arranca con el dueño de las tablas ni con un superusuario, porque se saltarían RLS
([ADR-053](../decisiones/053-login-sesiones-roles.md)).

## Login en local

Con llaves de acceso ([ADR-054](../decisiones/054-llaves-de-acceso.md)). Basta
`WEB_ORIGIN=http://localhost:5173` (con `localhost`, no con `127.0.0.1`); sin ella, la API solo acepta
tokens. La web de desarrollo reenvía `/api` a la API en `127.0.0.1:3000`:

```sh
WEB_ORIGIN=http://localhost:5173 pnpm --filter @infra-map/api dev
pnpm --filter @infra-map/web dev              # http://localhost:5173
```

Con `vite preview` (que usa la CSP de producción), el origen es `http://localhost:4173`.

| Ruta bajo `/v1/auth`                   | Qué hace                                                      |
| -------------------------------------- | ------------------------------------------------------------- |
| `POST /signup/options` y `/signup`     | Alta con la invitación guardada; devuelve los códigos una vez |
| `POST /login/options` y `/login`       | Entrar (cookie de 30 días; 7 sin uso)                         |
| `POST /recovery`                       | Entrar con un código de recuperación                          |
| `GET /session`                         | La persona y sus workspaces con su rol                        |
| `GET /passkeys`                        | Sus llaves y cuántos códigos le quedan                        |
| `POST /passkeys/options` y `/passkeys` | Añadir una llave (\*)                                         |
| `DELETE /passkeys/<id>`                | Borrar una llave y cerrar las demás sesiones (\*)             |
| `POST /recovery-codes`                 | Cambiar todos los códigos (\*)                                |
| `POST /logout` y `/logout-all`         | Cerrar esta sesión, o todas                                   |

(\*) Exige haber entrado hace menos de 10 minutos; si no, 403 `recent_login_required`.

Si alguien pierde sus llaves y sus códigos, comprueba quién es y dale un enlace de 24 horas. Abre todos
sus workspaces:

```sh
WEB_ORIGIN=http://localhost:5173 pnpm --filter @infra-map/api admin recover \
  --workspace-id <id> --email <correo>        # o --user-id <id>
```

## Personas y permisos

Se entra a un workspace solo con invitación. Al primer dueño lo invita el comando `admin`; al resto,
un dueño desde la web:

```sh
WEB_ORIGIN=http://localhost:5173 pnpm --filter @infra-map/api admin invite \
  --workspace-id <id> --email <correo>        # --role owner por defecto
```

Crear workspaces desde la web, uno por cliente, exige un permiso (ADR-065). Se da con este comando y se quita con
`--off`:

```sh
pnpm --filter @infra-map/api admin allow-workspaces --workspace-id <id> --email <correo>
```

El enlace se muestra una vez, sirve una vez, caduca a los 7 días y lo puede usar quien lo tenga: envíalo solo a esa persona.

| Ruta bajo `/v1/workspaces/<id>`                         | Quién | Qué hace                              |
| ------------------------------------------------------- | ----- | ------------------------------------- |
| `GET /members`, `PATCH` y `DELETE /members/<user-id>`   | Dueño | Ver, cambiar el rol y quitar          |
| `GET` y `POST /invitations`, `DELETE /invitations/<id>` | Dueño | Ver, invitar y anular                 |
| `GET` y `POST /tokens`, `DELETE /tokens/<id>`           | Dueño | Ver, crear y revocar tokens de la CLI |
| `DELETE /projects/<id>`                                 | Dueño | Borrar un proyecto para siempre       |

Solo con sesión: un token `im_…` no puede gestionar nada de esto. Al quitar a un dueño, revoca los
tokens que conozca. La persona invitada usa `PUT` y `GET /v1/auth/invitation`; si ya tiene cuenta,
`POST /v1/auth/invitation/accept`.

## Conectar repositorios de GitHub

Con una GitHub App de solo lectura ([ADR-055](../decisiones/055-conectar-github.md), que trae sus
ajustes). El secreto de cliente va en la sesión, nunca en el repo.

| Ruta bajo `/v1/workspaces/<id>/github` | Quién   | Qué hace                                           |
| -------------------------------------- | ------- | -------------------------------------------------- |
| `GET /repositories`                    | Miembro | Lo conectado, y si la API tiene GitHub configurado |
| `POST /connect`                        | Dueño   | Da la dirección de GitHub a la que ir              |
| `GET /available`                       | Dueño   | Lo que puede conectar, durante una hora            |
| `POST /repositories`                   | Dueño   | Conecta uno a un proyecto, nuevo si no se indica   |
| `DELETE /repositories/<conexión>`      | Dueño   | Desconecta; el proyecto se conserva                |

GitHub devuelve el navegador a `/v1/github/callback` y `/v1/github/setup`.

## Analizar en segundo plano

Con la conexión de GitHub configurada, dos rutas absolutas más ([ADR-056](../decisiones/056-analisis-automatico.md)):

```sh
pnpm --filter @infra-map/analyzer build
export GITHUB_APP_PRIVATE_KEY_FILE=/ruta/a/la-app.pem   # fuera del repo
export ANALYSIS_WORKER_PATH="$PWD/apps/analyzer/dist/worker/main.mjs"
```

En Cloud Run, en lugar de la segunda, `ANALYSIS_JOB`, `ANALYSIS_JOB_ACCOUNT`, `TASKS_QUEUE`, `TASKS_ACCOUNT` y
`API_URL`; ahí `ANALYSIS_REFRESH_MINUTES` no se usa
([ADR-058](../decisiones/058-publicar-en-la-nube.md)).

| Ruta bajo `/v1/workspaces/<id>` | Quién          | Qué hace                                               |
| ------------------------------- | -------------- | ------------------------------------------------------ |
| `GET /jobs`                     | Miembro        | Estado del último análisis de cada proyecto            |
| `POST /projects/<id>/jobs`      | Dueño o editor | Pide analizar su repositorio; conectar ya lo pide solo |

La API busca código nuevo al arrancar y cada 5 minutos, y actualiza los mapas sola
([ADR-057](../decisiones/057-actualizar-solo.md)). `ANALYSIS_REFRESH_MINUTES` cambia ese tiempo (de 1 a
1440); con `0` no busca.

`GITHUB_APP_WEBHOOK_SECRET` (de 32 a 255 caracteres) activa `POST /v1/github/webhook`, donde GitHub
avisa de los cambios al momento. Solo sirve con la API publicada: en local, déjala sin poner.

Sin esas variables, `GET /jobs` responde `enabled: false` y los mapas solo se suben con la CLI.

## Proponer cambios del mapa

Usa otra GitHub App, con permiso de escritura ([ADR-060](../decisiones/060-editar-desde-el-mapa.md)). Es
gratis, y en local basta con una de desarrollo:

- **Permisos de repositorio:** `Contents: Read and write`, `Pull requests: Read and write` y
  `Metadata: Read-only`. Nada más; en especial, `Workflows` sin acceso.
- **Redirect URI:** `<web>/api/v1/github/edits/callback`. **Setup URL:** `<web>/api/v1/github/edits/setup`,
  con «Redirect on update».
- «Expire user authorization tokens» marcado; «Request user authorization during installation» y los avisos,
  sin marcar.

```sh
export GITHUB_EDITOR_CLIENT_ID=…
export GITHUB_EDITOR_SLUG=…
export GITHUB_EDITOR_PRIVATE_KEY_FILE=/ruta/a/la-otra-app.pem   # fuera del repo
read -rs GITHUB_EDITOR_CLIENT_SECRET && export GITHUB_EDITOR_CLIENT_SECRET
```

| Ruta bajo `/v1/workspaces/<id>`         | Quién          | Qué hace                                                   |
| --------------------------------------- | -------------- | ---------------------------------------------------------- |
| `POST /github/edits`                    | Dueño          | Empieza a activarlo: devuelve la dirección de GitHub       |
| `GET /proposals`                        | Miembro        | Dónde se puede proponer y la última propuesta de cada uno  |
| `POST /projects/<id>/proposals`         | Dueño o editor | Abre un PR que cambia `.infra-map.yaml`                    |
| `POST /projects/<id>/proposals/refresh` | Dueño o editor | Mira en GitHub cómo está el PR y sus comprobaciones        |
| `GET /pieces`                           | Miembro        | La última pieza nueva propuesta en cada proyecto (ADR-062) |
| `POST /projects/<id>/pieces/preview`    | Dueño o editor | Comprueba si se puede añadir y qué archivos tendría        |
| `POST /projects/<id>/pieces`            | Dueño o editor | Abre un PR con la pieza en una carpeta nueva               |
| `POST /projects/<id>/pieces/refresh`    | Dueño o editor | Mira en GitHub cómo está ese PR y sus comprobaciones       |
| `POST /start/preview`                   | Dueño          | Los archivos con los que nacería un proyecto (ADR-063)     |
| `POST /projects/<id>/start`             | Dueño          | Llena el repositorio vacío del proyecto y pide su mapa     |

Sin esas variables, `GET /proposals` responde `enabled: false`. Publicada, la API tampoco las tiene todavía.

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

## Subir un grafo desde la CLI

```sh
export INFRA_MAP_API=https://api.example.com   # http solo en localhost
export INFRA_MAP_WORKSPACE=<workspace-id> INFRA_MAP_PROJECT=<project-id>
export INFRA_MAP_TOKEN=im_…                      # token con permiso write; nunca como opción

infra-map analyze . | infra-map push -          # o: infra-map push graph.json
```

- Valida el grafo antes de subirlo y no sigue redirecciones.
- Salida: `0` subido o sin cambios (igual que el último análisis), `1` rechazado por la API, `2`
  error de entrada o configuración, `3` reintentable (red, tiempo, 429 o 5xx).

En la CI, el token va en un secreto del repositorio y se pasa solo como variable de entorno:

```yaml
- run: infra-map analyze . -o graph.json && infra-map push graph.json
  env:
    INFRA_MAP_API: https://api.example.com
    INFRA_MAP_WORKSPACE: ${{ vars.INFRA_MAP_WORKSPACE }}
    INFRA_MAP_PROJECT: ${{ vars.INFRA_MAP_PROJECT }}
    INFRA_MAP_TOKEN: ${{ secrets.INFRA_MAP_TOKEN }}
```

## Pantallas de la web

| Ruta                                     | Qué es                                                      |
| ---------------------------------------- | ----------------------------------------------------------- |
| `/invitacion#…`                          | Crear la cuenta o aceptar con la que ya se tiene            |
| `/recuperar`                             | Entrar con un código                                        |
| `/cuenta`                                | Llaves, códigos y sesiones                                  |
| `/w`, `/w/<id>` y `/w/<id>/p/<proyecto>` | Mis workspaces, sus proyectos y el último grafo de cada uno |
| `/w/<id>/equipo`                         | Miembros, invitaciones y tokens (solo dueños)               |
| `/w/<id>/repositorios`                   | Repositorios de GitHub: ver, conectar y desconectar         |

La web pregunta al abrirse si hay API en su mismo origen. Si no la hay, como en el visor publicado, no
ofrece entrar.

## Tokens

```sh
pnpm --filter @infra-map/api admin token --workspace-id <id> --name ci --scopes read --days 30
pnpm --filter @infra-map/api admin revoke --workspace-id <id> --token-id <token-id>
```

- Permisos: `read` (leer) y `write` (crear proyectos y subir análisis).
- Caducan siempre (90 días por defecto, 365 como máximo).

## Cambiar el esquema o las rutas

- Esquema: edita `src/db/schema.ts`, ejecuta `db:generate`, revisa el SQL y versiónalo. Una tabla
  nueva necesita su política RLS y su fila en `src/db/rls.test.ts`.
- Rutas: después de cambiarlas, `pnpm --filter @infra-map/api openapi` (un test lo comprueba).
- Tests con Postgres real: `TEST_DATABASE_URL=postgresql://… pnpm --filter @infra-map/api test`
  (borra y recrea el esquema `public` de esa base: usa una base solo para tests).
