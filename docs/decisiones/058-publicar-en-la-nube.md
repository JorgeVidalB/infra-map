# ADR-058: Código para publicar en la nube

- **Estado:** Aceptada (P1 a P8 implementadas; sin activar la nube)
- **Fecha:** 2026-12-25

## Contexto

El producto funciona en local ([ADR-053](053-login-sesiones-roles.md) a
[ADR-057](057-actualizar-solo.md)). Para publicarlo en la nube elegida ([ADR-052](052-nube-definitiva.md))
faltan la entrada única a la API, el lanzador de análisis, un reloj que no dependa de la API encendida
y poder borrar una cuenta. El nombre elegido es **Mapavivo**, con el dominio `mapavivo.com`.

## Opciones consideradas

| Tema      | Opción                                              | A favor                                 | En contra                                             |
| --------- | --------------------------------------------------- | --------------------------------------- | ----------------------------------------------------- |
| Entrada   | **Worker con una clave secreta** (elegida)          | Sin coste fijo; la clave se puede rotar | La dirección de Cloud Run existe, aunque responda 404 |
| Entrada   | Balanceador de Google                               | Cierra la red                           | Coste fijo mensual                                    |
| Identidad | **Token de Google comprobado con `jose`** (elegida) | Sin secretos en el lanzamiento          | Una dependencia nueva                                 |
| Identidad | Comprobarlo con código propio                       | Sin dependencias                        | Código delicado que mantener                          |
| Esperas   | **Cloud Tasks** (elegida)                           | Despierta a la API justo cuando toca    | Otra pieza de Google                                  |
| Esperas   | API siempre encendida                               | Nada que cambiar                        | Unos 14 USD al mes                                    |
| Repaso    | **Cada 6 horas con Cloud Scheduler** (elegida)      | Deja dormir a Neon                      | Un aviso perdido tarda hasta 6 horas                  |
| Repaso    | Cada 5 minutos, como en local                       | Más rápido                              | Neon siempre despierta: agota la capa gratuita        |
| Nombre    | **Solo lo que ve el cliente** (elegida)             | No rompe configuraciones                | El repositorio y la CLI conservan `infra-map`         |

## Decisión

Diseño P1–P9 aprobado por Jorge el 2026-12-25. Programarlo no activa ni contrata nada.

- **P1 Direcciones:** `app.mapavivo.com` en producción y `dev.mapavivo.com` en `dev`. Las llaves de
  acceso quedan separadas por entorno.
- **P2 Única entrada:** el Worker de la web reenvía `/api` con una clave; la API responde 404 a lo que
  no la lleve.
- **P3 Análisis:** un contenedor por análisis, con su propia imagen y sin acceso a la base ni a claves.
- **P4 Identidad del análisis:** el token OIDC de su cuenta de servicio, comprobado con `jose`.
- **P5 Esperas y reintentos:** Cloud Tasks.
- **P6 Avisos perdidos:** un repaso cada 6 horas con Cloud Scheduler.
- **P7 Borrar cuenta:** cada persona la suya; si es la única dueña de un workspace, antes lo cede o lo
  borra.
- **P8 Borrar workspace:** solo un dueño, escribiendo su nombre y con una sesión de menos de 10
  minutos. Es definitivo.
- **P9 Nombre:** Mapavivo en lo que ve el cliente; el repositorio, la CLI y `.infra-map.yaml` no cambian.

### Detalles de P2

- **Worker** (`apps/edge`): sin dependencias. Solo reenvía `/api/v1/`, menos `/v1/jobs` y `/v1/tasks`, y solo en
  `PUBLIC_HOST`: en `workers.dev` y en los previews no hay API. Sin configurar, la web es solo el visor.
- **`API_ORIGIN` y `API_GATEWAY_KEY`** son secretos del Worker: un deploy no los borra.
- **API:** `GATEWAY_KEYS` admite dos claves a la vez, para cambiarlas sin cortes. Con un `WEB_ORIGIN` de
  https es obligatoria: sin ella la API no arranca. `/health` y `/ready` quedan fuera, para la sonda y
  la comprobación del deploy.
- **IP del visitante:** la manda el Worker, a partir de la que pone Cloudflare, y la API solo la usa si
  la clave es válida. El límite de peticiones cuenta por ella.
- El módulo de entrada del Worker solo puede exportar su handler; con otra cosa, Cloudflare no lo
  arranca. Un test lo comprueba.

### Detalles de P3 y P4

- **Lanzar** (`src/jobs/cloud-launcher.ts`): la API pide a Cloud Run que arranque `infra-map-analyze` solo con
  el id del trabajo. No espera a que acabe: el análisis cuenta el resultado, y si no lo hace vence su
  plazo (12 minutos) y se reintenta.
- **Clave del trabajo:** el contenedor (`apps/analyzer/src/worker/cloud.ts`) cambia su token de Google por una
  clave en `POST /v1/jobs/:jobId/key`, mientras nadie haya empezado ese trabajo. El resto es igual que en
  local.
- **Qué se comprueba** (`src/google/identity.ts`, el único sitio que importa `jose`): firma RS256 de Google,
  emisor, caducidad, la cuenta exacta de los análisis y que sea para el origen de la web de este entorno.
- **`/v1/jobs`** no pasa por el Worker, que tampoco lo reenvía: cada petición lleva la identidad de Google
  o la clave de su trabajo.
- **Dónde corre:** `ANALYSIS_WORKER_PATH` (en esta máquina) o `ANALYSIS_JOB` con `ANALYSIS_JOB_ACCOUNT`
  (Cloud Run). Las dos a la vez, la API no arranca.
- **Imagen propia** (`apps/analyzer/Dockerfile`), con el modelo de permisos de Node, sin secretos y con una
  cuenta de servicio sin ningún permiso.
- El disco de Cloud Run ocupa memoria: con 2 GB, un repositorio muy grande puede agotarla. Se ajusta al
  medir en `dev`.

### Detalles de P5 y P6

- **Por qué:** Cloud Run frena el procesador al responder, así que un temporizador de la API no serviría. En
  la nube no hay ninguno: cada trabajo pasa dentro de una petición. En local todo sigue igual.
- **Repartir** (`POST /v1/tasks/dispatch`, `src/jobs/cloud-dispatcher.ts`): lo pide la API cuando entra o acaba
  un trabajo. Lanza lo que toca y deja pedida la siguiente llamada para la próxima espera o el próximo
  plazo que venza. Sin trabajos no hay llamadas y la base duerme.
- **Repasar** (`POST /v1/tasks/refresh`): Cloud Scheduler lo llama cada 6 horas. Pide una llamada por repositorio,
  para que ninguna sea larga, y reparte lo que quedara olvidado en la cola.
- **Avisos de GitHub:** la API comprueba la firma, deja pedida la comprobación y responde. Si Cloud Tasks no
  la acepta, responde 500 y lo recoge el repaso.
- **Quién llama:** la cuenta `tasks-invoker`, distinta de la de los análisis; su identidad se comprueba como en
  P4. Una llamada repetida no duplica nada.
- **Piezas:** una cola y un reloj por entorno, dentro de la capa gratuita (un millón de llamadas al mes y tres
  relojes por cuenta de facturación, a 2026-12-25). Sin dependencias: se usa la API REST de Google.

### Detalles de P7 y P8

- **Cuenta** (`DELETE /v1/auth/account`): borra a la persona, sus llaves, códigos y sesiones, la saca de sus
  workspaces y quita su correo de las invitaciones de esos workspaces. Todo en una transacción: si es la única
  dueña de alguno, responde `last_owner` y no cambia nada.
- **Workspace** (`DELETE /v1/workspaces/:id`): se lleva proyectos, análisis, conexiones, miembros,
  invitaciones y tokens. Las personas conservan su cuenta.
- Las dos exigen una sesión de menos de 10 minutos. El nombre (o el correo) que hay que escribir lo comprueba
  la web: evita un despiste, no es una barrera de seguridad.
- La base permite volver atrás unos días, así que una copia puede durar ahí hasta 7. La app de GitHub la
  desinstala su dueño en GitHub.

## Consecuencias

- El Worker deja de ser solo de assets ([ADR-026](026-deploy-visor.md)). El job de deploy lo empaqueta con
  wrangler; sigue sin instalar dependencias del monorepo.
- La subida con `infra-map push` usa `https://app.mapavivo.com/api`.
- Hasta comprar el dominio y activar la nube, lo publicado no cambia.
