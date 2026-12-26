# ADR-031: Lentes de datos y despliegue

- **Estado:** Aceptada (implementada en dos PRs: despliegue el 2026-12-15 y datos el 2026-12-16)
- **Fecha:** 2026-12-15

## Contexto

La tarea 5.5 cierra las cuatro lentes del [análisis inicial](../analisis-inicial.md) (§2.2):

- **Datos:** ORM, modelos, migraciones, tablas y relaciones.
- **Despliegue:** Dockerfiles, CI/CD, IaC y estado del último deploy.

Se apoya en la etapa de lentes del [ADR-028](028-lente-comunicacion.md) y en el motor del [ADR-027](027-analisis-de-codigo.md). Condiciones de partida:

- El contrato 0.4.0 ya tiene los nodos `cloud` y `table` y las aristas `deploy` y `fk`; la web ya resalta `deploy` con la lente de despliegue y `sql` y `fk` con la de datos ([ADR-030](030-selector-lentes.md)).
- El ensamblador cuelga del sistema todo nodo sin padre, salvo `external` y `actor` (ADR-028).
- Los Dockerfiles y los workflows ya se leen como texto, pero solo para buscar secretos ([ADR-029](029-lente-seguridad.md)).
- El estado en vivo (último deploy, migraciones aplicadas) necesita acceso a la plataforma o a la base de datos: no está en el repo.

## Opciones consideradas

| Tema           | Opción                                        | A favor                                         | En contra                                               |
| -------------- | --------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| E1 reparto     | Un PR con las dos lentes                      | Menos ceremonia                                 | PR muy grande, con dos lentes y dos tipos de nodo       |
| E1 reparto     | **Un ADR y dos PRs (despliegue y datos)**     | Cada PR se revisa y se prueba por separado      | Dos rondas de CI y de revisión                          |
| E3 CI/CD       | GitHub Actions, GitLab CI y CircleCI          | Más cobertura                                   | Tres formatos; ninguno de los repos de prueba usa otros |
| E3 CI/CD       | **Solo GitHub Actions**                       | El formato de los repos de prueba y de este     | GitLab y CircleCI quedan para más adelante              |
| E4 destinos    | Solo hallazgos                                | Mínimo                                          | El visor no dibuja dónde se despliega                   |
| E4 destinos    | **Catálogo cerrado, nodo `cloud` y `deploy`** | El nivel 1 muestra dónde corre el sistema       | Hay que mantener el catálogo                            |
| E5 IaC         | Analizar los recursos de Terraform            | Más detalle (38 recursos en AWS)                | Un parser de HCL y reglas por proveedor: otra tarea     |
| E5 IaC         | **Solo detectar la herramienta**              | Barato; dice que hay IaC y de qué proveedores   | Sin recursos                                            |
| E6 migraciones | Leer el estado de la base de datos            | Pendientes y aplicadas                          | Credenciales y red: fuera del analizador estático       |
| E6 migraciones | **Contar por convención de ruta**             | Determinista, sin red                           | No sabe si están aplicadas (fase 7)                     |
| E7 modelos     | Solo contarlos                                | Mínimo                                          | Sin tablas ni relaciones en el visor                    |
| E7 modelos     | **Nodos `table` y aristas `fk` con AST**      | Django, SQLAlchemy y Drizzle con las gramáticas | Prisma necesita un parser propio (diferido)             |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-15). No cambia el contrato ni hay dependencias nuevas.

### Despliegue (primer PR)

- **E2 — Dockerfiles** (`Dockerfile`, `Dockerfile.*`, `*.dockerfile`, `Containerfile`), línea a línea, con las continuaciones unidas. Solo se miran `FROM`, `USER`, `ADD` y `RUN`. El hallazgo va al contenedor de su carpeta, o al sistema.
  - `ok`: imagen base de la etapa final (siguiendo `FROM <etapa>`) con el **nombre del catálogo** y la versión si es segura, y el número de etapas. Una imagen fuera del catálogo se dice así, y que no es un problema: su nombre nunca se copia. (2026-12-26: antes, "sin catalogar"; las `distroless` de Google se reconocen.)
  - `warn`: imagen base sin versión (`latest` o sin etiqueta, y sin digest); el contenedor corre como root (sin `USER`, `USER root` o `USER 0`, salvo las imágenes `nonroot`); `ADD` con una URL; `curl … | sh`.
- **E3 — Workflows de GitHub Actions** (`.github/workflows/*.yml`), con `parseYaml`. Sobre el sistema:
  - `ok`: número de jobs y disparadores conocidos (lista cerrada de eventos);
  - `pull_request_target`: `error` si algún paso hace checkout y `warn` si no (ver cambios);
  - `warn`: un job sin `permissions` (ni a nivel del workflow) y acciones de terceros (no `actions/` ni `github/`) sin fijar por SHA, con su número.

  De `run` solo se mira si contiene un comando de despliegue: su texto no sale del lector.

- **E4 — Destinos.** Catálogo cerrado (`DEPLOY_TARGETS`): AWS, Azure, Cloudflare, Fly.io, GitHub Pages, Google Cloud, Firebase, Heroku, Kubernetes, Netlify, Render y Vercel. Cada uno con sus acciones, sus comandos y sus archivos de configuración (`wrangler.toml`, `fly.toml`, `vercel.json`…).
  - Cada destino crea un nodo `cloud:<slug>` y una arista `deploy` desde la app de la carpeta de trabajo (`working-directory`, `workingDirectory` de la acción, `cd carpeta &&` o la carpeta del archivo de configuración) o, si no hay, desde el sistema.
  - Un `cloud` sin `parentId` queda en el nivel 1, como `external` y `actor`. También afecta al override (notas en los ADR-012 y ADR-019).
- **E5 — IaC:** Terraform (`.tf`, con sus proveedores conocidos), Helm (`Chart.yaml`), Kustomize, manifiestos en carpetas `k8s`, `kube` o `kubernetes`, Pulumi y Serverless. Solo se cuentan, sobre el contenedor de su carpeta o el sistema.

### Datos (segundo PR, 2026-12-16)

- **E6 — ORM y migraciones.**
  - **ORM:** desde las dependencias que publican los detectores (Django ORM, SQLAlchemy, Prisma, Drizzle, TypeORM, Sequelize, Mongoose).
  - **Migraciones:** se cuentan por convención de ruta (Django `*/migrations/NNNN_*.py`, Alembic `versions/*.py`, Prisma `prisma/migrations/*/migration.sql` y Drizzle con `meta/_journal.json`). El hallazgo da el número y el de la última migración con formato estricto, nunca el nombre del archivo.
  - Si están aplicadas o pendientes pasa a la fase 7.
- **E7 — Tablas y relaciones** con AST para Django (`models.Model`), SQLAlchemy (clases declarativas o `__tablename__`) y Drizzle (`pgTable("…")`).
  - Nodos `table:<app>/<nombre>` con el nombre validado por `ID_PATTERN`.
  - Aristas `fk` desde `ForeignKey`, `OneToOneField` y `relationship`, solo si el destino es un modelo del mismo repo; si es ambiguo, no hay arista.
  - `warn`: app de Django con modelos y sin carpeta `migrations/`; `RunSQL` en una migración.
  - Topes propios de tablas por app y de aristas `fk`. Prisma (`schema.prisma`) solo se cuenta.

### Comunes

- **E8 — Seguridad (ADR-009).** No se ejecuta nada. Todo pasa por `RepoReader`, con los límites de código (archivos, bytes por archivo y en total). Los mensajes son fijos o llevan nombres de las listas propias y números. Se saltan las carpetas ocultas (salvo `.github/workflows`), las de pruebas y las de ejemplos. Las expresiones regulares tienen grupos acotados y sin retroceso anidado.
- **E9 — Pruebas.** Tests por regla y de la lente completa. Las fixtures de repos reales incluyen los Dockerfiles, los workflows y los `.tf` enteros, y los archivos que solo cuentan por su ruta (nota en el [ADR-018](018-fixtures-repos-reales.md)).

## Cambios respecto a lo aprobado

- **`pull_request_target`.** Lo aprobado decía `error` siempre. En full-stack-fastapi-template salían cuatro `error` en workflows que solo etiquetan issues y PRs: corren con secretos, pero no ejecutan código del PR. El riesgo grave ("pwn request") es hacer además checkout del código. Ahora es `error` con `actions/checkout` y `warn` sin él.
- **Archivos de configuración de plataforma.** E4 hablaba de acciones y comandos. Los archivos como `wrangler.toml`, `fly.toml` o `heroku.yml` son una señal igual de clara y no hay que leerlos: también cuentan como destino. Así bakerydemo muestra Heroku.
- **Datos — migraciones:** solo se cuentan. "El número de la última" no sirve en Django, donde cada app numera las suyas: el mensaje da el número de migraciones y de apps.
- **Datos — dónde hay modelos de Django:** solo en `models.py` o en un paquete `models/`, que es desde donde Django los registra. Antes de ese filtro, la herencia por nombre convertía en modelos los tipos de GraphQL de saleor (`UserPermission(Permission)`), con tablas repetidas y 17 avisos falsos. También cuentan las bases conocidas de librerías (`DJANGO_MODEL_BASES`: `AbstractUser`, `Page` y `Orderable` de Wagtail, `ClusterableModel`, `MPTTModel`…): sin ellas, bakerydemo daba 6 modelos en lugar de 23.
- **Datos — `RunSQL`:** un aviso por contenedor con el número de migraciones y la ubicación de la primera, no uno por línea. saleor tiene 179 y tapaban el resto del panel.
- **Datos — ids y hallazgos de tablas:** Django usa `table:<carpeta de la app>.<Modelo>`; SQLAlchemy y Drizzle, `table:<contenedor>:<tabla>` (dos backends pueden tener su `user`). Cada tabla lleva un hallazgo `ok` ("Modelo de Django", "Tabla de Drizzle") para que la lente de datos no la atenúe. Una relación consigo mismo (`"self"`) no se dibuja: el contrato no admite esa arista.
- **Datos — parseo:** `scanCode` acepta un filtro `shouldParse` que decide con el texto ya leído. La lente solo parsea lo que puede declarar modelos y nunca las migraciones (saleor tiene más de 1400).
- **Publicar una imagen** (`docker push`, `docker/build-push-action` con `push: true`) es un hallazgo `ok` sobre el sistema, sin nodo: un registro de contenedores no es un destino de despliegue.

## Consecuencias

- **Repos reales:**

  | Repo                        | Hallazgos de despliegue                                                                                         |
  | --------------------------- | --------------------------------------------------------------------------------------------------------------- |
  | create-t3-turbo             | Un workflow sin `permissions`                                                                                   |
  | example-voting-app          | Cuatro Dockerfiles que corren como root; la imagen .NET del worker, sin catalogar                               |
  | full-stack-fastapi-template | 15 workflows; 4 con `pull_request_target` sin checkout (`warn`); acciones sin fijar; `curl \| sh` en Playwright |
  | bakerydemo                  | Heroku por `heroku.yml` (nodo `cloud:heroku`); tres workflows sin `permissions`                                 |
  | saleor                      | 22 workflows, con acciones fijadas y `permissions`; ningún destino del catálogo                                 |

- **Repos reales (datos):**

  | Repo                        | Hallazgos de datos                                                               |
  | --------------------------- | -------------------------------------------------------------------------------- |
  | create-t3-turbo             | Drizzle: 5 tablas y 2 relaciones                                                 |
  | full-stack-fastapi-template | SQLModel: 2 tablas y 1 relación; 5 migraciones de Alembic                        |
  | bakerydemo                  | Django: 23 modelos (páginas de Wagtail incluidas) y 9 relaciones; 69 migraciones |
  | saleor                      | Django: 100 modelos y 195 relaciones; 1443 migraciones, 179 con `RunSQL`         |
  | example-voting-app          | Nada (sin ORM)                                                                   |

- **Este repo:** dos workflows sin avisos y el despliegue en Cloudflare (`wrangler deploy`), con el nodo `cloud:cloudflare` en el nivel 1.
- **Límites conocidos:**
  - SQLAlchemy con `Table(…)` o mapeo clásico no se reconoce; Prisma solo se cuenta;
  - un modelo de Django que hereda de una base de librería que no está en `DJANGO_MODEL_BASES` no se reconoce;
  - la vista de una app grande (saleor: 100 tablas y 195 aristas) es pesada para el layout: vigilarla en el visor;
  - `push: ${{ … }}` en `build-push-action` no cuenta como publicar;
  - un despliegue con scripts propios (saleor) no se reconoce;
  - sin GitLab CI, CircleCI ni recursos de Terraform;
  - el estado en vivo (último deploy, migraciones aplicadas) sigue en la fase 7.

## Nota (2026-12-17): servicio por destino (6A.3a)

Cada destino de `DEPLOY_TARGETS` puede declarar `services`: el servicio concreto que delata una
acción, un comando o una entrada `with:` (por ejemplo `gcloud run deploy` → Cloud Run,
`wrangler pages deploy` o `wrangler-action` con `command: pages deploy` → Cloudflare Pages). El
nombre sale del catálogo, se cuelga como tecnología del nodo `cloud:<slug>` y aparece en el
hallazgo ("Despliega en Google Cloud (Cloud Run)"). Sin coincidencia, solo se sabe la nube, como
antes. Hoy cubre AWS (ECS, Lambda, CloudFormation, S3), Cloudflare (Pages, Workers) y Google Cloud
(Cloud Run, App Engine, Cloud Functions).
