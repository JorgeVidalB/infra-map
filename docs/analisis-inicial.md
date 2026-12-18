# Infra Map — Análisis inicial

> Proyecto personal. Registro de la sesión de definición del 2026-12-02.
> **Alcance vigente (2026-12-17):** el objetivo ya no es solo visualizar: Infra Map sirve para crear, editar, mantener y entregar productos de software (SaaS y, más adelante, mobile). Ver el [roadmap](roadmap.md) y el [ADR-037](decisiones/037-generacion-edicion-codigo.md).
> Estado: idea validada con un mock visual; aún no hay código.
> Plan de trabajo vigente: [roadmap.md](roadmap.md) (reemplaza la sección 7).
> Stack y estructura vigentes: [decisiones/](decisiones/README.md) (reemplazan las secciones 5 y 6 y los pendientes de la 10). Este documento se conserva como registro de la idea original.

## 1. Objetivo

Un servicio web (SaaS) donde el usuario conecta sus repositorios y obtiene un **mapa gráfico y navegable** de su proyecto: front, back, base de datos y nube. Debe:

- Funcionar con **cualquier repo o proyecto**, no solo con uno en particular.
- Detectar automáticamente las tecnologías y con qué trabaja el proyecto.
- Permitir **hacer clic en un componente para agrandarlo** e ir de lo general a lo específico (ej. "seguridad y comunicación del front").
- Mostrar el **estado actual y los cambios** de cada parte.
- A futuro: **administrar los proyectos** (tareas, responsables, estado ligados a los nodos del mapa).

## 2. Decisiones de diseño

### 2.1 Niveles de zoom: modelo C4

Se adopta el modelo C4 en lugar de inventar una jerarquía propia:

| Nivel           | Qué muestra                                  | Ejemplo                                  |
| --------------- | -------------------------------------------- | ---------------------------------------- |
| 1. Sistema      | El proyecto y sus actores/servicios externos | Proyecto ↔ usuarios, Stripe, AWS         |
| 2. Contenedores | Front, back, BD, nube                        | Tienda web, API, PostgreSQL, API Gateway |
| 3. Componentes  | Módulos internos de un contenedor            | auth, cliente HTTP, features/checkout    |
| 4. Detalle      | Archivos, endpoints, tablas                  | `tokenStorage.ts`, `POST /oauth2/token`  |

### 2.2 Lentes (vistas transversales)

Se aplican sobre cualquier nivel y nodo. "La seguridad del front" = nodo front + lente seguridad.

- **Seguridad**: librerías de auth, manejo de tokens, CORS/CSP, secretos en código, dependencias vulnerables.
- **Comunicación**: clientes HTTP, URLs base, endpoints consumidos, websockets, colas.
- **Datos**: ORM, modelos, migraciones, tablas y relaciones.
- **Despliegue**: Dockerfiles, CI/CD, IaC, estado del último deploy.

### 2.3 El estado llega solo

Nada debe depender de captura manual. Fuentes previstas:

| Capa          | Cambios                           | Estado actual                              |
| ------------- | --------------------------------- | ------------------------------------------ |
| Front         | Commits/PRs por ruta (GitHub API) | Último deploy, URL responde                |
| Back          | Commits/PRs, migraciones nuevas   | Health check, último deploy                |
| Base de datos | Migraciones aplicadas/pendientes  | Conexión, tamaño (opcional)                |
| Nube          | Cambios en IaC                    | Estado de servicios (AWS SDK / CloudWatch) |
| Transversal   | GitHub Actions                    | Último pipeline verde/rojo                 |

## 3. Pipeline de análisis (el corazón del producto)

```
Repo conectado → Clonar/leer → Detectores → Grafo normalizado → Guardar versión → UI
```

### Detectores por archivo

| Archivo                                                                   | Qué infiere                                  |
| ------------------------------------------------------------------------- | -------------------------------------------- |
| `package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `pom.xml` | Lenguaje, frameworks, librerías              |
| `turbo.json`, `pnpm-workspace.yaml`                                       | Monorepo → cada app es un contenedor         |
| `Dockerfile`, `docker-compose.yml`                                        | Servicios, puertos, BD, relaciones           |
| `*.tf`, `serverless.yml`, `cdk.json`                                      | Recursos de nube                             |
| `.github/workflows/*`                                                     | CI/CD                                        |
| `.env.example`, `settings.py`                                             | URLs entre servicios, BD, servicios externos |
| Imports y código (`fetch`, `axios`, libs de auth)                         | Lentes de comunicación y seguridad           |

### Decisiones

- **No partir de cero en detección de tecnologías**: usar `specfy/stack-analyser` (open source, Node) como base. Lo diferencial que se escribe a mano: detectores de **relaciones** y **lentes**.
- **LLM opcional** como capa encima de las reglas (resumir módulos, inferir relaciones ambiguas, nombrar componentes). No como base, por costo y reproducibilidad.
- **Override del usuario**: archivo `.infra-map.yaml` en el repo que completa o corrige lo detectado y tiene prioridad sobre la detección.

Ejemplo de override:

```yaml
# .infra-map.yaml
project: nova-store
components:
  - id: web
    type: frontend
    path: apps/store
    health: https://store.example.com
edges:
  - web -> gateway: https
```

## 4. Modelo de datos

```
workspace → project → repository
                    → node          (id, parent_id, level, kind, tech[], repo, path, status, metadata JSONB)
                    → edge          (from, to, kind: https | oauth | sql | queue | webhook | import | fk, label)
                    → finding       (node_id, lens, severity: ok | warn | error, text)
                    → analysis_run  (repository_id, commit_sha, fecha)   ← versionado para comparar cambios
```

- `parent_id` + `level` → zoom.
- `finding` + `lens` → vistas de seguridad, comunicación, etc.
- `analysis_run` → "cómo estaba vs. cómo está".
- Incluir `owner_id`/`workspace_id` desde el día uno aunque al inicio sea de un solo usuario.

## 5. Stack recomendado

| Capa               | Elección                                                         | Motivo                                                                             |
| ------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Front              | React + TypeScript + Vite + Tailwind                             | Stack ya dominado                                                                  |
| Diagrama           | React Flow (`@xyflow/react`) + **ELK.js** para layout automático | Nodos agrupables (subflows) para el zoom; grafos generados no se posicionan a mano |
| API                | Django + DRF (o FastAPI)                                         | Stack conocido                                                                     |
| Worker de análisis | Node (para usar `stack-analyser`), con cola                      | Clonar y analizar tarda; nunca dentro del request                                  |
| BD                 | PostgreSQL con JSONB para metadata por tecnología                |                                                                                    |
| Conexión de repos  | **GitHub App** (no tokens personales)                            | Acceso por repo + webhooks de push para re-analizar. GitLab/Bitbucket después      |
| Deploy             | Un contenedor por servicio (VPS o AWS)                           | Sin microfrontends: monorepo simple                                                |

## 6. Estructura de carpetas propuesta

```
infra-map/
  apps/
    web/                    # React + React Flow
      src/features/
        project-graph/      # lienzo con zoom por niveles
        lenses/             # selector y filtros de lente
        node-detail/        # panel lateral
        timeline/           # historial de análisis
    api/                    # Django/FastAPI: proyectos, repos, grafo, auth
    analyzer/               # worker Node
      src/
        detectors/          # un archivo por detector (package-json, docker-compose, terraform…)
        lenses/             # reglas de seguridad, comunicación, datos, despliegue
        graph/              # normalización a graph.json
      cli.ts                # `infra-map analyze <ruta>`
  packages/
    graph-schema/           # tipos y validación de graph.json (contrato compartido)
  docs/
    analisis-inicial.md     # este documento
    mock/infra-map-mock.html
```

Cada detector implementa la misma interfaz (ej. `detect(repo) → { nodes, edges, findings }`), así agregar una fuente nueva no toca el resto.

## 7. Roadmap

1. **CLI local** — `infra-map analyze ./repo > graph.json`. Sin web ni auth. Probar con 3–5 repos distintos (TS monorepo, Python/Django, uno con Terraform). Aquí se valida la idea. **← siguiente paso**
2. **Visor** — web que carga `graph.json` y permite el zoom por niveles (basado en el mock).
3. **Lentes** — seguridad y comunicación sobre el mismo grafo.
4. **SaaS** — GitHub App, cuentas, workspaces, análisis en worker, webhooks.
5. **Historial y diffs** entre análisis.
6. **Administración de proyectos** — tareas/responsables ligados a nodos.

## 8. Mock de interfaz

- **Enlace (privado, cuenta de Claude):** https://claude.ai/artifact/QX89aD5oEVmDs6YGBEp8mN
- **Copia local:** `docs/mock/infra-map-mock.html` (abrir directo en el navegador).

Usa un proyecto ficticio, "Nova Store" (3 repos: `nova-web`, `nova-api`, `nova-infra`). Datos de ejemplo.

Qué incluye:

- **Layout**: barra izquierda (proyectos, repos con último commit analizado, stack detectado) · lienzo central · panel de detalle a la derecha.
- **Zoom**: clic en un nodo con ícono de expandir → animación hacia dentro. Ruta navegable: Sistema → Nova Store → Tienda web → Auth y sesión. También tienen desglose la API y PostgreSQL (tablas y FKs).
- **Breadcrumb + indicador de nivel** (Nivel 1–4), botón "Subir un nivel" y tecla Esc.
- **Lentes** con contador de alertas por nivel; atenúan nodos sin datos de esa lente y resaltan las conexiones relevantes.
- **Nodos**: tipo (color por capa), estado (OK / atención / falla), cambios en 7 días, badge de hallazgos.
- **Nodos "ref"** (punteados): pertenecen a otro nivel y muestran hacia dónde sale la comunicación sin repetir su detalle.
- **Panel de detalle**: ubicación en el repo, tecnologías, hallazgos por lente, commits recientes.

La estructura de datos del mock (`N` = nodos, `V` = vistas por nivel con posiciones y aristas) es un buen punto de partida para el formato de `graph.json`.

## 9. Referencias para revisar

- **Backstage** (Spotify): catálogo de servicios, formato `catalog-info.yaml`.
- **Structurizr**: herramienta del modelo C4.
- **CodeSee**: mapas de código.
- **specfy/stack-analyser**: detección de tecnologías desde un repo.

Hueco que cubre este proyecto: detección automática + zoom C4 + lentes, de forma sencilla para un desarrollador individual.

## 10. Cómo continuar en la próxima sesión

1. Abrir esta carpeta (`~/Desktop/infra-map`) como proyecto de trabajo y compartir este documento como contexto.
2. **Definir el contrato `graph.json`** (paquete `graph-schema`) tomando como base `N`/`V` del mock: nodos con `parent_id` y `level`, aristas con `kind`, hallazgos con `lens` y `severity`, y posiciones opcionales (el layout lo calcula ELK si no vienen).
3. **Esqueleto de la CLI** (`apps/analyzer`) con los primeros detectores: `package.json`, monorepo (pnpm/turbo) y `docker-compose.yml`.
4. Probarla contra un repo real y revisar qué grafo sale.
5. Con un `graph.json` real, portar el mock a React + React Flow (`apps/web`).

Pendientes por decidir:

- Django/DRF vs FastAPI para la API.
- Nombre definitivo del producto ("Infra Map" es provisional).
- Si el análisis de código (imports, llamadas HTTP) se hace con AST por lenguaje o con heurísticas + LLM.

> **Nota (2026-12-17, nuevo objetivo):** Infra Map pasa de visor de infraestructura a herramienta
> para crear, editar, mantener y entregar muchos productos SaaS de distintos clientes, rápido,
> seguro, escalable y entregable, también para quien casi no programa. Orden: análisis confiable
> de cualquier tecnología → reporte en lenguaje simple → editar por PR → crear desde cero. Primero
> se vende el servicio (auditorías y mantenimiento hechos con Infra Map), no la herramienta. Ver
> [roadmap](roadmap.md), [ADR-036](decisiones/036-cobertura-multilenguaje.md) y
> [ADR-037](decisiones/037-generacion-edicion-codigo.md).
