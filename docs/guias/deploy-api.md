# Deploy de la API (Cloud Run + Neon)

La API se publica en Google Cloud Run y usa Postgres en Neon, las dos en Fráncfort
([ADR-035](../decisiones/035-deploy-api.md)). Lo hace el workflow `ci.yml`:

| Entorno    | Se despliega con                | Proyecto de GCP  | Rama de Neon |
| ---------- | ------------------------------- | ---------------- | ------------ |
| `dev`      | Cada fusión en `develop`        | el de `dev`      | `dev`        |
| Producción | Un tag `vX.Y.Z`, con aprobación | el de producción | `production` |

En cada PR solo se construye y escanea la imagen (`Imagen de la API`). En `develop` y en los tags:

1. `Imagen de la API` guarda la imagen escaneada como artefacto.
2. `Deploy de la API` se autentica en GCP con OIDC, sin secretos guardados en GitHub. Después sube
   la imagen, ejecuta el job de migraciones, despliega el servicio por digest y comprueba
   `/ready`.
3. `Deploy del visor` publica la web, compilada con el origen de la API de su entorno.

El deploy de la API solo corre con la variable del repo `API_DEPLOY=true`.

## Nombres fijos (iguales en los dos proyectos)

| Recurso                    | Nombre                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Región                     | `europe-west3`                                                                                                                                     |
| Artifact Registry (Docker) | `infra-map` → imágenes `api` y `analyzer`                                                                                                          |
| Servicio de Cloud Run      | `infra-map-api` (público)                                                                                                                          |
| Job de Cloud Run           | `infra-map-migrate` e `infra-map-analyze`                                                                                                          |
| Cuenta de deploy           | `deploy@<proyecto>.iam.gserviceaccount.com`                                                                                                        |
| Cuenta del servicio        | `api-runtime@<proyecto>.iam.gserviceaccount.com`                                                                                                   |
| Cuenta de las migraciones  | `migrate-runtime@<proyecto>.iam.gserviceaccount.com`                                                                                               |
| Cuenta de los análisis     | `analyze-runtime@<proyecto>.iam.gserviceaccount.com`                                                                                               |
| Cuenta de las tareas       | `tasks-invoker@<proyecto>.iam.gserviceaccount.com`                                                                                                 |
| Cola de Cloud Tasks        | `infra-map`                                                                                                                                        |
| Reloj de Cloud Scheduler   | `infra-map-refresh`                                                                                                                                |
| Secretos (Secret Manager)  | `api-database-url`, `api-gateway-keys`, `migrate-database-url`, `github-app-client-secret`, `github-app-private-key` y `github-app-webhook-secret` |
| Federación OIDC            | pool `github`, proveedor `github-actions`                                                                                                          |

Cada entorno tiene **su propio proyecto**: la cuenta de deploy de `dev` no puede tocar
producción.

## Permisos

- `deploy`: `roles/run.developer` en el proyecto, `roles/artifactregistry.writer` en el
  repositorio `infra-map` y `roles/iam.serviceAccountUser` solo sobre `api-runtime`,
  `migrate-runtime` y `analyze-runtime`. Solo GitHub Actions puede usarla, desde este repo
  (`repository_id` 1484135783) y su Environment, con `roles/iam.workloadIdentityUser`.
- `api-runtime`: `roles/secretmanager.secretAccessor` solo sobre `api-database-url` y `api-gateway-keys`.
- `api-runtime`, además: `roles/run.jobsExecutorWithOverrides` solo sobre el job `infra-map-analyze`, y
  `secretAccessor` sobre los tres secretos `github-app-*`.
- `analyze-runtime`: ningún permiso. Es solo la identidad de los contenedores de análisis.
- `api-runtime`, para las tareas: `roles/cloudtasks.enqueuer` solo sobre la cola `infra-map` y
  `roles/iam.serviceAccountUser` solo sobre `tasks-invoker`.
- `tasks-invoker`: ningún permiso. Es solo la identidad con la que Google llama a la API.
- `migrate-runtime`: `roles/secretmanager.secretAccessor` solo sobre `migrate-database-url`.
- Ninguna cuenta tiene claves JSON.

## Base de datos (Neon)

Un proyecto `infra-map` en AWS `eu-central-1` (Fráncfort), con Postgres 17 y dos ramas:
`production` (la raíz) y `dev`. En cada rama:

- base `infra_map`, cuyo dueño es `infra_map_owner` (solo migraciones);
- rol `infra_map_app` (la API), que solo puede `CONNECT`. Las tablas se las da la migración
  `0002_permisos_app`, sin DDL. Tiene `statement_timeout` de 15 s.
- Los dos roles se crean con SQL, no desde el panel: así no son `neon_superuser`. Cada rama
  tiene contraseñas distintas.
- Las dos URLs usan la conexión **directa**, no la del pooler: el pooler (PgBouncer) puede
  rechazar `statement_timeout`. El máximo es de 20 conexiones (2 instancias × 10).

## Variables de GitHub (no son secretos)

| Dónde                    | Variable                    | Valor                                                                                      |
| ------------------------ | --------------------------- | ------------------------------------------------------------------------------------------ |
| Repo                     | `API_DEPLOY`                | `true` cuando todo lo demás exista                                                         |
| Environment `dev`        | `GCP_PROJECT`               | id del proyecto de `dev`                                                                   |
| Environment `dev`        | `GCP_WIF_PROVIDER`          | `projects/<número>/locations/global/workloadIdentityPools/github/providers/github-actions` |
| Environment `dev`        | `WEB_ORIGIN`                | `https://dev.mapavivo.com`                                                                 |
| Environment `dev`        | `APP_CLIENT_ID`, `APP_SLUG` | Client ID y nombre de la GitHub App de ese entorno                                         |
| Environment `dev`        | `API_URL`                   | Dirección de Cloud Run: `https://infra-map-api-<número>.europe-west3.run.app`              |
| Environment `production` | las mismas seis             | con los valores de producción                                                              |

## La web delante de la API ([ADR-058](../decisiones/058-publicar-en-la-nube.md))

El Worker de la web (`apps/edge`) reenvía `/api`. Una clave aleatoria por entorno
(`openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`) va en dos sitios:

- el secreto `api-gateway-keys` de Secret Manager, que lee `api-runtime`;
- el secreto `API_GATEWAY_KEY` del Worker, junto a `API_ORIGIN` (la dirección de Cloud Run):
  _Workers & Pages_ → el Worker → _Settings_ → _Variables and Secrets_, tipo _Secret_.

**Cambiarla sin cortes:** pon `nueva,antigua` en Secret Manager y despliega la API; cambia la del Worker;
deja solo la nueva y despliega otra vez.

## La cola y el reloj ([ADR-058](../decisiones/058-publicar-en-la-nube.md))

Se crean una vez por entorno, con el proyecto y la región ya elegidos en `gcloud`:

```sh
gcloud tasks queues create infra-map --location=europe-west3 \
  --max-concurrent-dispatches=4 --max-attempts=5 --min-backoff=10s --max-backoff=300s
gcloud scheduler jobs create http infra-map-refresh --location=europe-west3 \
  --schedule="0 */6 * * *" --uri="$API_URL/v1/tasks/refresh" --http-method=POST \
  --headers=Content-Type=application/json --message-body='{}' \
  --oidc-service-account-email="tasks-invoker@$PROJECT.iam.gserviceaccount.com" \
  --oidc-token-audience="$WEB_ORIGIN"
```

## Operación

- **Ver los logs:** Cloud Run → `infra-map-api` → Registros. Las cabeceras sensibles no se
  registran.
- **Volver a una versión anterior:** Cloud Run → Revisiones → enviar el tráfico a la anterior.
  Las migraciones no se deshacen: una migración que rompa la versión anterior necesita su propio
  plan.
- **Cambiar una contraseña:** `ALTER ROLE … PASSWORD` en la rama de Neon y nueva versión del
  secreto en Secret Manager. El siguiente deploy (o una nueva revisión) la recoge.
- **Imágenes antiguas:** la del análisis es grande y Artifact Registry solo guarda gratis 0,5 GB. Pon una
  política de limpieza que conserve las 2 últimas de cada una.
- **Coste:** hay un presupuesto de 5 € al mes con avisos al 50 % y al 100 %.
