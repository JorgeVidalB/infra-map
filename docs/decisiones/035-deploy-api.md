# ADR-035: Deploy de la API y Postgres administrado

- **Estado:** Aceptada (E1 = Cloud Run y E2–E14 aprobadas el 2026-12-17; código en la 6.5, infraestructura pendiente)
- **Fecha:** 2026-12-17

## Contexto

La API (ADR-032 y ADR-033) y la web que la lee (ADR-034) están en `main`, pero la API solo corre en
local. El [ADR-006](006-nube-hosting.md) fijó para la fase 6 una imagen Docker en un PaaS de
contenedores y Postgres en Neon, y dejó el PaaS por elegir. El [ADR-020](020-entornos-despliegue.md)
pide una API y una base propias por entorno (`dev` y producción); los previews de PR no tocan datos.

Restricciones:

- Coste cero o casi cero mientras se valida la idea, sin operación diaria.
- Seguridad (ADR-009): credenciales mínimas y con caducidad, acciones fijadas por SHA, nada de
  secretos en el repositorio ni en los logs.
- Portable: mudarse a AWS en la fase 7 debe ser cambiar el destino, no el código.
- Datos en la UE: los grafos describen la estructura de repos privados.

## Opciones consideradas

| Tema                    | Opción                                                                | A favor                                                                                                       | En contra                                                                                                |
| ----------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| E1 PaaS                 | **Google Cloud Run**                                                  | Escala a cero; capa gratuita mensual; deploy desde GitHub **sin secretos guardados** (OIDC); IAM por servicio | Montar GCP (proyecto, facturación, IAM) lleva más pasos; arranque en frío                                |
| E1 PaaS                 | Fly.io                                                                | Docker nativo y sencillo; máquinas que se paran solas; token de deploy por app con caducidad                  | El token es un secreto estático; su capa gratuita ha cambiado varias veces                               |
| E1 PaaS                 | Render                                                                | Muy sencillo                                                                                                  | Gratis duerme a los 15 min (arranque lento); siempre encendido, 7 $/mes; deploy por hook o app de GitHub |
| E1 PaaS                 | Railway                                                               | Sencillo                                                                                                      | 5 $/mes mínimo para algo usable                                                                          |
| E3 credencial de deploy | **OIDC de GitHub → Workload Identity Federation, por Environment**    | Sin claves que robar ni rotar; solo vale para este repo y su Environment                                      | Configuración inicial en IAM                                                                             |
| E3 credencial de deploy | Clave JSON de una cuenta de servicio                                  | Simple                                                                                                        | Secreto de larga vida; Google desaconseja las claves                                                     |
| E6 migraciones          | **Cloud Run Job con la misma imagen, antes de desplegar el servicio** | La API nunca migra al arrancar (ADR-032); si la migración falla, no se despliega                              | Un paso más en el deploy                                                                                 |
| E6 migraciones          | Migrar desde el runner de GitHub                                      | Sin job                                                                                                       | La URL con permisos de DDL tendría que estar en GitHub                                                   |
| E8 web por entorno      | **Un build de la web por entorno en el job `check`**                  | Cada artefacto lleva su `VITE_API_ORIGIN` y su CSP; el deploy sigue sin construir                             | Tres builds en vez de uno                                                                                |
| E8 web por entorno      | Configuración leída en tiempo de ejecución (`/config.json`)           | Un solo build                                                                                                 | La CSP es estática: habría que reescribir `_headers` al desplegar                                        |

## Decisión

- **E1 PaaS: Google Cloud Run** ✅, con un servicio por entorno (`infra-map-api-dev` e
  `infra-map-api`). Min 0 instancias, **max 2** (tope de coste; el límite de peticiones está en
  memoria), concurrencia 80, 512 MiB, CPU solo durante las peticiones, timeout de 30 s. URL
  `*.run.app` hasta que haya dominio propio (fase 7).
- **E2 Región: UE.** Cloud Run en `europe-west3` (Fráncfort) y Neon en `aws-eu-central-1`
  (Fráncfort): datos en la UE y pocos milisegundos entre la API y la base.
- **E3 Deploy sin secretos:** OIDC de GitHub con Workload Identity Federation. Hay un proveedor
  que solo acepta este repo, y una cuenta de servicio de deploy por Environment (`dev` y
  `production`), condicionada a ese Environment. Sus roles: desplegar solo su servicio y su job,
  subir imágenes a su repositorio de Artifact Registry y actuar como la cuenta de servicio de
  ejecución. Sin claves JSON. `id-token: write` solo en los jobs de deploy.
- **E4 Imagen:** Dockerfile multietapa:
  - la etapa de build usa `pnpm deploy --prod` (solo las dependencias de producción de la API);
  - la final es `gcr.io/distroless/nodejs24-debian13:nonroot`, fijada por digest: sin shell ni
    gestor de paquetes, y usuario sin privilegios;
  - solo lleva `dist/` y `node_modules` de producción.

  La imagen se construye en la CI, se sube a Artifact Registry y se despliega **por digest**,
  nunca por tag. Se escanea con Trivy y falla con vulnerabilidades altas o críticas que tengan
  arreglo.

- **E5 Secretos de ejecución en Secret Manager**, montados como variables de entorno en Cloud Run.
  Cada entorno tiene los suyos: `DATABASE_URL` de la API y `DATABASE_URL` de migraciones. Nunca
  pasan por GitHub. Las variables no secretas (`CORS_ORIGINS`, `LOG_LEVEL`, `TRUST_PROXY_HOPS`) van
  en la configuración del servicio desde el workflow.
- **E6 Migraciones y roles de base de datos:**
  - **dos roles por rama de Neon:** `infra_map_owner` (dueño del esquema, solo para migraciones) e
    `infra_map_app` (solo `SELECT`, `INSERT`, `UPDATE` y `DELETE` en las tablas, sin DDL), que usa
    la API;
  - las migraciones corren en un **Cloud Run Job** (misma imagen, `node dist/migrate.mjs`) con la
    URL del dueño, por conexión directa;
  - la API usa la URL del pooler de Neon (PgBouncer);
  - una migración nueva concede los permisos de `infra_map_app` en el mismo SQL.
- **E7 Neon:** un proyecto con dos ramas, `production` (la raíz) y `dev`. Los previews de PR no
  despliegan la API.
- **E8 Flujo de deploy** (en `ci.yml`, como la web):
  1. `check` construye la web sin API (preview), con la API de `dev` y con la de producción. Los
     orígenes son variables públicas de cada Environment.
  2. `api-image`: construye, escanea y sube la imagen (solo en `main` y en tags `v*`).
  3. `deploy-api` (Environment `dev` en `main`; `production` con tag y aprobación): ejecuta el job
     de migraciones, despliega el servicio por digest y prueba `/ready`.
  4. El deploy de la web espera a `deploy-api`.
- **E9 `/ready`:** comprueba la base con `select 1` y un plazo de 5 s. Responde
  `{"status":"ok"}` o 503 sin detalles. Lleva el límite de lectura. La sonda de arranque de Cloud
  Run usa `/health` (sin base), para no fallar con el arranque en frío de Neon. _Nota (2026-12-24):
  la API comprueba RLS en la base antes de escuchar ([ADR-053](053-login-sesiones-roles.md), L7)._
- **E10 `trustProxy`:** `TRUST_PROXY_HOPS` (0 por defecto, 1 en Cloud Run). Así el límite por IP
  ve la del cliente que añade el frontal de Google, no la que pueda inventar el cliente en
  `X-Forwarded-For`.
- **E11 CORS:** `CORS_ORIGINS` de cada API es solo el origen de su web (`dev` o producción).
- **E12 Coste y avisos:** presupuesto de facturación con aviso al 50 % y al 100 % de 5 € al mes.
  Lo esperado es 0 € dentro de la capa gratuita.
- **E13 Pasos en consolas:** crear el proyecto de GCP, la facturación, WIF, las cuentas de
  servicio, Secret Manager, el presupuesto y el proyecto y los roles de Neon. Los hace un Claude
  con navegador a partir de prompts que escribo yo, sin mostrar valores de secretos. Las cadenas
  de conexión van del panel de Neon a Secret Manager sin pasar por mí ni por GitHub.
- **E14 Dependencias nuevas:**
  - en la CI: `google-github-actions/auth`, `google-github-actions/deploy-cloudrun` y
    `aquasecurity/trivy-action`, fijadas por SHA;
  - la imagen base `distroless/nodejs24`, fijada por digest.

### Cambios al implementar (2026-12-17)

- **E1 y E3, un proyecto de GCP por entorno.** En un solo proyecto, la cuenta de deploy de `dev`
  necesitaría `run.developer` sobre todo el proyecto y podría tocar el servicio de producción.
  Con dos proyectos, cada uno tiene su federación OIDC, sus cuentas, sus secretos y su
  repositorio de imágenes. Los nombres son iguales en los dos ([guía](../guias/deploy-api.md)).
  La federación solo acepta el `repository_id` de este repo y el Environment de su proyecto.
- **E4, la imagen se construye en cada PR.** El job `Imagen de la API` construye y escanea la
  imagen siempre, así un Dockerfile roto se ve antes de fusionar. En `main` y en tags la guarda
  como artefacto, y el deploy sube exactamente esa imagen, sin reconstruirla.
- **E5 y E6, conexión directa a Neon, no por el pooler.** PgBouncer puede rechazar
  `statement_timeout` como parámetro de arranque, y con 2 instancias × 10 conexiones (20) no hace
  falta el pooler. El rol `infra_map_app` además lleva `statement_timeout` de 15 s.
- **E6, roles creados con SQL.** Los roles creados desde el panel de Neon son `neon_superuser`;
  los creados con `CREATE ROLE` no. La migración `0002_permisos_app` da a `infra_map_app` lectura
  y escritura en las tablas y privilegios por defecto para las futuras: las migraciones nuevas no
  tienen que repetir los `GRANT`. Si el rol no existe (tests, local), no hace nada. Un test
  comprueba que el rol no puede crear tablas ni ver el esquema `drizzle`.
- **E8, activación.** El deploy de la API solo corre con la variable del repo `API_DEPLOY=true`:
  así el código se puede fusionar antes de que exista la infraestructura. La web solo lleva la
  API si existe `API_ORIGIN_DEV` o `API_ORIGIN_PRODUCTION`.
- **E8, servicio público.** El servicio lo crea, con una imagen de prueba y acceso público
  (`allUsers` con `run.invoker`), el Claude con navegador al montar el proyecto. Así la cuenta de
  deploy no necesita permisos para cambiar el IAM. El workflow no usa `--allow-unauthenticated`.
- **E9:** la sonda de arranque es la TCP por defecto de Cloud Run: el servidor no escucha hasta
  estar listo y no toca la base al arrancar. `/ready` se comprueba tras el deploy, con reintentos
  por el arranque en frío de Neon.
- **E10:** Fastify 5 no admite un número en `trustProxy` en sus tipos; se usa la función
  equivalente (`hop < TRUST_PROXY_HOPS`). Un test comprueba que una IP inventada delante de la
  real no evita el límite.
- **E4, Debian 13.** La imagen `distroless/nodejs24-debian12` traía glibc y OpenSSL con
  vulnerabilidades altas y críticas ya arregladas en Debian; Trivy las paró en el primer PR. Las
  dos etapas pasan a Debian 13 (`node:24-trixie-slim` y `distroless/nodejs24-debian13`).
- **E14:** `deploy-cloudrun` instala `gcloud` (de Google) por su cuenta.

## Consecuencias

- `dev` tendrá API y base propias, y la web de `dev` leerá de ella. La primera release con API
  será la `v0.4.0`.
- La API depende de GCP y de Neon, pero solo por variables de entorno y una imagen estándar: AWS
  en la fase 7 sigue siendo cambiar el destino.
- Dos instancias como máximo: el límite por IP sigue en memoria y se multiplica como mucho por dos.
- Los grafos se guardan en Neon (UE); Google y Neon pasan a ser subencargados del tratamiento.
- `CLAUDE.md` cambia: deploy de la API, OIDC sin secretos de GCP y reglas de las migraciones.

> **Nota (2026-12-17, pausa):** la configuración de GCP se detuvo en el primer paso sin crear nada: la cuenta
> de Google no tiene cuenta de facturación. Decisión: no activar facturación ni recursos de pago
> hasta tener clientes; la infraestructura (GCP y Neon) queda en pausa y `API_DEPLOY` sigue en
> `false`. El código, la imagen y el workflow siguen válidos. Si se usa la prueba gratuita de GCP,
> la cuenta queda en USD y el presupuesto de E12 pasa a fijarse en USD.
