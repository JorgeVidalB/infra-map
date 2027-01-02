# Infra Map — Roadmap

> Plan de trabajo incremental. Cada fase termina en algo que funciona y se puede mostrar.
> Creado: 2026-12-04. Se actualiza al cerrar cada tarea (marcar `[x]` y anotar fecha).
> Contexto del producto: [analisis-inicial.md](analisis-inicial.md).

## Cómo se usa este documento

- **Una tarea = una sesión de trabajo corta** (1–3 h). Si una tarea no cabe, se parte.
- Al cerrar una tarea: marcarla aquí, agregar una entrada en la [bitácora](bitacora.md) y, si se tomó una decisión, escribir su ADR en [decisiones/](decisiones/).
- Al cerrar una fase: escribir una retrospectiva corta al final de la fase (qué salió, qué cambió del plan).
- El roadmap puede cambiar; si cambia, se explica en la bitácora en vez de borrar lo anterior.

## Vista general

| Fase | Nombre                      | Resultado al terminar                                                                | Estado           |
| ---- | --------------------------- | ------------------------------------------------------------------------------------ | ---------------- |
| 0    | Decisiones técnicas         | Stack definido y documentado en ADRs                                                 | ✅ 2026-12-04    |
| 1    | Monorepo y esqueletos       | Monorepo con analyzer, web y contrato; lint, tests, CI y seguridad base en verde     | ✅ 2026-12-04    |
| 2    | Contrato `graph.json`       | Esquema validable + ejemplo real                                                     | ✅ 2026-12-04    |
| 3    | CLI analizadora (MVP)       | `infra-map analyze ./repo` genera un grafo de repos reales                           | ✅ 2026-12-11    |
| 4    | Visor web                   | Web que carga un `graph.json` con zoom por niveles, publicada                        | ✅ 2026-12-14    |
| 5    | Lentes                      | Seguridad, comunicación, datos y despliegue sobre el grafo, con selector en el visor | ✅ 2026-12-16    |
| 6    | API y base de datos         | Proyectos guardados; la CLI sube su grafo (`infra-map push`)                         | — (6.5 en pausa) |
| 6A   | Análisis confiable          | Cualquier tecnología, y lo que no se entiende se dice (cobertura)                    | —                |
| 6B   | Reporte en lenguaje simple  | Semáforo por proyecto que entiende quien no programa                                 | —                |
| 7    | SaaS                        | Login, GitHub App, análisis automático en worker, deploy                             | —                |
| 8    | Historial y diffs           | Comparar dos análisis del mismo repo                                                 | —                |
| 9    | Administración de proyectos | Tareas y responsables ligados a nodos                                                | —                |
| 11   | Editar desde el visor       | Cambios de pantallas, endpoints, tablas o servicios, siempre como PR                 | Después          |
| 12   | Fallas y pedidos            | Hallazgos y pedidos del cliente convertidos en tareas y PRs; panel de salud          | Después          |
| 13   | Fábrica y entrega           | Workspace por cliente, plantillas, informe de entrega y transferencia                | Después          |
| 10   | Crear desde cero            | Blueprints de stacks aprobados y asistente que genera el repo                        | En curso         |

> **Nuevo alcance (2026-12-17):** Infra Map pasa a ser la herramienta para crear, editar, mantener y entregar muchos productos SaaS de clientes. Orden acordado: análisis confiable (6A) → reporte simple (6B) → editar por PR (11) → crear desde cero (10) al final. Los fallos en proyectos reales mandan sobre el orden. Las fases 7–9 siguen sin cambios; las 10–13 van después, en el orden de la tabla. Ver [ADR-036](decisiones/036-cobertura-multilenguaje.md) y [ADR-037](decisiones/037-generacion-edicion-codigo.md).

> **Objetivo futuro (2026-12-18):** también apps mobile. No se aplica todavía y no cambia el orden: se considera al llegar a las fases afectadas (ver "Mobile" al final).

Hito clave: **al cerrar la fase 3 se valida la idea**. Si el grafo que sale de repos reales no es útil, se ajusta el enfoque antes de invertir en web y back.

---

## Fase 0 — Decisiones técnicas

Objetivo: elegir el software de cada capa y dejar el porqué por escrito. Solo se decide lo que hace falta para las fases 1–4; lo demás queda en "decisiones diferidas" con la fase en la que toca.

### Tareas

- [x] 0.1 Preparar la documentación: `roadmap.md`, `bitacora.md`, `decisiones/` con plantilla. _(2026-12-04)_
- [x] 0.2 ADR-001 Estructura de repositorios → monorepo pnpm ([ADR-001](decisiones/001-estructura-repositorios.md)) _(2026-12-04)_
- [x] 0.3 ADR-002 Frontend → React + Vite + React Flow + ELK en worker ([ADR-002](decisiones/002-frontend.md)) _(2026-12-04)_
- [x] 0.4 ADR-003 Analizador → Node + TS, core + CLI ([ADR-003](decisiones/003-analizador.md)) _(2026-12-04)_
- [x] 0.5 ADR-004 Backend / API → Fastify + TS ([ADR-004](decisiones/004-backend-api.md)) _(2026-12-04)_
- [x] 0.6 ADR-005 Base de datos → PostgreSQL + Drizzle ([ADR-005](decisiones/005-base-de-datos.md)) _(2026-12-04)_
- [x] 0.7 ADR-006 Nube y hosting → Cloudflare Pages, API en Docker, Neon ([ADR-006](decisiones/006-nube-hosting.md)) _(2026-12-04)_
- [x] 0.8 ADR-007 Contrato `graph.json` → TypeBox ([ADR-007](decisiones/007-contrato-graph-json.md)) _(2026-12-04)_
- [x] 0.9 ADR-008 Herramientas comunes → pnpm + Turborepo, oxlint/oxfmt, Vitest, Playwright ([ADR-008](decisiones/008-herramientas-comunes.md)) _(2026-12-04)_
- [x] 0.10 Nombre provisional: **Infra Map**; repo `infra-map`; paquetes `@infra-map/*` _(2026-12-04)_
- [x] 0.11 ADR-009 Línea base de seguridad ([ADR-009](decisiones/009-linea-base-seguridad.md)) _(2026-12-04, agregada en la sesión)_
- [x] 0.12 ADR-010 Visibilidad y licencia → público con FSL-1.1-MIT ([ADR-010](decisiones/010-visibilidad-licencia.md)) _(2026-12-04, agregada en la sesión)_

### Stack decidido

> Tabla original "Propuesta inicial" actualizada con lo aceptado en los ADRs.

| Capa          | Propuesta                                                                                                                                      | Por qué                                                                                                                                       | Alternativa a considerar                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Repos         | ✅ Monorepo pnpm: `apps/analyzer`, `apps/web`, `apps/api` (fase 6), `packages/graph-schema`                                                    | Agilidad: el contrato se consume vía `workspace:*`, un PR toca contrato + CLI + web. Ver [ADR-001](decisiones/001-estructura-repositorios.md) | Multi-repo (descartado)                    |
| Frontend      | ✅ React + TS + Vite + Tailwind + React Flow + ELK.js (Web Worker), Zustand, TanStack Query/Router, Motion, shadcn/ui                          | UI gráfica e interactiva sin bloquear el hilo principal. [ADR-002](decisiones/002-frontend.md)                                                | Cytoscape / Sigma (WebGL) si hiciera falta |
| Analizador    | ✅ Node + TS: core puro + CLI `commander`; `stack-analyser` tras adaptador                                                                     | El worker de la fase 7 reutiliza el core. [ADR-003](decisiones/003-analizador.md)                                                             | Python (descartado)                        |
| API           | ✅ Fastify + TS                                                                                                                                | Un solo lenguaje en el monorepo; validación JSON Schema nativa. Ver [ADR-004](decisiones/004-backend-api.md)                                  | Django + DRF, FastAPI (descartados)        |
| Base de datos | ✅ PostgreSQL + Drizzle; snapshot del grafo en JSONB                                                                                           | Lectura en una consulta; `workspace_id` en todo. [ADR-005](decisiones/005-base-de-datos.md)                                                   | Prisma, MongoDB, Neo4j (descartados)       |
| Cola / worker | ✅ Tabla en Postgres y un Cloud Run Job por análisis                                                                                           | Aísla a cada cliente y no cuesta nada sin trabajo. [ADR-050](decisiones/050-cola-worker.md)                                                   | Cloud Tasks, pg-boss, BullMQ (descartados) |
| Nube          | ✅ Cloudflare Workers (web), Cloud Run (API y análisis), Neon (Postgres); en pausa hasta tener clientes                                        | Escala a cero y ya está programado. [ADR-052](decisiones/052-nube-definitiva.md)                                                              | AWS (descartado por coste fijo)            |
| Contrato      | ✅ TypeBox (JSON Schema + tipos TS) con `schemaVersion`                                                                                        | Una definición para analizador, web y API. [ADR-007](decisiones/007-contrato-graph-json.md)                                                   | Zod, JSON Schema a mano                    |
| Herramientas  | ✅ pnpm + Turborepo, TS estricto, oxlint + oxfmt, Vitest, Playwright, GitHub Actions, Conventional Commits (lefthook + commitlint), Dependabot | Rápidas y escalan con el repo. [ADR-008](decisiones/008-herramientas-comunes.md)                                                              | Biome                                      |
| Seguridad     | ✅ Repo analizado = entrada no confiable; sin secretos en `graph.json`; cadena de suministro y CI endurecidas                                  | [ADR-009](decisiones/009-linea-base-seguridad.md)                                                                                             | —                                          |

### Decisiones diferidas

| Decisión                                                  | Se toma en                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------- |
| Análisis de código: AST por lenguaje vs heurísticas + LLM | Fase 5                                                         |
| Autenticación de usuarios                                 | ✅ [ADR-049](decisiones/049-autenticacion.md)                  |
| Cola y worker                                             | ✅ [ADR-050](decisiones/050-cola-worker.md)                    |
| GitHub App: permisos y webhooks                           | ✅ [ADR-051](decisiones/051-github-app.md)                     |
| Uso de LLM (proveedor, costo, dónde se ejecuta)           | Fase 5 o posterior                                             |
| Nombre definitivo del producto                            | ✅ Mapavivo ([ADR-058](decisiones/058-publicar-en-la-nube.md)) |

### Retrospectiva (2026-12-04)

- **Salió:** stack completo decidido en una sesión, 9 ADRs aceptados.
- **Cambió del plan:** se volvió al monorepo (ADR-001) tras proponer multi-repo; la API pasó de Django a Fastify (ADR-004) para tener un solo lenguaje; el contrato pasó de JSON Schema a mano a TypeBox (ADR-007); se agregó un ADR de seguridad (009) no previsto.
- **Riesgo abierto:** `stack-analyser` sin publicar en npm desde 2023; se mitiga con un adaptador (ADR-003). _(Corrección 2026-12-04: sí publica, última versión 2026-01-18; ver [ADR-013](decisiones/013-integracion-stack-analyser.md).)_

---

## Fase 1 — Monorepo y esqueletos

> Replanteada el 2026-12-04 tras [ADR-001](decisiones/001-estructura-repositorios.md): un monorepo en lugar de 3–4 repos. Ver [bitácora](bitacora.md).

Objetivo: el monorepo existe, cada app compila, corre un test vacío y tiene CI en verde. Sin funcionalidad todavía.

### Tareas

- [x] 1.1 Convertir `~/Desktop/infra-map` en el repo `infra-map` (se queda en el escritorio): `git init`, README, licencia FSL-1.1-MIT ([ADR-010](decisiones/010-visibilidad-licencia.md)), repo **público**, `pnpm-workspace.yaml` y configuración raíz (TS, lint, formato, tests según ADR-008). Subir a GitHub. _(2026-12-04)_
- [x] 1.2 `apps/analyzer`: Node + TS, `cli.ts` que imprime la versión, un test. _(2026-12-04)_
- [x] 1.3 `apps/web`: Vite + React + TS + Tailwind, página en blanco, un test. _(2026-12-04)_
- [x] 1.4 `packages/graph-schema`: paquete vacío que analyzer y web importan vía `workspace:*`. _(2026-12-04)_
- [x] 1.5 CI: un workflow con `turbo --affected` (cambió respecto a "un workflow por app", ver ADR-008). Plantillas: `.gitignore`, `.editorconfig`, plantilla de PR, `CONTRIBUTING.md` corto (ramas `feat/*`, commits convencionales). _(2026-12-04)_
- [x] 1.6 Guía de arranque local: `docs/guias/arranque-local.md` (instalar y levantar cada app). _(2026-12-04)_
- [x] 1.7 Seguridad base ([ADR-009](decisiones/009-linea-base-seguridad.md)): `SECURITY.md`, `.env.example`, lockfile congelado, `allowBuilds`/`strictDepBuilds` y `minimumReleaseAge`, gitleaks (hook + CI), `permissions` mínimos y acciones fijadas por SHA, Dependabot, `pnpm audit`, CodeQL, secret scanning con push protection, `main` protegida (si el repo es privado: gitleaks + Semgrep CE, ver ADR-009). _(2026-12-04)_

Criterio de cierre: el repo en GitHub, CI en verde por app (lint, tipos, tests, audit, CodeQL), `main` protegida y un README que dice qué es y cómo correrlo. `apps/api` se crea en la fase 6.

### Retrospectiva (2026-12-04)

- **Salió:** repo público [JorgeVidalB/infra-map](https://github.com/JorgeVidalB/infra-map) con CI, CodeQL, gitleaks y auditoría en verde desde el primer push; `main` protegida.
- **Cambió del plan:** un monorepo en lugar de 3–4 repos (ADR-001); CI única con `turbo --affected` (ADR-008); claves de pnpm 12 (`allowBuilds`) en ADR-009.
- **Aprendido:** el `pnpm` global (10.0) se colgaba con el proyecto fijado a pnpm 12 → los hooks usan `node_modules/.bin`. El token de `gh` no tiene scope `workflow` → el push se hace por SSH.

---

## Fase 2 — Contrato `graph.json`

Objetivo: un formato único que produce el analizador y consume la web y la API.

### Tareas

- [x] 2.1 Escribir el esquema (nodos con `parent_id` y `level`, aristas con `kind`, hallazgos con `lens` y `severity`, posiciones opcionales, metadatos del análisis: repo, commit, fecha, versión del esquema). _(2026-12-04)_
- [x] 2.2 Pasar el proyecto ficticio "Nova Store" del mock a un `graph.json` de ejemplo que cumpla el esquema. _(2026-12-04)_
- [x] 2.3 Validador + tipos TS (inferidos por TypeBox, sin paso de generación); test que valida el ejemplo. _(2026-12-04)_
- [x] 2.4 Consumir el contrato desde analyzer y web vía `workspace:*` _(antes: publicarlo como paquete; cambió por ADR-001)_. _(2026-12-04)_
- [x] 2.5 Documentar el contrato: [`docs/contrato-graph.md`](contrato-graph.md) con cada campo explicado y la política de versiones. Decisiones de diseño en [ADR-011](decisiones/011-diseno-contrato-graph.md). _(2026-12-04)_

### Retrospectiva (2026-12-04)

- **Salió:** contrato 0.1.0 con validación estructural + semántica, `graph.schema.json` generado, ejemplo Nova Store (37 nodos, 42 aristas, 66 hallazgos) convertido por script desde el mock, `infra-map validate` en la CLI y lectura de archivos en la web. 38 tests.
- **Cambió del plan:** los tipos TS no se generan (TypeBox los infiere); la jerarquía pasó de vistas explícitas (`V` del mock) a lista plana + aristas implícitas ([ADR-011](decisiones/011-diseno-contrato-graph.md)).
- **Aprendido:** la validación compilada de TypeBox usa `new Function`, que la CSP de la web bloquea → se usa el modo interpretado.

---

## Fase 3 — CLI analizadora (MVP)

Objetivo: `infra-map analyze <ruta> > graph.json` sobre repos reales.

### Tareas

- [x] 3.1 Interfaz común de detector: `detect(repo) → { nodes, edges, findings }` y el ensamblador que los combina. Incluye `RepoReader` (lectura segura con límites) y `infra-map analyze` ([ADR-012](decisiones/012-pipeline-analizador.md)). _(2026-12-04)_
- [x] 3.2 Detector `package.json` (vía `stack-analyser`): lenguajes, frameworks, librerías. Solo su catálogo, tras el adaptador `TechCatalog` ([ADR-013](decisiones/013-integracion-stack-analyser.md), [ADR-014](decisiones/014-detector-package-json.md)). _(2026-12-10)_
- [x] 3.3 Detector monorepo (pnpm workspaces / npm / yarn): cada paquete del workspace es un contenedor, con aristas `import` entre paquetes internos; se descartan los `package.json` fuera del workspace ([ADR-015](decisiones/015-detector-monorepo.md)). _(2026-12-10)_
- [x] 3.4 Detector `docker-compose.yml`: servicios, puertos, BD y relaciones (`sql`, `queue` o `depends`, nuevo en el contrato 0.2.0) ([ADR-016](decisiones/016-detector-docker-compose.md)). _(2026-12-10)_
- [x] 3.5 Detector Python (`requirements.txt` / `pyproject.toml`, Django `settings.py`): `smol-toml`, formato estricto, `settings.py` por literales y `module` débil en el ensamblador ([ADR-017](decisiones/017-detector-python.md)). _(2026-12-10)_
- [x] 3.6 Soporte de `.infra-map.yaml` (override del usuario): corregir, crear, unir y ocultar nodos, con formato estricto por entrada y filtro de secretos ([ADR-019](decisiones/019-override-infra-map-yaml.md), [guía](guias/infra-map-yaml.md)). _(2026-12-11)_
- [x] 3.7 Probar con 3–5 repos distintos (monorepo TS, Django, uno con Terraform/Docker) y guardar las salidas como fixtures de tests. 5 repos (create-t3-turbo, example-voting-app, full-stack-fastapi-template, bakerydemo, saleor); sin Terraform, porque aún no hay detector ([ADR-018](decisiones/018-fixtures-repos-reales.md)). _(2026-12-10)_
- [x] 3.8 Revisión del hito: ¿el grafo sirve? Anotar conclusiones en la bitácora. Sí para el nivel 2; correcciones de los repos reales (PR #10) y P1–P3 (PR #12); P4 pasa a la 7.7 (conclusiones en la [bitácora](bitacora.md)). _(2026-12-11)_

### Retrospectiva (2026-12-11)

- **Salió:**
  - el pipeline seguro (`RepoReader`, detectores en serie y ensamblador);
  - cuatro detectores (package-json con monorepo, docker-compose y Python) y el override `.infra-map.yaml`;
  - el contrato 0.2.0 y los ADR 012 a 019;
  - una regresión de seguridad que crece con cada detector;
  - 5 repos reales como fixtures, con comprobación de fidelidad.
- **Cambió del plan:**
  - `path.matchesGlob` se cambió por un comparador propio: tenía coste exponencial ([ADR-015](decisiones/015-detector-monorepo.md));
  - los nombres de proyecto tienen que estar en minúsculas y pasar `isSafeName`, porque los tests encontraron tokens con forma de nombre válido;
  - la 3.8 incluyó dos rondas de correcciones antes de cerrar;
  - leer commit y ref de `.git/` (P4) se pospuso a la 7.7;
  - no hay repo con Terraform, porque no hay detector.
- **Riesgos abiertos:**
  - el filtro de secretos es una red de seguridad, no una garantía;
  - la calidad depende del catálogo de `stack-analyser`;
  - no hay detectores de .NET, Go ni Java;
  - los monolitos salen como un solo nodo hasta el nivel 3 (decisión AST frente a heurísticas en la 5.1, diferida).

---

## Fase 4 — Visor web

Objetivo: portar el mock a React leyendo un `graph.json` real.

### Tareas

- [x] 4.1 Cargar un `graph.json` (arrastrar o elegir archivo, o un ejemplo incluido) y validarlo con el contrato, con un resumen provisional. Sin carga por URL hasta la fase 6 ([ADR-021](decisiones/021-visor-carga-ejemplos.md)). _(2026-12-11)_
- [x] 4.2 Lienzo con React Flow + layout ELK para el nivel 1–2. La validación pasa a un Web Worker junto con ELK ([ADR-021](decisiones/021-visor-carga-ejemplos.md), W5). Grafo, vistas y layout en el worker; aristas rectas como el mock; CSP sin cambios ([ADR-022](decisiones/022-visor-lienzo-worker.md)). _(2026-12-11)_
- [x] 4.3 Zoom por niveles: clic para entrar, breadcrumb, "subir un nivel", Esc. Vista en la URL con la History API (TanStack Router en la fase 6), transición con Web Animations y caché de vistas en el worker ([ADR-023](decisiones/023-visor-zoom-niveles.md)). _(2026-12-11)_
- [x] 4.4 Panel de detalle del nodo (ubicación, tecnologías, hallazgos). Ficha calculada en el worker, selección como el mock y nodo en la URL ([ADR-024](decisiones/024-visor-panel-detalle.md)). _(2026-12-11)_
- [x] 4.5 Barra lateral: proyecto, repos, stack detectado. Calculada en el worker al cargar; sin lista de proyectos hasta la fase 6 ([ADR-025](decisiones/025-visor-barra-lateral.md)). _(2026-12-14)_
- [x] 4.6 Primer deploy del visor (sitio estático) con su CI/CD, con previews por PR, `dev` desde `main` y producción por tag ([ADR-020](decisiones/020-entornos-despliegue.md)). Workers con assets estáticos, deploy en `ci.yml` y wrangler con lockfile propio ([ADR-026](decisiones/026-deploy-visor.md), [guía](guias/deploy.md)). `dev` en https://infra-map-dev.jorge-vidalbermudez.workers.dev; producción (`v0.1.0`; `v0.2.0` el 2026-12-15) en https://infra-map.jorge-vidalbermudez.workers.dev. _(2026-12-14)_

---

## Fase 5 — Lentes

- [x] 5.1 ADR: cómo se analiza el código (AST vs heurísticas + LLM). AST con tree-sitter en WASM, reglas como consultas, JS/TS/TSX y Python; el LLM queda fuera hasta su ADR en la 7.1 ([ADR-027](decisiones/027-analisis-de-codigo.md)). _(2026-12-15)_
- [x] 5.2 Lente de comunicación: clientes HTTP, URLs base, endpoints consumidos. Etapa de lentes tras los detectores; `fetch`, axios, WebSocket, requests, httpx y aiohttp; nodos `external:<host>` en el nivel 1 y arista `http` (contrato 0.4.0) ([ADR-028](decisiones/028-lente-comunicacion.md)). _(2026-12-15)_
- [x] 5.3 Lente de seguridad: librerías de auth (catálogo y lista propia), manejo de tokens (reglas con AST), secretos en código y configuración (formas de `SECRET_SHAPES`, nunca el valor). Las dependencias vulnerables pasan a la 7.8 ([ADR-029](decisiones/029-lente-seguridad.md)). _(2026-12-15)_
- [x] 5.4 Selector de lentes en la web (atenuar nodos sin datos, resaltar aristas). Resumen por lente en el worker, estado y alertas por lente, `?lente=` con `replaceState` y panel filtrado ([ADR-030](decisiones/030-selector-lentes.md)). _(2026-12-15)_
- [x] 5.5 Lentes de datos y despliegue (migraciones, Dockerfiles, workflows de CI). Diseño E1–E9 aprobado el 2026-12-15 ([ADR-031](decisiones/031-lentes-datos-despliegue.md)), en dos PRs: _(2026-12-16)_
  - [x] despliegue: Dockerfiles, workflows de GitHub Actions, destinos `cloud:<slug>` con arista `deploy` (nivel 1) e IaC contada. _(2026-12-15)_
  - [x] datos: ORM, migraciones contadas, nodos `table` y aristas `fk` (Django, SQLAlchemy y SQLModel, Drizzle). _(2026-12-16)_

---

## Fase 6 — API y base de datos

- [x] 6.0 Crear `apps/api` (Fastify + TS) en el monorepo con `GET /health`, tests, lint y CI. Errores sin citar la entrada, límites de cuerpo y tiempo, configuración validada ([ADR-032](decisiones/032-api-base-modelo-datos.md)). _(2026-12-16)_
- [x] 6.1 Modelo de datos (workspace, project, repository, node, edge, finding, analysis_run) con `owner_id` desde el inicio. `app_user`, `workspace`, `project`, `repository` y `analysis_run` con el grafo en JSONB y claves compuestas por workspace; `node`, `edge` y `finding` se derivarán cuando haga falta ([ADR-032](decisiones/032-api-base-modelo-datos.md)). _(2026-12-16)_
- [x] 6.2 Endpoints: crear proyecto, subir un análisis, leer el grafo de un proyecto. Tokens de API por workspace (`admin`), rutas `/v1/workspaces/:id/…`, validación con el contrato, cuotas, límite por IP, OpenAPI y tests contra Postgres en la CI ([ADR-033](decisiones/033-api-endpoints-tokens.md), [guía](guias/api.md)). _(2026-12-17)_
- [x] 6.3 `infra-map push`: la CLI sube su `graph.json` a la API con un token (2026-12-17, [ADR-033](decisiones/033-api-endpoints-tokens.md)).
- [x] 6.4 La web lee el grafo desde la API, además de los ejemplos y archivos. Entra TanStack Router para las rutas ([ADR-023](decisiones/023-visor-zoom-niveles.md), [ADR-034](decisiones/034-web-lee-api.md)). _(2026-12-17)_
- [ ] 6.5 Deploy de la API + Postgres administrado. Código, imagen y workflow hechos (2026-12-17, [ADR-035](decisiones/035-deploy-api.md), [guía](guias/deploy-api.md)); falta la infraestructura de GCP y Neon y el primer deploy.
  - **Infraestructura en pausa hasta decidir la facturación (2026-12-17):** sin cuenta de facturación en GCP, no se crea nada de pago hasta tener clientes. `API_DEPLOY` sigue en `false`.

---

## Fase 6A — Análisis confiable

Objetivo: que el analizador sirva para cualquier tecnología y nunca deje partes vacías sin decirlo ([ADR-036](decisiones/036-cobertura-multilenguaje.md)). Cada tarea empieza con su diseño; tests con fixtures sintéticos, nunca código de repos privados. Al cerrar cada una, se vuelve a correr la CLI en local sobre el repo privado de prueba.

- [x] 6A.1 Cobertura honesta: bloque `coverage` en el grafo (carpetas, lenguajes y manifiestos no entendidos), visible en el visor. Contrato 0.5.0 ([ADR-038](decisiones/038-cobertura-honesta.md)). _(2026-12-17)_
- [x] 6A.2 Go: detector de `go.mod` y gramática `tree-sitter-go` con reglas de las lentes ([ADR-039](decisiones/039-soporte-go.md)). _(2026-12-17)_
- [x] 6A.3 Catálogo de huellas independiente del lenguaje: variables de entorno, hosts conocidos, recursos y proveedores de Terraform y SDKs; cada servicio remoto es un nodo del nivel 1 ([ADR-040](decisiones/040-catalogo-huellas.md)). _(2026-12-17)_
- [x] 6A.3a Arreglos tras la prueba con Cloki: las librerías npm de Amplify ya no cuentan como Amplify Hosting (correcciones del catálogo) y cada destino de despliegue anota su servicio (Cloud Run, Cloudflare Pages…) ([ADR-040](decisiones/040-catalogo-huellas.md), [ADR-031](decisiones/031-lentes-datos-despliegue.md)). _(2026-12-17)_
- [x] 6A.3b Manifiestos de PHP (`composer.json`), Ruby (`Gemfile`) y Rust (`Cargo.toml`) con el catálogo de `stack-analyser`, sobre un detector genérico de manifiestos ([ADR-044](decisiones/044-manifiestos-php-ruby-rust.md)). _(2026-12-21)_
- [x] 6A.3c Manifiestos de Java (`pom.xml`, `build.gradle`) y C# (`*.csproj`) con tablas propias ([ADR-045](decisiones/045-manifiestos-java-csharp.md)). _(2026-12-21)_
- [x] 6A.4 Migraciones `.sql` en la lente de datos: herramienta (up/down, Flyway, goose, dbmate), tablas, relaciones y RLS de la parte Up ([ADR-042](decisiones/042-migraciones-sql.md)). _(2026-12-18)_
- [x] 6A.5 Menos ruido: severidad `info` (contrato 0.6.0); secretos genéricos en plantillas, compose y workflows, y contraseñas de relleno, bajan a `info`; un `.env` ignorado por `.gitignore` no se abre ([ADR-041](decisiones/041-menos-ruido.md)). _(2026-12-18)_
- [x] 6A.6 Más lenguajes, uno por PR: Java, C#, PHP, Ruby, Rust y Kotlin, sobre un registro único de lenguajes ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)). _(2026-12-21)_
  - [x] Java: registro de lenguajes, huellas, comunicación (java.net, RestTemplate, WebClient, OkHttp, Retrofit) y clave de JWT. _(2026-12-21)_
  - [x] C#: huellas, comunicación (HttpClient, Uri, RestSharp, Refit), clave de JWT y TLS sin verificar. _(2026-12-21)_
  - [x] PHP: huellas, comunicación (cURL, Guzzle, Laravel HTTP), clave de JWT y TLS sin verificar. _(2026-12-21)_
  - [x] Ruby: huellas, comunicación (URI, HTTParty, rest-client, Faraday), JWT y TLS sin verificar. _(2026-12-21)_
  - [x] Rust: huellas, comunicación (reqwest, ureq), clave de jsonwebtoken y TLS sin verificar. _(2026-12-21)_
  - [x] Kotlin: reglas de JVM compartidas con Java, Ktor, huellas y clave de JWT. _(2026-12-21)_

## Fase 6B — Reporte en lenguaje simple

- [x] 6B.1 Semáforo por proyecto generado desde los hallazgos ("tienes 3 problemas, este es el urgente y así se arregla"), para quien no programa. Va antes que el editor visual ([ADR-047](decisiones/047-informe-semaforo.md)). _(2026-12-24)_
- [x] 6B.2 Menos falsos positivos de "posible secreto" antes de enseñar el informe a un cliente ([ADR-048](decisiones/048-falsos-positivos-secretos.md)). _(2026-12-24)_
- [ ] 6B.3 Corregir el falso verde ([ADR-067](decisiones/067-falso-verde.md)).
  - [x] (a) Sin avisos no dice «sin problemas»: qué busca, qué no, y gris si falta código por analizar. _(2026-12-29)_
  - [x] (b) Claves en Go, en constantes del mismo archivo, de reserva y de sesión. _(2026-12-30)_
  - [x] (c) Claves importadas de otro archivo en JavaScript, TypeScript, Python y Go, y claves de Java y Spring. _(2026-12-30)_
  - [ ] Más adelante, sin fecha: claves de otro archivo en PHP, Ruby, Rust, Java, Kotlin y C#; claves que devuelve una función o
        `node-config`; alias de `tsconfig.json`; `@Value("${clave:valor}")` y otras contraseñas de Spring.
- [x] 6B.4 Informe de revisión con hallazgos manuales ([ADR-068](decisiones/068-informe-revision.md)): riesgo, evidencia, esfuerzo y prioridad.
  - [x] API, pantalla y PDF. _(2026-12-30)_
  - [x] Probarlo en el Mac. _(2026-12-31)_
  - [ ] Sin comprobar en pantalla: el texto de una revisión sin hallazgos y los saltos de página del PDF.
- [x] 6B.5 Pantalla Resumen, la primera de cada proyecto ([ADR-069](decisiones/069-pantalla-resumen.md)).
  - [x] Web. _(2026-12-31)_
  - [x] Probarla en el Mac. _(2026-12-31)_
- [x] 6B.7 Página de inicio, bienvenida y menú lateral ([ADR-071](decisiones/071-pagina-de-inicio.md)). _(2027-01-01)_
- [x] 6B.10 Marco de todas las pantallas y accesos rápidos en el menú ([ADR-074](decisiones/074-marco-de-las-pantallas.md)). _(2027-01-02)_
- [x] 6B.9 La letra de la web: Public Sans, con sus tamaños ([ADR-073](decisiones/073-letra-de-la-web.md)). _(2027-01-02)_
- [x] 6B.8 Dashboard y el mismo formato en todas las pantallas ([ADR-072](decisiones/072-dashboard-y-formato-comun.md)). _(2027-01-02)_
- [x] 6B.6 Fallos vistos en la prueba antes de la demo ([ADR-070](decisiones/070-reglas-y-revision-en-la-entrega.md)).
  - [x] Reglas en el mapa, revisión en la entrega y textos. _(2026-12-31)_
  - [x] Una sola lista en la entrega, sin avisos descartados, y aviso de reglas nuevas. _(2026-12-31)_
  - [x] Repetir la prueba en el Mac, sin fallos nuevos. _(2026-12-31)_
- [x] 6B.7 Botón de modo claro u oscuro, excepción de Jorge a la congelación. _(2027-01-01)_

> **Funciones congeladas desde el 2026-12-31 (Jorge):** solo se corrigen errores que salgan con proyectos reales.
> Siguiente paso: revisar la plataforma fiscal de Jorge.

---

## Fase 7 — SaaS

- [x] 7.1 ADRs diferidos: autenticación ([ADR-049](decisiones/049-autenticacion.md)), cola y worker ([ADR-050](decisiones/050-cola-worker.md)), GitHub App ([ADR-051](decisiones/051-github-app.md)) y nube definitiva ([ADR-052](decisiones/052-nube-definitiva.md)). El uso de un LLM sigue diferido a su propio ADR. _(2026-12-24)_
- [x] 7.2 Registro / login y workspaces ([ADR-053](decisiones/053-login-sesiones-roles.md)).
  - [x] Tablas de personas, roles e invitaciones, y RLS. _(2026-12-24)_
  - [x] Login con WorkOS y sesiones en la API. _(2026-12-24)_
  - [x] Miembros, invitaciones y tokens en la API. _(2026-12-24)_
  - [x] Login propio con llaves de acceso en lugar de WorkOS ([ADR-054](decisiones/054-llaves-de-acceso.md)). _(2026-12-24)_
  - [x] Web: entrar, invitaciones, recuperación, cuenta, workspaces y equipo. _(2026-12-24)_
- [x] 7.3 GitHub App: conectar repos ([ADR-055](decisiones/055-conectar-github.md)).
  - [x] API: conexión con GitHub, lista de repositorios y proyecto de cada uno. _(2026-12-24)_
  - [x] Web: conectar, elegir y desconectar. _(2026-12-24)_
- [x] 7.4 Analizar en segundo plano al conectar un repo ([ADR-056](decisiones/056-analisis-automatico.md)).
  - [x] Borrar proyectos desde la web. _(2026-12-25)_
  - [x] API: cola, descarga y análisis en un proceso aparte. _(2026-12-25)_
  - [x] Web: estados, "Analizar de nuevo" y "Reintentar". _(2026-12-25)_
- [x] 7.5 Actualizar el mapa al subir código ([ADR-057](decisiones/057-actualizar-solo.md)).
  - [x] API: repaso periódico, descanso entre análisis y límite de mapas. _(2026-12-25)_
  - [x] API: avisos de GitHub (`push` e instalación) y permiso retirado. _(2026-12-25)_
  - [x] Web: aviso de mapa nuevo y volver a conectar. _(2026-12-25)_
- [ ] 7.9 Preparar la publicación como Mapavivo ([ADR-058](decisiones/058-publicar-en-la-nube.md)). Va antes que la 7.6.
  - [x] Worker que reenvía `/api` y API con una única entrada. _(2026-12-25)_
  - [x] Análisis en Cloud Run Jobs, con la identidad de Google. _(2026-12-25)_
  - [x] Cloud Tasks para las esperas y Cloud Scheduler para el repaso. _(2026-12-25)_
  - [x] Borrar la cuenta y el workspace. _(2026-12-25)_
  - [ ] Nombre Mapavivo en la web.
- [ ] 7.6 Estado en vivo ([ADR-059](decisiones/059-estado-en-vivo.md)).
  - [x] API: comprobaciones de GitHub Actions. _(2026-12-25)_
  - [x] Web: estado en la lista y arriba del mapa. _(2026-12-25)_
  - [ ] Después de publicar: aviso `workflow_run` y vigilar si la web de un proyecto responde.
- [ ] 7.7 Commit y ref en `analysis.sources`. En el worker llegan de la API de GitHub. En la CLI local se leen `.git/HEAD`, la ref suelta o `packed-refs` como texto, sin ejecutar `git` ([ADR-012](decisiones/012-pipeline-analizador.md)):
  - con las garantías de `RepoReader`;
  - SHA de 40 o 64 caracteres hexadecimales y ref `refs/heads/[A-Za-z0-9._/-]{1,100}`, con filtro de secretos;
  - sin seguir `gitdir:`.

  Diseño aprobado el 2026-12-11 (P4 de la 3.8).

- [ ] 7.8 Dependencias vulnerables ([ADR-029](decisiones/029-lente-seguridad.md), S1): leer los lockfiles (versiones exactas) y decidir la fuente de avisos (API de OSV desde el servidor, base de OSV o GitHub) con su privacidad, coste y determinismo. La fecha de la consulta va en `analysis`.
- [ ] 7.9 Lentes más profundas ([ADR-031](decisiones/031-lentes-datos-despliegue.md)): recursos de Terraform, GitLab CI y CircleCI, `schema.prisma` y el estado de las migraciones (aplicadas o pendientes) desde la base de datos.

---

## Fase 8 — Historial y diffs

Diseño en el [ADR-066](decisiones/066-historial.md).

- Tarea 8.1: historial de un proyecto.
  - [x] API: qué cambió en cada mapa y con qué versión del analizador se hizo (2026-12-27).
  - [x] Web: pestaña «Cambios» y abrir un mapa antiguo (2026-12-27).
- [x] 8.2 Comparar dos análisis: nodos, aristas y hallazgos que aparecieron o desaparecieron (2026-12-27).
- [ ] Probar la fase en el Mac.

## Fase 9 — Administración de proyectos

Se hace dentro de la fase 12 ([ADR-064](decisiones/064-tareas.md)).

- [ ] 9.1 Tareas y responsables ligados a nodos.
- [ ] 9.2 Vista de estado por nodo (qué se está trabajando en cada parte).

---

## Después (2026-12-17)

En este orden; se concretan cuando lleguen ([ADR-037](decisiones/037-generacion-edicion-codigo.md), en Propuesta).

- **Fase 11 · Editar desde el visor:** añadir o cambiar pantalla, endpoint, tabla o servicio; el cambio sale siempre como PR con CI verde y revisión, nunca push directo.
  - [x] Tarea 11.1 (2026-12-26, [ADR-060](decisiones/060-editar-desde-el-mapa.md)): corregir el mapa por PR.
    - [x] Cambiar `.infra-map.yaml` sin perder lo que ya había (2026-12-25).
    - [x] API: segunda GitHub App, propuesta y su estado (2026-12-25).
    - [x] Web: «Editar», resumen de cambios y seguimiento (2026-12-25).
    - [x] Probarlo con GitHub real en local (2026-12-26).
  - Tarea 11.2, cerrada el 2026-12-26 ([ADR-061](decisiones/061-arreglar-avisos.md)): arreglar avisos del informe por PR.
    - [x] Analizador: calcular y comprobar los cuatro arreglos (2026-12-26).
    - [x] API: preparar, proponer y seguir el PR (2026-12-26).
    - [x] Web: botones, confirmación, estado y copiar instrucciones (2026-12-26).
    - [x] Probarlo con GitHub real en local (2026-12-26).
  - Tarea 11.3, cerrada el 2026-12-26 ([ADR-062](decisiones/062-anadir-piezas.md)): añadir piezas con plantillas.
    - [x] Plantillas: web en React, API en Go y API en Python, probadas en la CI (2026-12-26).
    - [x] API: comprobar, proponer la pieza y seguir el PR (2026-12-26).
    - [x] Web: «Añadir pieza», vista previa y estado (2026-12-26).
    - [x] Probarlo con GitHub real en local (2026-12-26).
- **Fase 12 · Fallas y pedidos** ([ADR-064](decisiones/064-tareas.md)): de hallazgos y pedidos del cliente a tareas (cubre la fase 9) y a propuestas de cambio en PR; salud por proyecto.
  - Tarea 12.1: tareas ligadas a las piezas del mapa.
    - [x] API: crear, ver, cambiar y borrar (2026-12-26).
    - [x] Web: lista, crear desde un pedido o un problema y número de tareas en cada pieza (2026-12-26).
    - [x] Probarlo en local con GitHub real (2026-12-27); falta crear una tarea desde un problema.
  - Tarea 12.2: de la tarea al cambio en GitHub, o copiar el encargo.
    - [x] API: enlazar una tarea con su PR y seguirlo (2026-12-26).
    - [x] Web: empezar el cambio desde la tarea, ver cómo va y copiar el encargo (2026-12-26).
  - Tarea 12.3: salud en la lista de proyectos.
    - [x] API: luz del último mapa y tareas sin cerrar de cada proyecto (2026-12-26).
    - [x] Web: la lista, con lo urgente primero (2026-12-26).
  - Tarea 12.4: que el cliente escriba sus pedidos. Después de publicar, con su propio diseño.
- **Fase 13 · Fábrica y entrega** ([ADR-065](decisiones/065-entregar-a-clientes.md)): un workspace por cliente, informe de entrega y traspaso del repo y las cuentas. Las plantillas ya están (11.3); los límites de coste, al publicar.
  - Tarea 13.1: un workspace por cliente.
    - [x] API: crear, cambiar el nombre y resumen de todos (2026-12-27).
    - [x] Web: crear, cambiar el nombre y ver a todos los clientes (2026-12-27).
  - Tarea 13.2: informe de entrega.
    - [x] API: prepararlo y guardar versiones (2026-12-27).
    - [x] Web: escribir los textos, revisarlo e imprimirlo (2026-12-27).
    - [x] Qué cambió desde otra entrega (2026-12-29).
  - Tarea 13.3: traspaso guiado.
    - [x] API: los pasos y las cuentas (2026-12-27).
    - [x] Web: la lista (2026-12-27).
  - Tarea 13.4: que el cliente entre y acepte. Después de publicar, con su propio diseño.
- **Fase 10 · Crear desde cero (al final):** catálogo de blueprints (stacks aprobados con seguridad base, CI, tests, deploy y `graph.json` desde el día uno) y asistente gráfico que genera el repo.
  - Tarea 10.1 ([ADR-063](decisiones/063-crear-desde-cero.md)): un proyecto nuevo con una web, una API o las dos.
    - [x] API: vista previa y llenar un repositorio vacío (2026-12-26).
    - [x] Web: «Crear un proyecto», paso a paso (2026-12-26).
    - [x] Probarlo con GitHub real en local, y ajustes tras la prueba (2026-12-26).

### Mobile (objetivo futuro, 2026-12-18)

Sin fase ni fecha; se concreta con su diseño cuando toque. Candidatos: detectores de React Native/Expo, Flutter (Dart) y Swift/Kotlin nativos en la línea de la 6A; blueprints mobile en la fase 10; edición de pantallas mobile en la fase 11.
