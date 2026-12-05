# Infra Map — Bitácora

> Registro cronológico de lo que se hizo en cada sesión. La entrada más reciente va arriba.
> Formato: fecha · fase/tarea · qué se hizo · decisiones (enlace al ADR) · pendientes.

---

## 2026-12-04 · Fase 2 · Contrato `graph.json` (tareas 2.1–2.5)

- PR #1: `.vscode/extensions.json` con extensiones recomendadas (oxc, Tailwind, Vitest, EditorConfig, GitHub Actions); ESLint, Prettier y Biome marcadas como no deseadas.
- Decisión: diseño del contrato → [ADR-011](decisiones/011-diseno-contrato-graph.md): nodos en lista plana con `parentId`/`level`, aristas entre cualquier par de nodos (la web dibuja aristas implícitas y nodos "ref"), sin campo de estado (se deriva de los hallazgos), hallazgos en lista aparte, claves en inglés/camelCase.
- `packages/graph-schema` 0.1.0:
  - Esquema TypeBox con límites de tamaño, objetos cerrados y URLs solo http(s) (ADR-009).
  - `validateGraph` (JSON Schema + reglas semánticas: ids únicos, padres, niveles, ciclos, referencias, repos, layout, versión), `assertGraph` y `parseGraphJson` (límite de 50 MB).
  - `graph.schema.json` generado; un test falla si no está al día.
  - Ejemplo `examples/nova-store.graph.json` generado por script desde el mock (37 nodos, 42 aristas, 66 hallazgos). Los resúmenes del nodo sistema no se copian (se calculan).
- Consumo (2.4): `infra-map validate <archivo>` en la CLI (revisa el tamaño antes de leer; códigos 0/1/2) y `readGraphFile` en la web (base de la tarea 4.1).
- Documentación: [contrato-graph.md](contrato-graph.md) con cada campo, reglas, interpretación en la web y política de versiones.
- **Cambios de plan:** tipos TS inferidos (no generados); jerarquía plana en vez de las vistas `V` del mock.
- Hallazgo: TypeBox compilado usa `new Function`, bloqueado por la CSP → se usa validación interpretada.
- CodeQL marcó en el PR una carrera de archivos (`js/file-system-race`, severidad alta) en `infra-map validate`: revisaba el tamaño con `stat` y leía por ruta. Corregido usando el mismo descriptor para ambas operaciones. Primer hallazgo real de la línea de seguridad (ADR-009).
- Pendiente: fusionar PR #1 y el PR de la fase 2; luego fase 3 (CLI analizadora).

## 2026-12-04 · Fase 1 · Publicación y cierre (tareas 1.1, 1.5 y 1.7)

- Titular de la licencia: se deja `JorgeVidalB` (confirmado por el usuario).
- Primer commit `chore: estructura inicial del monorepo`, con los 4 hooks en verde (gitleaks, oxfmt, oxlint, commitlint). El repo usa el email _noreply_ de GitHub (config local del repo) para no publicar el email personal en el historial.
- Repo **público** creado: https://github.com/JorgeVidalB/infra-map. Push por SSH: el token de `gh` (`GITHUB_TOKEN`) no tiene scope `workflow` y GitHub rechaza subir `.github/workflows/` con él.
- Primera ejecución en GitHub: CI (formato, lint, tipos, tests, build), auditoría, gitleaks, CodeQL (JS/TS y Actions) y Dependabot en verde.
- Ajustes del repo activados: secret scanning + push protection, alertas y actualizaciones de seguridad de Dependabot, reporte privado de vulnerabilidades, solo _squash merge_, borrar ramas al fusionar, wiki desactivada.
- `main` protegida con un ruleset: sin borrado ni force-push, historial lineal, cambios solo por PR (0 aprobaciones: proyecto de una persona) y los 5 checks obligatorios, emitidos por GitHub Actions.
- Problema y solución: el `pnpm` global (10.0) se quedaba colgado al correr los hooks en un proyecto fijado a pnpm 12 → lefthook usa `node_modules/.bin`; anotado en la [guía de arranque](guias/arranque-local.md).
- Fase 1 cerrada, con retrospectiva en el [roadmap](roadmap.md).
- Pendiente: fase 2 (contrato `graph.json`). Desde ahora todo cambio entra por rama + PR.

## 2026-12-04 · Fase 1 · Monorepo local (tareas 1.2–1.4 y 1.6; 1.1, 1.5 y 1.7 parciales)

- Decisión: repo **público con licencia FSL-1.1-MIT** → [ADR-010](decisiones/010-visibilidad-licencia.md) (tarea 0.12). Texto de la licencia tomado de la fuente oficial (fsl.software).
- Monorepo creado en `~/Desktop/infra-map` (se queda en el escritorio): `git init` sin commits.
  - `packages/graph-schema` (expone `SCHEMA_VERSION`), `apps/analyzer` (core + CLI `infra-map --version`, build con tsdown), `apps/web` (Vite + React 19 + Tailwind 4, página en blanco).
  - Versiones: Node 24, pnpm 12.26, TypeScript 7, Vite 8, Vitest 5, Turborepo 2.11, oxlint 1.96, oxfmt 0.81.
  - Verificado en local: `pnpm check` (formato, lint, tipos, tests, build) en verde; commitlint rechaza mensajes inválidos; gitleaks detecta un token falso.
- Seguridad aplicada (ADR-009): ajustes de cadena de suministro en `pnpm-workspace.yaml`; gitleaks 8.30.1 descargado a `.tools/bin` con checksum verificado (hook pre-commit + CI); CI con `permissions` mínimos y acciones fijadas por SHA; CodeQL; Dependabot con cooldown; CSP y cabeceras de seguridad en `apps/web/public/_headers`; `SECURITY.md`.
  - pnpm bloqueó el `postinstall` de lefthook (se deja denegado: los hooks se instalan con `prepare`) y el permiso `skills` de tsdown (archivos para agentes de IA, no se usan).
- **Cambios de plan:**
  - CI: un solo workflow con `turbo --affected` en lugar de uno por app; los filtros `paths:` quedan para los deploys ([ADR-008](decisiones/008-herramientas-comunes.md), [ADR-001](decisiones/001-estructura-repositorios.md)).
  - pnpm ≥ 11 reemplazó `onlyBuiltDependencies` por `allowBuilds`; [ADR-009](decisiones/009-linea-base-seguridad.md) actualizado.
  - oxfmt formatea también los `.md` de `docs/` (solo alineación de tablas y estilo de cursivas; contenido sin cambios).
- Fuera de la carpeta solo quedan cachés globales estándar: store de pnpm y la descarga de pnpm por corepack.
- Pendiente (requiere autorización, _resuelto en la entrada siguiente_): primer commit, crear el repo público en GitHub y push; activar secret scanning + push protection, reporte privado de vulnerabilidades y protección de `main`; ver la CI en verde. El titular del copyright en `LICENSE.md` es `JorgeVidalB`: cambiar por nombre legal si se prefiere.

## 2026-12-04 · Fase 0 · Cierre (tareas 0.3, 0.4, 0.6–0.11)

- El usuario delegó las decisiones restantes en las recomendaciones, con criterios: seguridad, documentación completa, escalabilidad y buenas prácticas.
- ADRs aceptados: [002 Frontend](decisiones/002-frontend.md), [003 Analizador](decisiones/003-analizador.md), [005 Base de datos](decisiones/005-base-de-datos.md), [006 Nube](decisiones/006-nube-hosting.md), [007 Contrato](decisiones/007-contrato-graph-json.md), [008 Herramientas](decisiones/008-herramientas-comunes.md).
- **Cambio de plan:** se agregó la tarea 0.11 y el [ADR-009 Línea base de seguridad](decisiones/009-linea-base-seguridad.md): el repo analizado se trata como entrada no confiable (no se ejecuta su código, `graph.json` nunca lleva secretos, la web no renderiza HTML del grafo) y se endurecen CI y cadena de suministro. Se agregó la tarea 1.7 para aplicarlo en la fase 1.
- 0.10: nombre provisional **Infra Map**, repo `infra-map`, paquetes `@infra-map/*`.
- `analisis-inicial.md`: se agregó una nota que remite a los ADRs; el contenido original se conserva.
- Fase 0 cerrada, con retrospectiva en el [roadmap](roadmap.md).
- Pendiente: iniciar la fase 1 cuando el usuario lo indique (incluye `git init` y crear el repo en GitHub).

## 2026-12-04 · Fase 0 · Tareas 0.1, 0.2 y 0.5 (ADR-001, ADR-004)

- Se cerró la 0.1 (documentación revisada).
- Decisión: **monorepo pnpm** en lugar de un repo por espacio → [ADR-001](decisiones/001-estructura-repositorios.md).
- **Cambio de plan:** la entrada anterior proponía multi-repo. Se revirtió por agilidad: con multi-repo, cada cambio del contrato `graph.json` obligaba a publicar una versión y actualizarla en cada repo, justo en las fases 2–4 donde el contrato cambia más. La separación por espacio se mantiene con carpetas `apps/*` y CI por app.
- Roadmap ajustado: fase 1 pasa a "Monorepo y esqueletos" (un repo, sin `apps/api`); 2.4 consume el contrato vía `workspace:*`; nueva tarea 6.0 crea `apps/api`.
- Decisión: **Fastify + TS** para la API → [ADR-004](decisiones/004-backend-api.md). Se descarta Django para no tener dos lenguajes en el monorepo.
- Criterio fijado por el usuario para el resto de decisiones: priorizar escalabilidad alta y una UI muy gráfica e interactiva.
- ADR 002, 003, 005–008 escritos en estado **Propuesta**, pendientes de confirmar.
- Hallazgo: `@specfy/stack-analyser` no publica en npm desde nov-2023 (repo activo hasta ene-2026, MIT) → se usará detrás de un adaptador (ADR-003).
- Pendiente: confirmar ADR 002, 003, 005–008 y la tarea 0.10 (nombre provisional). _(resuelto en la entrada siguiente)_

## 2026-12-04 · Fase 0 · Roadmap y estructura de documentación

- Se creó el [roadmap](roadmap.md) por fases (0 a 9), con tareas cortas y criterio de cierre.
- Se creó esta bitácora y la carpeta [decisiones/](decisiones/) con plantilla de ADR.
- Cambio respecto al análisis inicial: se pidió **un repositorio por espacio** (front, back, analizador) en lugar del monorepo propuesto. Queda como propuesta en ADR-001, pendiente de confirmar.
- Pendiente: revisar la propuesta de stack de la fase 0 y escribir los ADR 001–008.

## 2026-12-02 · Definición del producto

- Análisis inicial y mock visual: ver [analisis-inicial.md](analisis-inicial.md).
