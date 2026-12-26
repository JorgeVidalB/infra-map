# ADR-015: Detector de monorepo

- **Estado:** Aceptada
- **Fecha:** 2026-12-10

## Contexto

En la tarea 3.2 todo `package.json` indexado generaba un contenedor, también fixtures, ejemplos y herramientas ([ADR-014](014-detector-package-json.md)). La 3.3 decide qué paquetes son apps en un monorepo y cómo se relacionan.

Fuentes de los patrones del workspace:

- `pnpm-workspace.yaml` (`packages:`);
- `workspaces` en el `package.json` de la raíz (npm, yarn, bun).

Es el primer YAML del repo analizado que se parsea: entrada no confiable ([ADR-009](009-linea-base-seguridad.md)). Lo mismo pasará en la 3.4 con `docker-compose.yml`.

## Opciones consideradas

| Tema                  | Opción                                                                       | A favor                                                          | En contra                                                      |
| --------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| E1 parser YAML        | **`yaml` directo, versión exacta, con opciones seguras**                     | Ya auditado (≥2.8.3); sirve para la 3.4                          | Una dependencia más (ya estaba en el árbol)                    |
| E1 parser YAML        | Parser propio solo para `packages:`                                          | Sin dependencias                                                 | Parser casero de YAML: frágil                                  |
| E1 parser YAML        | Solo `workspaces` de `package.json`                                          | Sin YAML                                                         | Deja fuera pnpm, el caso más común                             |
| E2 comparar globs     | `path.matchesGlob` de Node                                                   | Sin dependencias                                                 | **Descartada en la implementación:** coste exponencial (abajo) |
| E2 comparar globs     | `picomatch`                                                                  | Muy usado                                                        | Dependencia nueva; también basado en regex                     |
| E2 comparar globs     | **Comparador propio: `*`, `**` y `!`, sin regex**                            | Coste polinómico y acotado; poco código, testeable               | No admite llaves, clases ni extglobs                           |
| E3 repo sin workspace | Solo la raíz                                                                 | Sin ruido                                                        | Pierde `frontend/` + `backend/` sin workspace (habitual)       |
| E3 repo sin workspace | **Todos, salvo carpetas de pruebas, ejemplos, docs u ocultas**               | Cubre el caso habitual                                           | Heurística: una app en `docs/` se pierde                       |
| E3 repo sin workspace | Todos (como en la 3.2)                                                       | Nada que mantener                                                | Ruido de fixtures y ejemplos                                   |
| E4 aristas internas   | **Arista `import` si una dependencia de ejecución es otro paquete del repo** | Primer grafo con relaciones, con lo que ya se lee                | Solo relaciones de código, no de red                           |
| E4 aristas internas   | Sin aristas hasta la fase 5                                                  | Nada nuevo                                                       | El grafo sigue sin relaciones                                  |
| E5 `turbo.json`       | Leerlo                                                                       | Orden de construcción                                            | No aporta nodos ni aristas al mapa                             |
| E5 `turbo.json`       | **No leerlo en la 3.3**                                                      | Turborepo usa los workspaces del gestor; ya sale como tecnología | —                                                              |

**Hallazgo en la implementación (E2):** `path.matchesGlob` (Node 24.17) usa `minimatch` y su coste crece de forma exponencial con patrones como `*a*a*a*a*a*a*b`: con 6 comodines tarda unas 15 veces más que con 4, y con 8 no termina en minutos. Un `pnpm-workspace.yaml` malicioso podría colgar el análisis, y como es trabajo síncrono, el plazo de 60 s ([ADR-012](012-pipeline-analizador.md)) no lo corta. Por eso se pasó de la opción aprobada (`matchesGlob`) al comparador propio.

## Decisión

Se eligen las opciones en negrita.

- **YAML** (`core/manifest/yaml.ts`):
  - `yaml` 2.9.1 con versión exacta.
  - Esquema `core` de YAML 1.2, sin tags propios ni fusión `<<`, y con `uniqueKeys`.
  - Como mucho 50 alias al convertir a JS.
  - Si hay errores o avisos (tag desconocido, clave repetida, varios documentos, anidamiento excesivo), el archivo se ignora entero. Nunca se propaga el mensaje.
  - _Nota (2026-12-26):_ antes de interpretarlo se limitan los niveles (100) y las claves por mapa (2000): `yaml` compara cada clave con todas las anteriores.
- **Workspace** (`core/workspace/workspace.ts`):
  - Los patrones vienen de `pnpm-workspace.yaml` o, si no existe, de `workspaces` del `package.json` raíz.
  - Se comparan solo con las carpetas que tienen un `package.json` indexado; nunca se recorre el disco a partir de un patrón.
  - Límites: 200 patrones, 500 caracteres y 8 `*` por patrón. Solo se admiten los caracteres `[A-Za-z0-9._@/*-]`. Se descartan los patrones absolutos o con `.` o `..`. Los negados (`!`) se aplican al final.
  - El comparador recorre los segmentos con programación dinámica y, dentro de cada segmento, usa dos punteros para `*`. Ningún comodín acepta carpetas ocultas.
  - Un presupuesto de 20 millones de pasos corta la comparación siempre en el mismo punto, así que el resultado sigue siendo determinista.
  - `pnpm-workspace.yaml` sin `packages`: solo la raíz. YAML no válido: la raíz sigue siendo el sistema (D1) y los paquetes se eligen con la heurística E3.
- **Detector `package-json`:** trabaja en dos pasadas (leer todos los manifiestos y después decidir).
  - Con workspace, solo los miembros son contenedores.
  - Sin workspace, todos salvo los que están dentro de `test`, `tests`, `__tests__`, `fixtures`, `__fixtures__`, `examples`, `example`, `e2e`, `docs` o carpetas ocultas.
  - Aristas `import`: solo dependencias de ejecución (no `devDependencies`) y por nombre. Los nombres repetidos entre paquetes son ambiguos y no generan aristas.
- Todos los contenedores siguen en el nivel 2: decidir si una librería es componente de una app es una interpretación que queda fuera.

## Consecuencias

- Los monorepos producen el mapa esperado: apps y librerías como contenedores, con las dependencias internas como aristas. En este repo: `apps/analyzer` → `packages/graph-schema` y `apps/web` → `packages/graph-schema`.
- Los patrones con llaves (`{a,b}/*`), clases o `?` se ignoran. Si aparecen en repos reales (tarea 3.7), se pueden admitir con expansión acotada.
- `parseYaml` queda listo para la 3.4 (`docker-compose.yml`).
- Las `devDependencies` internas (configuraciones compartidas) no generan aristas, para no llenar el mapa de flechas hacia `tsconfig` o `eslint-config`.

> **Nota (2026-12-11, correcciones de la 3.8):** en un workspace con patrones legibles, los **paquetes de configuración** dejan de ser contenedores. Un miembro lo es si ningún otro miembro depende de él en ejecución, su tipo es `module` y además: algún miembro lo usa en `devDependencies`, o está en una carpeta `tooling/`, `config/` o `configs/`, o su nombre (sin scope) termina en `config` o `tsconfig`. En create-t3-turbo eran 5 de 14 nodos (`@acme/eslint-config`, `@acme/tsconfig`…). Opciones valoradas: solo por uso (se escapaba `tooling/github`), solo por convención (frágil) o dejarlo al override (3.6). Sin workspace (E3) no se aplica. Un paquete que otro usa en ejecución nunca se oculta.
