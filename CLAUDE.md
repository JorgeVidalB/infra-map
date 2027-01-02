# Infra Map — instrucciones para Claude

SaaS que mapea la infraestructura de un repo: una CLI analiza el código y genera un `graph.json`, y
un visor web lo muestra por niveles (estilo C4). Objetivo (2026-12-17): la herramienta para crear,
editar, mantener y entregar muchos productos SaaS de clientes, también para quien no programa. Más adelante, también apps
mobile (objetivo futuro, 2026-12-18; no se aplica todavía).
Estrategia: análisis confiable → reporte simple → editar por PR → crear desde cero; primero el
servicio de consultora, sin gasto en nube hasta tener clientes. **Funciones congeladas desde el 2026-12-31:** solo se
corrigen errores que salgan con proyectos reales, hasta que Jorge diga otra cosa. Repo público JorgeVidalB/infra-map, licencia
FSL-1.1-MIT. Trabaja solo en este repo; no apliques convenciones de otros proyectos.

## Cómo responder

- Siempre en español y de forma concisa.
- **Regla de tokens (2026-12-17):** gasta solo los tokens necesarios. Lee solo los archivos y las
  secciones que pide la tarea; no vuelques archivos enteros ni salidas largas; agrupa comandos;
  respuestas cortas; abre un chat nuevo (con `CONTEXTO.local.md`) cuando uno se alarga.
- Para cada decisión, presenta opciones con pros y contras y una recomendación clara (✅).
- Prioridades: máxima seguridad, escalabilidad y código fácil de entender.
- Antes de implementar una tarea, propón su diseño (decisiones numeradas, por ejemplo B1–B7) y
  espera la aprobación.

## Empieza así (cada sesión)

1. Lee:
   - `docs/bitacora.md` (las tres primeras entradas: estado, pendientes y siguiente trabajo);
   - `docs/roadmap.md` (la fase en curso y la siguiente);
   - `docs/decisiones/README.md` (índice de ADRs; el siguiente número es el último + 1);
   - `docs/analisis-inicial.md` (contexto del producto);
   - `CONTEXTO.local.md` (raíz, solo local, en `.git/info/exclude`) si existe;
   - los traspasos `.tools/prompts/traspaso-*.md` si existen.
2. Comprueba el estado con `git status`, `gh pr list` y `gh run list --branch develop --limit 3`.
3. Resume en un párrafo dónde estamos y pregunta qué hacemos, con una recomendación.

El estado (commit de `develop` y de `main`, número de tests, tamaño del bundle, URLs publicadas) vive en la
bitácora y en `docs/guias/deploy.md`, no aquí.

## Estructura (monorepo pnpm + Turborepo)

- `apps/analyzer`: CLI `infra-map analyze`, `validate` y `push` (sube el grafo a la API; token
  solo desde `INFRA_MAP_TOKEN`, sin redirecciones; `analyze` nunca usa la red).
  - Detectores: package.json (catálogo de stack-analyser), monorepo, docker-compose, Python,
    Django, Go (`go.mod`, ADR-039), PHP, Ruby y Rust (ADR-044) y Java, Kotlin y C# (ADR-045). Un detector nuevo va en
    `DEFAULT_DETECTORS`; un lenguaje con manifiesto de dependencias, como `ManifestSpec` en
    `detect/manifests.ts` con su lector en `manifest/` y su ecosistema en `DependencyEcosystem`.
    El XML se lee solo con `manifest/xml.ts` (sin DTD ni entidades).
  - Lentes (`src/core/lens/`, ADR-028): corren tras los detectores con los nodos ensamblados; una
    nueva va en `DEFAULT_LENSES`. La de huellas (ADR-040) crea los nodos de servicio del nivel 1;
    de las variables de entorno solo lee el nombre y nunca abre un `.env` con valores. La de seguridad
    sigue una clave hasta su constante con `security/keys.ts`, y a otro archivo con `imported-keys.ts`; las de
    Spring, en `spring.ts` (ADR-067). Código con tree-sitter en WASM: `src/core/code/parser.ts` es el
    único sitio que importa `web-tree-sitter` (ADR-027); reglas como datos en `rules.ts`. Un
    lenguaje con gramática va en el registro `src/core/code/languages.ts` (ADR-046).
  - `src/worker/` (ADR-056): el proceso de un análisis en segundo plano: descarga con su propio lector de
    `tar`, analiza y sube el mapa. Es lo único de aquí que descarga código.
  - Override del usuario con `.infra-map.yaml`.
  - Cobertura (`src/core/report/`, ADR-038): tras el ensamblado, qué no se entendió (lenguajes por
    tabla, manifiestos sin leer, archivos saltados). Un lenguaje o manifiesto nuevo actualiza
    `languages.ts`. La carpeta no puede llamarse `coverage/` (la ignoran git y `RepoReader`).
  - Fixtures con repos reales; se regeneran con `pnpm --filter @infra-map/analyzer real-repos`.
  - Ejemplo web: `… web-example` (descarta el cambio si solo cambia `generatedAt`).
- `apps/web`: React 19 + Vite + Tailwind + React Flow + ELK en un Web Worker.
  - `src/worker/`: el servicio del grafo (protocolo con ids de petición, `parseRequest`,
    `isTrustedOrigin`).
  - `src/graph/`: lógica pura que corre en el worker (vistas, layout, detalle, barra lateral,
    resumen, informe). El informe (ADR-047) toma los textos de `graph-schema/src/report-cards.ts`, y lo que dice de la revisión, de `review.ts` (ADR-067); una regla nueva
    que avise va en `graph-schema/src/alert-rules.ts` y necesita su ficha y su nivel (`problems.ts`), o no compila.
  - `src/graph-view/`: el único sitio donde se usa React Flow.
  - `src/api/`: la API en el mismo origen, `/api` (ADR-053, L8): `http.ts` (peticiones con la
    cookie), `parse.ts` (toda respuesta se comprueba), `client.ts` (sesión y acciones) y
    `passkeys.ts` (llaves con la API del navegador). Sin API detrás, la web es solo el visor.
  - `src/components/`: `ReportView`, `ViewHeader`, `DetailPanel`, `Sidebar`, `Welcome` (la bienvenida, sin sesión); piezas
    comunes en `ui.tsx`. `src/screens/`: entrar, invitación, recuperar, cuenta, equipo y
    repositorios de GitHub y `WorkspacesScreen` (los clientes, ADR-065).
    `ReviewsScreen` prepara el informe de revisión (ADR-068) y `components/ReviewSheet.tsx` lo pinta; el borrador se guarda en `review-draft.ts`.
    La letra y sus tamaños están en `index.css` (ADR-073): usa `text-sm`, `text-base`…, nunca un tamaño suelto.
    `ThemeToggle` cambia el tema (claro u oscuro); un color nuevo va en `index.css` con `light-dark()`, y `public/theme.js` aplica lo elegido al cargar.
    `DeliveriesScreen` prepara e imprime las entregas; el informe es `components/DeliveryReport.tsx`. `HandoverPanel` es la lista del traspaso.
  - `src/screens/proposals.tsx`: corregir el mapa (ADR-060); los cambios sin proponer viven solo en la
    pantalla. `App.tsx` recibe qué pintar en `remote.editor`. `fixes.tsx` (ADR-061) arregla los problemas del
    informe; qué cambia y qué probar está en `graph-schema/src/report-cards.ts`. `pieces.tsx` (ADR-062) añade piezas nuevas.
    `NewProjectScreen.tsx` (ADR-063) crea un proyecto desde cero; lo elegido espera en `sessionStorage`.
    `tasks.tsx` (ADR-064) son las tareas de un proyecto: entran en `App.tsx` por `remote.tasks`. Las piezas que se pueden
    elegir las prepara el worker (`graph/map-nodes.ts`). El paso de tarea a cambio está en `task-change.tsx`, y la
    salud de la lista de proyectos, en `health.tsx` y `graph/health.ts`. `changes.tsx` es el historial (ADR-066): entra
    por `remote.history`; con un mapa anterior abierto no se pasa nada que edite. `comparison.tsx` compara dos, con un
    worker propio y los textos de `graph/comparison.ts`.
  - `src/screens/HomeScreen.tsx`: el dashboard, lo primero que se ve con sesión (ADR-072): entra en `App.tsx` por `renderHome`;
    lo que enseña lo junta `home-data.ts` con las rutas que ya hay. En los textos, un workspace es un «cliente».
    `SessionFrame.tsx` es el marco de todas las pantallas (ADR-074): la barra de arriba y el menú con sesión, y la cabecera sin ella, sobre `components/Frame.tsx`; en
    `App.tsx` entra por `renderFrame`. Los accesos rápidos del menú están en `shortcuts.tsx`; lo que se abre desde otra pantalla espera en `navigation/open-request.ts`.
    Toda pantalla empieza con `PageHeader` (título, de qué trata y acciones) y usa `PAGE_WIDTH`, `PAGE_PADDING` y `Panel`, de `components/ui.tsx`.
    Una tabla o lista de filas va dentro de `components/Rows.tsx`: enseña cinco y el resto con scroll.
  - `src/screens/summary.tsx`: el resumen, lo primero que se ve de un proyecto (ADR-069): entra por `remote.renderSummary`,
    solo lectura; qué es el proyecto lo prepara el worker (`graph/overview.ts`).
  - `src/router.tsx`: TanStack Router con rutas en código; solo elige la pantalla.
  - `src/navigation/url.ts`: `?ejemplo=&vista=&nodo=&lente=&pantalla=&version=&desde=&hasta=` con la History API, todo validado.
  - Estado en `useState` dentro de `App.tsx`.
- `apps/edge`: el Worker de Cloudflare que sirve la web y reenvía `/api` con una clave (ADR-058). Sin
  dependencias; su entrada solo exporta el handler.
- `apps/api`: Fastify + Drizzle + Postgres (ADR-032, ADR-033), sin CORS; `/health` sin base y `/ready` con ella; `Dockerfile` desde la raíz (ADR-035).
  - `buildApp` en `src/app.ts` (tests con `app.inject`); rutas en `src/routes/v1.ts` bajo
    `/v1/workspaces/:workspaceId`; dominio sin Fastify en `src/domain/`; repositorios en `src/db/`,
    que exigen `workspaceId`.
  - RLS en todas las tablas (ADR-053): toda consulta pasa por `withScope` (`src/db/scope.ts`); una
    tabla nueva necesita su política y su fila en `rls.test.ts`. La API se conecta como
    `infra_map_app`, nunca como dueño.
  - Login propio con llaves de acceso (ADR-054): `src/auth/webauthn.ts` es el único sitio que
    importa `@simplewebauthn/server`; cookies `__Host-` en `src/auth/cookies.ts`; rutas en
    `src/routes/auth.ts` y `passkeys.ts`. Un cambio con cookie exige `requireSameOrigin`; cambiar
    llaves o códigos, además, una sesión de menos de 10 minutos.
    Lo de una persona sin workspace, en `routes/workspaces.ts` (`/v1/me/workspaces`, ADR-065).
    Permisos por rol en `src/routes/identity.ts`; lo que solo hace un dueño, en `manage.ts`.
  - Cola de análisis (ADR-056): `src/db/jobs.ts` (tabla `analysis_job`), `src/jobs/dispatcher.ts` (reparto)
    y `src/jobs/launcher.ts` (un proceso por análisis, sin entorno ni acceso a claves).
    En la nube, `src/jobs/cloud-launcher.ts` arranca un Cloud Run Job y `src/google/identity.ts`, el único
    sitio que importa `jose`, comprueba su identidad (ADR-058). Allí no hay
    temporizadores: `cloud-dispatcher.ts` y `src/routes/tasks.ts`, que llaman Cloud Tasks y Cloud Scheduler.
    `src/jobs/refresher.ts` busca código nuevo y `src/routes/webhook.ts` recibe los avisos de GitHub (ADR-057).
  - GitHub (ADR-055): `src/github/` es el único sitio que habla con GitHub; el permiso de una
    persona se usa una vez y se anula, nunca se guarda. El `installation_id` de una URL no se lee.
  - Comprobaciones de GitHub Actions (ADR-059): `src/github/checks.ts`, con un permiso aparte del que
    lee el código; se guardan en `repository_checks`, nunca en el mapa.
  - Escribir en GitHub: solo con otra app (`GITHUB_EDITOR_*`) y solo en una rama nueva `infra-map/…`, que crea
    `src/github/pulls.ts`. Única excepción: `starter.ts` llena un repositorio vacío (ADR-063). `proposals.ts` cambia `.infra-map.yaml` (ADR-060), `fixes.ts` arregla avisos (ADR-061) y
    `pieces.ts` añade piezas nuevas (ADR-062).
    El arreglo lo calcula el proceso aislado; `src/jobs/fixes.ts` aplica solo cambios de la lista cerrada de
    `packages/override/src/patches.ts`.
  - Tareas de un proyecto (ADR-064): `src/routes/project-tasks.ts` y `src/db/project-tasks.ts`, solo para personas;
    el PR que resuelve cada una, en `src/db/task-pulls.ts`; su texto nunca va a GitHub. `src/routes/tasks.ts` es otra cosa: lo que llama Cloud Tasks.
  - Entregas (ADR-065): `src/routes/deliveries.ts` y `src/db/deliveries.ts`, solo para personas; qué dice del mapa, en
    `src/domain/delivery.ts`; qué cambió desde otra, en `delivery-changes.ts`. Su lista única de problemas, con los hallazgos de la última revisión cerrada y sin los descartados, sale de `delivery-review.ts` (ADR-070). Una entrega guardada no cambia nunca, tampoco sus textos (ADR-067).
  - Informe de revisión (ADR-068): `src/routes/reviews.ts` y `src/db/reviews.ts`, solo para personas; qué toma del mapa, en
    `src/domain/review.ts`. Lo arma `graph-schema/src/review-report.ts`, igual para la API y la vista previa.
  - Traspaso (ADR-065): `src/routes/handover.ts` y `src/db/handover.ts` apuntan qué pasos y cuentas están pasados; no
    transfieren nada ni guardan claves.
  - Tokens `im_…` por workspace (solo su SHA-256 en la base), creados por un dueño o con `admin`; un recurso de
    otro workspace responde 404.
  - Esquema en `src/db/schema.ts`, migraciones SQL en `drizzle/` (`db:generate`; `db:migrate`
    aparte, nunca al arrancar). Tras cambiar rutas, `openapi` (un test lo comprueba).
  - Tests con PGlite; el job `api-postgres` los repite contra Postgres.
- `packages/graph-schema`: contrato `graph.json` (TypeBox), validador y constantes
  (`ROOT_VIEW_ID`, `ID_PATTERN`). El id `root` está reservado. `problems.ts` decide los problemas y la luz de un
  grafo, para el informe de la web y la salud de la lista, que calcula la API (`src/db/health.ts`). `compare.ts` compara
  dos mapas (ADR-066); la API guarda las cuentas al insertar cada uno (`src/db/analyses.ts`).
  `scope.ts` dice qué se buscó según las reglas guardadas en el mapa (ADR-070): si una regla existente encuentra más casos, sube
  su número en `RULE_REVISIONS` (`alert-rules.ts`). `databases.ts` decide qué bases de datos hay, para el Resumen y la entrega.
- `packages/override`: lee y cambia `.infra-map.yaml` (ADR-060), y guarda lo que comparten el analizador y
  la API: `secrets.ts`, `yaml.ts` (lectura con límites) y `version.ts`. `edit.ts` cambia el texto en su
  sitio y comprueba el resultado volviéndolo a leer.
- `packages/templates`: plantillas de las piezas que se añaden desde el mapa (ADR-062). Cada una es un proyecto
  real en `templates/`, fuera del monorepo; tras cambiarlas, `pnpm --filter @infra-map/templates generate`. Las
  prueba el workflow `templates.yml`. Una nueva va también en `TEMPLATE_IDS` y en `templates.test.ts` del analizador.
- `.github/deploy/`: wrangler con su propio `package.json`, lockfile, `pnpm-workspace.yaml` y
  `.npmrc`, fuera del monorepo; `wrangler.jsonc` (assets con SPA y el script de `apps/edge`).
- `.github/workflows/ci.yml`: `check` (formato, lint, tipos, tests y build; sube el artefacto
  `web-dist`), `audit`, `api-postgres`, `secrets` (gitleaks) y `deploy`, que publica ese artefacto sin construir ni
  ejecutar código. `codeql.yml` aparte.
- Documentación: `docs/roadmap.md`, `docs/bitacora.md`, `docs/decisiones/` (ADRs),
  `docs/guias/`, `docs/contrato-graph.md`.

## Pide permiso antes de

- fusionar PRs;
- crear o publicar cualquier cosa en GitHub (PRs, tags, releases, Environments, secretos) o en
  Cloudflare;
- cualquier push forzado (incluido `--force-with-lease`; para poner una rama al día usa
  `gh pr update-branch <n>`);
- aprobar scripts de instalación o añadir dependencias;
- lanzar o relanzar workflows;
- cualquier acción difícil de deshacer.

Subir ramas nuevas `feat|fix|docs|chore/*` y commits sin forzar no necesita permiso. Pregunta
siempre en un párrafo final propio, nombrando cada acción y su objetivo.

## Flujo de PR

1. Pide permiso.
2. Crea el PR contra `develop` (contra `main` solo el de cierre de fase o una urgencia) con la
   plantilla `.github/pull_request_template.md`.
3. `gh pr checks <n> --watch`.
4. Comprueba que `gh pr view <n> --json mergeStateStatus` sea `CLEAN`.
5. Revisa las alertas de CodeQL en las dos refs:
   `gh api "repos/JorgeVidalB/infra-map/code-scanning/alerts?ref=refs/pull/<n>/head&state=open"`
   y lo mismo con `/merge`. Si sale `BLOCKED` con la CI en verde, busca un hilo de revisión de
   CodeQL sin resolver (GraphQL `reviewThreads`).
6. Pide permiso para fusionar con squash (`develop → main`: con merge commit).

## Seguridad (ADR-009)

Todo dato externo es no confiable. Nunca copies código de repos privados de Jorge o de sus
clientes al repo público (ni en fixtures, ejemplos ni issues): usa fixtures sintéticos.

- **Analizador:** no ejecuta código del repo ni `git`; todo acceso a disco pasa por `RepoReader`;
  ningún valor libre llega al grafo sin un formato estricto; los errores del parser no se propagan.
- **Web:** el texto del grafo se pinta siempre como texto (nunca `dangerouslySetInnerHTML`); los
  enlaces pasan por `safeUrl` (solo http y https); los errores no citan el contenido; la CSP
  (`apps/web/public/_headers`) es estricta; los workers validan el origen y la forma de cada
  mensaje; la URL y `history.state` son entrada no confiable; la sesión va solo en su cookie `HttpOnly`, y ningún
  secreto va a la query ni al almacenamiento del navegador (los enlaces lo llevan tras `#`).

## Arquitectura web (ADR-022)

- El worker es el dueño del grafo; al hilo principal solo llegan `GraphInfo` y `LaidOutView` (más
  `NodeDetail` cuando se pide). Un grafo de la API lo descarga ese mismo worker (ADR-053, L8).
- El hilo principal solo importa valores de `@infra-map/graph-schema/constants`, `/problems`, `/alert-rules`, `/report-cards`, `/review`, `/review-report`, `/scope` y `/compare`: ninguno trae el validador.
- Aristas rectas y nodos de tamaño fijo.

## Deploy (ADR-020 y ADR-026)

- No actives facturación ni recursos de pago sin que Jorge lo pida.
- Nunca uses `pull_request_target`; sin previews para forks ni Dependabot.
- Cada Environment (`preview`, `dev`, `production`) tiene su `CLOUDFLARE_API_TOKEN` y
  `CLOUDFLARE_ACCOUNT_ID`; los tokens solo tienen _Workers Scripts: Edit_ y caducan el 14-jun-2027.
- Nunca pidas, leas ni muestres valores de tokens; comprueba solo nombres
  (`gh secret list --env <e>`).
- Los pasos en consolas web (Cloudflare, ajustes de GitHub) los hace otro Claude con navegador a
  partir de un prompt que escribes tú, con reglas de seguridad y un formato de respuesta sin
  secretos. El Claude con navegador lee el repo (`Desktop/infra-map`) y deja traspasos en
  `.tools/prompts/traspaso-*.md`; léelos al empezar la sesión si existen. Si un token nuevo falla con `9109`, puede ser que su `not_before` aún no haya llegado.
- `develop` se publica en `dev`; producción, con un tag `v*` en `main` y la aprobación manual del
  Environment `production`.
- Para actualizar wrangler: versión exacta en `.github/deploy/package.json` y
  `corepack pnpm install --lockfile-only --ignore-scripts` en esa carpeta.
- Para actualizar elkjs: `cp node_modules/elkjs/LICENSE.md apps/web/public/licenses/elkjs.txt`.
- **API (ADR-035):** Cloud Run en `europe-west3`, un proyecto de GCP por entorno; GitHub entra con
  OIDC (Workload Identity Federation), sin claves ni secretos de GCP en GitHub. Las URLs de la
  base viven solo en Secret Manager. Las migraciones corren en el job `infra-map-migrate` con el
  rol dueño; la API usa `infra_map_app` (sin DDL). Imagen distroless fijada por digest y
  desplegada por digest; Trivy en cada PR. Se activa con `API_DEPLOY=true` ([guía](docs/guias/deploy-api.md)).

## Git

- Ramas (ADR-043): cada tarea sale de `develop` y vuelve a `develop` por PR con squash; `develop`
  se despliega en `dev`. Al cerrar una fase o subfase (o una urgencia), PR `develop → main` con
  merge commit y tag `vX.Y.Z` en `main`. Urgencias: `fix/*` desde `main` y luego `main → develop`.
- `main` y `develop` protegidas; `develop` es la rama por defecto.
- Conventional Commits con el **asunto en minúscula** (commitlint rechaza "ADR-…"); líneas del
  cuerpo de 100 caracteres como máximo; revisa `git log -1` después de cada commit.
- `pnpm check` completo antes de cada commit.
- Commits separados para dependencias, contrato, código, CI y documentación.
- Los commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; los PR, con
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- No añadas excepciones a gitleaks.
- `codeql-action`: `init` y `analyze` siempre en la misma versión (Dependabot los agrupa).

## Contrato

Sigue semver; en `0.x`, un límite más estricto sube la versión menor. Al cambiarlo, regenera los
ejemplos y las instantáneas de los repos reales.

## Entorno

- Siempre `COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack pnpm …`.
- Push por SSH (el token de `gh` no tiene el scope `workflow`); no cambies el email de git.
- En macOS no hay `timeout`: usa `(npx --no-install vitest run … & pid=$!; sleep N; kill $pid)`.
- El grep del sistema es ugrep; `sed -i ''` es BSD, así que para reemplazos usa Python.
- El `~/.npmrc` global apunta a un registro privado: cada workspace de pnpm necesita su `.npmrc`
  con `registry=https://registry.npmjs.org/`.

## Convenciones de código

- **oxlint:** `toSorted`; funciones auxiliares que no capturan nada, fuera del ámbito (también en
  los tests); sin spread dentro de `map`; sin `await` en bucles; `expect` con un solo argumento;
  sin `expect` condicionales; `no-shadow`, `react/no-danger`, `set-state-in-effect`,
  `no-array-index-key`; `vi.fn<Tipo>`.
- **TypeScript:** con `exactOptionalPropertyTypes`, usa `x?: T | undefined` o un spread
  condicional.

## Comprobación en navegador

Chrome headless por CDP contra `vite preview` (sirve la CSP de producción), o contra las URLs de
dev y producción. Mira la consola, las violaciones de CSP, los temas claro y oscuro y 800 px de
ancho.

## Archivos temporales

Van en `.tools/` y se borran por nombre explícito (nada de `rm -rf .tools/*`); `.tools/bin` no se
toca.

## Documentación

- **ADRs:** nunca se borran; se sustituyen o se les añade una nota con fecha; cada uno va al
  índice. Si una opción aprobada resulta insegura o no funciona, cámbiala, documéntalo en el ADR y
  en la bitácora, y avisa al usuario.
- **Roadmap y bitácora:** marca `[x]` con la fecha al cerrar una tarea; al final de cada sesión,
  entrada nueva arriba en la bitácora (estado al cerrar y pendientes) más un prompt de traspaso.
  Si cambia una regla de este archivo, actualízalo en el mismo PR.
- **`CONTEXTO.local.md`:** al cerrar cada sesión, actualiza su Estado, su Siguiente paso y una
  línea del Registro. Nunca lo añadas a git.

## Decisiones de la fase 7

Login propio con llaves de acceso, sin terceros (ADR-053 y ADR-054; hecho en local, sin publicar), cola en Postgres con un contenedor por análisis
(ADR-050), GitHub App de solo lectura (ADR-051) y Cloud Run, Neon y Cloudflare (ADR-052). Se
programan y prueban en local; contratar o activar cualquier servicio pide permiso.

## Decisiones diferidas (no las tomes tú)

LLM: fuera del analizador hasta su propio ADR (el análisis de código es AST con tree-sitter,
ADR-027). Prepara las opciones con pros, contras, coste, privacidad del código y seguridad, y deja
decidir al usuario.
