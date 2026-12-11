# ADR-014: Detector de `package.json`

- **Estado:** Aceptada
- **Fecha:** 2026-12-10

## Contexto

La tarea 3.2 agrega el primer detector real: lee cada `package.json` y le pone tecnologías con el catálogo de `stack-analyser`, tras el adaptador `TechCatalog` ([ADR-013](013-integracion-stack-analyser.md)). Antes de la 3.3 (monorepo) hay que decidir:

- qué nodo produce el `package.json` de la raíz;
- qué `kind` recibe cada contenedor;
- qué dependencias cuentan;
- qué versiones se copian al grafo.

El repo es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)): un manifiesto puede traer credenciales en las versiones (`git+https://usuario:token@…`) y texto arbitrario en `name`.

Las categorías del catálogo no son consistentes: Express y Fastify aparecen como `tool`, Next.js como `framework` y Astro como `ssg`.

## Opciones consideradas

| Tema                   | Opción                                                                                        | A favor                                                                     | En contra                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------- |
| D1 `package.json` raíz | Un contenedor más                                                                             | Simple                                                                      | En un monorepo crea un contenedor falso con solo herramientas |
| D1 `package.json` raíz | **Raíz de workspace → tecnologías al nodo sistema; si no, contenedor**                        | El stack de herramientas queda a nivel de sistema; un repo simple sí es app | Mira `workspaces` / `pnpm-workspace.yaml` antes de la 3.3     |
| D2 `kind`              | Por la categoría del catálogo                                                                 | Sin tabla propia                                                            | Categorías inconsistentes: Express sería "herramienta"        |
| D2 `kind`              | **Tabla propia y corta: interfaz → `frontend`; servidor o datos → `backend`; si no `module`** | Testeable; cambiar de catálogo no toca el detector                          | Hay que mantener la lista de claves                           |
| D2 `kind`              | Siempre `module` hasta la 3.3                                                                 | Nada que mantener                                                           | El grafo no distingue web de API                              |
| D3 `devDependencies`   | Ignorarlas                                                                                    | Menos ruido                                                                 | El stack pierde test, build y lint                            |
| D3 `devDependencies`   | **Incluirlas en `tech`, sin decidir el `kind`**                                               | Stack completo; la clasificación no se ensucia                              | Más tecnologías por nodo (el contrato acota a 100)            |
| D4 versiones           | Copiar el rango declarado                                                                     | Información completa                                                        | Puede copiar URLs con credenciales al grafo                   |
| D4 versiones           | **Solo rangos simples (`^1.2.3`, `~5`, `>=2`, `1.x`, prerelease)**                            | Nunca entra una URL, `file:` ni `workspace:`                                | Se pierden rangos compuestos (`>=1 <2`, `^1 \|\| ^2`)         |

## Decisión

Se eligen las opciones en negrita.

- **Nodos:** un contenedor `app:<carpeta>` por cada `package.json` indexado (`app:.` en la raíz). Cuelga del sistema y su `location` es la carpeta. Si la raíz es un workspace (`workspaces` válido en el manifiesto o un `pnpm-workspace.yaml`), el detector emite el nodo `system`; el ensamblador lo fusiona y mantiene su nombre y su tipo.
- **Nombre:** el `name` del manifiesto solo si es un nombre npm válido; si no, la carpeta (o el nombre del repo en la raíz).
- **Tecnologías:** siempre NodeJS. Además, el gestor de `packageManager` (npm, pnpm, yarn, bun) y lo que el catálogo reconozca en `dependencies`, `peerDependencies`, `optionalDependencies` y `devDependencies`. Si una tecnología aparece en ejecución y en desarrollo, gana la de ejecución.
- **Tipo** (`core/tech/kind.ts`), calculado solo con las dependencias de ejecución:
  - `frontend` si hay `ui_framework`, `ssg` o un framework de interfaz conocido (Next.js, Nuxt, Remix, SvelteKit, TanStack Start);
  - si no, `backend` si hay `db`, `orm`, `queue` o un servidor HTTP conocido (Express, Fastify, NestJS, Hono, Koa, Elysia, AdonisJS);
  - si no, `module`.
- **Versiones:** `safeVersion` acepta solo operador opcional + `x.y.z` con comodines y prerelease corto. Lo demás se omite.
- **Entrada al catálogo:** solo nombres npm válidos, sin repetir, ordenados y como mucho 2 000 por consulta (acota el trabajo de sus expresiones regulares).
- **Parser:** `JSON.parse` estricto y validación con TypeBox (`Value`) campo por campo: un campo con tipo incorrecto se descarta solo.

## Consecuencias

- El grafo ya distingue web, API y librerías en repos de un solo paquete y en monorepos sencillos.
- Limitación conocida: todo `package.json` indexado produce un contenedor, también fixtures y ejemplos. La 3.3 filtra con los patrones del workspace y arma la jerarquía.
- La calidad depende del catálogo: hoy no reconoce `typebox` (busca `@sinclair/typebox`) ni `commander`. Se corrige en el adaptador o con el override del usuario (3.6), sin tocar el detector.
- Un test comprueba que las claves de la tabla de tipos siguen existiendo en el catálogo: cada actualización de `stack-analyser` lo revisa.
- El catálogo se carga bajo demanda (~250 ms) solo si hay algún `package.json`: `validate` y `--version` no lo pagan.

> **Nota (2026-12-11, correcciones de la 3.8):** en un workspace, las tecnologías de categoría `linter` (ESLint, Prettier, Biome) o `language` (TypeScript) que un miembro solo tiene en `devDependencies` van al nodo sistema (sin versión) en lugar de repetirse en cada contenedor. Si el miembro las usa en ejecución, se quedan. Vite, Tailwind, los frameworks de tests y el resto de categorías no cambian: dicen algo de cada app. En un repo de un solo paquete tampoco cambia nada. Opciones descartadas: quitar de cada miembro lo que ya declara la raíz (se escapaba ESLint y las apps perderían Vite si la raíz lo declara), un campo `dev` en el contrato (cambio de contrato, y el ruido seguiría hasta la fase 4) o dejarlo a la web.

> **Nota (2026-12-11, revisión de la 3.8, P1 y P2):**
>
> - **Nombres.** El `name` del manifiesto, además de ser un nombre npm válido, tiene que pasar `isSafeName`: sin forma de secreto ni series alfanuméricas aleatorias de 24 o más caracteres. Si no, se usa la carpeta. Un nombre así tampoco genera aristas `import`. Detalle en la nota de la misma fecha de [ADR-017](017-detector-python.md).
> - **Versiones (D4).** La versión de una dependencia no se copia si la tecnología es un servicio remoto (`SERVICE_TYPES`): `pg: "^8.8.0"` ya no es Postgres 8 (example-voting-app) ni `@vercel/postgres` da versión a Vercel Postgres (create-t3-turbo). Opción descartada: la regla de "mismo nombre" de Python, que habría quitado versiones legítimas (`next` → Next.js, `drizzle-orm` → Drizzle).
