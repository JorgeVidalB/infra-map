# ADR-026: Deploy del visor en Cloudflare Workers desde la CI

- **Estado:** Aceptada
- **Fecha:** 2026-12-14

## Contexto

La tarea 4.6 publica el visor, que es un sitio estático, con los entornos del [ADR-020](020-entornos-despliegue.md): preview por PR, `dev` desde `main` y producción por tag `v*` con aprobación. Restricciones:

- El [ADR-006](006-nube-hosting.md) eligió Cloudflare Pages. En 2026, Cloudflare recomienda Workers con assets estáticos para proyectos nuevos: Pages sigue funcionando, pero las novedades llegan a Workers.
- Seguridad ([ADR-009](009-linea-base-seguridad.md)): acciones fijadas por SHA, permisos mínimos, secretos por entorno y dependencias con lockfile y `minimumReleaseAge`. La CSP no cambia.
- El repo es público: un PR de un fork no debe poder desplegar ni leer secretos.
- Los tokens de Cloudflare con "Workers Scripts: Edit" valen para toda la cuenta, no para un Worker concreto.

## Opciones consideradas

| Tema          | Opción                                                                         | A favor                                                         | En contra                                              |
| ------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------ |
| E1 producto   | **Workers con assets estáticos, sin script**                                   | Lo recomendado; previews por versión; un Worker por entorno     | Cambia el ADR-006                                      |
| E1 producto   | Pages                                                                          | Previews por rama hechos                                        | Ya no recibe mejoras                                   |
| E2 quién      | **GitHub Actions construye y sube con wrangler**                               | Se despliega lo que pasó la CI; aprobación y secretos de GitHub | Hay que crear tokens                                   |
| E2 quién      | Integración Git de Cloudflare                                                  | Nada que configurar                                             | Acceso al repo; construye fuera de la CI; sin tag      |
| E3 encadenado | **Job `deploy` en `ci.yml` tras `check`, `audit` y `secrets`**                 | Un pipeline, un build; la ref del tag es la real                | Contradice "workflow propio" del ADR-020               |
| E3 encadenado | `deploy.yml` con `workflow_run`                                                | Archivo aparte                                                  | La ref es `main`: la regla de tags no se puede aplicar |
| E3 encadenado | `deploy.yml` que reutiliza `ci.yml`                                            | Archivo aparte                                                  | La CI corre dos veces                                  |
| E4 entornos   | **Dos Workers (`infra-map-dev`, `infra-map`); previews como versiones de dev** | Producción separada; previews sin otro Worker                   | Los previews comparten Worker con dev                  |
| E5 wrangler   | **`package.json` y lockfile propios en `.github/deploy/`, sin scripts**        | Versión fija con hash; Dependabot; no pesa en local             | Una carpeta más                                        |
| E5 wrangler   | `cloudflare/wrangler-action`                                                   | Menos archivos                                                  | Instala wrangler en cada ejecución, sin lockfile       |
| E5 wrangler   | wrangler en el monorepo                                                        | Un solo lockfile                                                | Unos 100 MB (workerd) y scripts en cada instalación    |
| E6 robots     | **`X-Robots-Tag: noindex` fuera de producción**                                | Dev y previews no salen en buscadores                           | —                                                      |
| E7 release    | **Tag `v0.1.0` y release de GitHub con `--generate-notes`**                    | Sin dependencias                                                | Sin `CHANGELOG.md` todavía                             |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-14).

- **E1** (`.github/deploy/wrangler.jsonc`): Worker sin script que sirve `apps/web/dist`. Una ruta desconocida da 404 (`not_found_handling: "none"`): el visor solo usa `/` con parámetros. Las cabeceras salen del mismo `_headers`. Sin observabilidad.
- **E2–E3** (`.github/workflows/ci.yml`):
  - `check` sube `apps/web/dist` como artefacto (`web-dist`, 7 días) si se construyó. En un PR que no toca la web, `turbo --affected` no lo construye y no hay preview;
  - `deploy` necesita `check`, `audit` y `secrets` en verde. No construye ni ejecuta código del repo: descarga el artefacto, instala wrangler y sube los archivos;
  - el checkout del job es parcial (`.github/deploy` y `.nvmrc`) y sin credenciales; `permissions: contents: read`;
  - la CI corre también con tags `v*`.
- **E4:**

  | Entorno    | Cuándo                      | GitHub Environment                           | Worker                                        |
  | ---------- | --------------------------- | -------------------------------------------- | --------------------------------------------- |
  | Preview    | PR de una rama de este repo | `preview`, cualquier rama                    | versión de `infra-map-dev` con alias `pr-<n>` |
  | `dev`      | push a `main`               | `dev`, solo `main`                           | `infra-map-dev`                               |
  | Producción | tag `v*`                    | `production`, solo tags `v*`, con aprobación | `infra-map`                                   |
  - Los PR de forks y de Dependabot no reciben preview. Nunca se usa `pull_request_target`.
  - Cada Environment tiene su `CLOUDFLARE_API_TOKEN` y su `CLOUDFLARE_ACCOUNT_ID`. Como el permiso de Cloudflare vale para toda la cuenta, separar los tokens no impide que uno escriba en otro Worker: sirve para revocarlos por separado y para que los de dev y preview no estén en producción. El aislamiento real llegaría con una cuenta de Cloudflare por entorno (fase 7, si hace falta).
  - **Cambio respecto a lo aprobado:** el ADR-020 y la propuesta usaban el Environment `dev` también para los previews. `dev` solo acepta `main`, y un PR no corre sobre `main`, así que los previews usan un Environment `preview` propio.

- **E5** (`.github/deploy/`): wrangler 4.173.1 con su lockfile y su `pnpm-workspace.yaml`, con las mismas reglas que la raíz (`minimumReleaseAge`, `trustPolicy`, `strictDepBuilds`) y un `.npmrc` con el registro público. Se instala con `--frozen-lockfile --ignore-scripts`. Dependabot vigila la carpeta. Sin métricas ni banner de wrangler.
- **E6:** el job añade un bloque `/*` con `X-Robots-Tag: noindex` al `_headers` del artefacto, salvo en producción.
  - **Cambio respecto a lo aprobado:** se propuso hacerlo con una variable en el build. Así el mismo build sirve para todos los entornos y la app no cambia.
- **E7:** la primera release es `v0.1.0`, con `gh release create --generate-notes`.

## Consecuencias

- Comprobado en local con `wrangler deploy --dry-run` (dev y producción) y `wrangler dev`: se sirven la CSP y el resto de cabeceras del `_headers`, el `noindex` añadido y un 404 en rutas desconocidas.
- Las URLs son `*.workers.dev`. El dominio propio queda para la fase 7.
- La cuenta de Cloudflare, los tokens y los secretos los configura el dueño de la cuenta ([guía](../guias/deploy.md)).
- Notas con fecha en el [ADR-006](006-nube-hosting.md) (Workers en lugar de Pages) y el [ADR-020](020-entornos-despliegue.md) (deploy en `ci.yml` y Environment `preview`).
