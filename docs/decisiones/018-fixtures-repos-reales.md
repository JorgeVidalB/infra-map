# ADR-018: Fixtures de repos reales

- **Estado:** Aceptada
- **Fecha:** 2026-12-10

## Contexto

La tarea 3.7 prueba el analizador con 3–5 repos reales y guarda las salidas como fixtures de tests. Hay que decidir qué se guarda y cómo, con estas restricciones:

- **Licencias:** los repos son de terceros, con licencias MIT, Apache-2.0 y BSD-3, que exigen conservar el aviso.
- **Dependencias:** GitHub indexa los manifiestos del repo (`package.json`, `requirements.txt`, `pyproject.toml`…) en su grafo de dependencias, y Dependabot abriría alertas por las versiones viejas de esos repos (`postgres:9.4`, `elasticsearch==5.5.3`).
- **Secretos:** un `settings.py` real puede llevar valores con forma de secreto, como un `SECRET_KEY` de desarrollo. gitleaks bloquea el commit y la regla es cambiar el dato, no añadir excepciones.
- **Determinismo:** la CI no debe depender de la red ni de que el repo de origen cambie.
- **Seguridad:** el repo descargado es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)), y no se ejecuta `git` sobre él ([ADR-012](012-pipeline-analizador.md)).

## Opciones consideradas

| Opción                                                                                            | A favor                                                                                    | En contra                                                                                  |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| **A) Un JSON por repo con los archivos que leen los detectores (reducidos) + snapshot del grafo** | Regresión real en CI sin red; GitHub no ve manifiestos; pocos KB; se comprueba que es fiel | Reducir `settings.py` cambia el archivo original; hay que mantener el script               |
| B) Los manifiestos como archivos sueltos en una carpeta de fixtures                               | Se leen como en un repo real                                                               | Grafo de dependencias y alertas de Dependabot sobre versiones ajenas; oxfmt los reformatea |
| C) Solo los snapshots del grafo, y un script con red para regenerarlos                            | Nada de terceros en el repo                                                                | La CI no puede volver a generar el grafo: no hay regresión                                 |
| D) Clonar los repos en CI (submódulos o `git clone`)                                              | Datos completos                                                                            | Red en CI, `git` sobre repos ajenos y dependencia de que sigan existiendo                  |

## Decisión

**Opción A.**

- `apps/analyzer/src/test/real-repos/sources.json` lista los repos. De cada uno guarda el commit fijado (SHA completo), el SHA-256 del tarball, la licencia y el motivo por el que está.
- **Script** `pnpm --filter @infra-map/analyzer real-repos [nombre…]`:
  1. Descarga el tarball del commit desde codeload de GitHub, sin `git`, y comprueba el SHA-256.
  2. Lo extrae con `tar` en `.tools/real/<nombre>/`. Nunca se ejecuta nada del repo.
  3. Lee los archivos con `RepoReader` y guarda los que leen los detectores en `<nombre>.files.json`, junto con el texto de la licencia:
     - manifiestos (`package.json`, `pnpm-workspace.yaml`, compose, requirements, `pyproject.toml`): tal cual;
     - `settings.py`: solo las líneas en las que la heurística de Django encuentra algo;
     - lockfiles (`poetry.lock`, `uv.lock`): vacíos, porque solo importa que existan;
     - `.keep` en las carpetas de hasta 2 niveles, para que existan los contextos de `build`.
  4. Analiza el repo completo y el reducido, y **falla si los grafos no son idénticos**.
- **Test** `src/core/real-repos.test.ts`: crea cada fixture en una carpeta temporal y compara el grafo con `<nombre>.graph.json` (`toMatchFileSnapshot`). Comprueba que la fixture solo contiene archivos que leen los detectores.
- La carpeta `real-repos/` queda fuera de oxfmt, para que los snapshots sean byte a byte lo que produce el analizador.
- Repos elegidos:

  | Repo                                  | Licencia     | Qué cubre                                              |
  | ------------------------------------- | ------------ | ------------------------------------------------------ |
  | `t3-oss/create-t3-turbo`              | MIT          | Monorepo TS (pnpm + Turborepo), aristas `import`       |
  | `dockersamples/example-voting-app`    | Apache-2.0   | Compose políglota: Python, Node, .NET, Redis, Postgres |
  | `fastapi/full-stack-fastapi-template` | MIT          | FastAPI + React, compose con variantes, workspace uv   |
  | `wagtail/bakerydemo`                  | BSD-3-Clause | Django con requirements y `settings/`                  |
  | `saleor/saleor`                       | BSD-3-Clause | Django grande (4 700 archivos) con uv, sin compose     |

  No hay repo con Terraform: ningún detector lo lee todavía. Se añadirá cuando exista uno (lente de despliegue, 5.5).

## Consecuencias

- Cualquier cambio de un detector que altere estos grafos se ve en el diff del PR. Para aceptarlo se ejecuta `vitest run -u` y se revisa el snapshot.
- Para cambiar de commit hay que actualizar `commit` y `sha256` en `sources.json` y volver a ejecutar el script. El script se niega a continuar si el reducido no es fiel.
- Las fixtures pesan unos 90 KB en total.
- Si un detector nuevo lee otros archivos, hay que ampliar `fixtureKind` y regenerar. Si no se hace, la comprobación de equivalencia falla.

> **Nota (2026-12-10, PR #9):** CodeQL marcó dos alertas medias en el script: `js/file-access-to-http` (la URL de descarga salía de `sources.json` sin validar) y `js/http-to-file-access` (el tarball descargado se escribía a disco). La primera escondía un fallo real: `name` se usa en rutas que el script borra con `rm -r`, y un `../x` habría borrado fuera de `.tools/real/`. Cambios: `sources.json` se importa como módulo y se valida campo por campo con `parseSources` (nombre, `propietario/repo`, SHA del commit, SHA-256 y licencia con formato estricto; hay test con valores hostiles); la descarga no sigue redirecciones; y el tarball verificado se pasa a `tar` por la entrada estándar, sin guardarlo. Se pierde la caché de descargas: el script vuelve a descargar cada vez.

> **Nota (2026-12-15, tarea 5.3):** la lente de seguridad ([ADR-029](029-lente-seguridad.md)) también lee configuración, así que `fixtureKind` tiene el tipo `config`: se guarda solo si tiene hallazgos, reducido a esas líneas (las demás se vacían para no mover los números de línea). Un `settings.py` con hallazgos se reduce igual. Las líneas con un secreto de severidad `error` se vacían siempre, y esos hallazgos no cuentan al comparar el grafo completo con el reducido. Así un secreto real (bakerydemo tiene una clave de Google de demostración) nunca llega a este repo.

> **Nota (2026-12-15, tarea 5.5):** la lente de despliegue ([ADR-031](031-lentes-datos-despliegue.md)) parsea los Dockerfiles, los workflows y los `.tf` enteros, así que `fixtureKind` los guarda como `copy` (las líneas con un secreto de severidad `error` se siguen vaciando). Los archivos que solo cuentan por su ruta (`Chart.yaml`, `fly.toml`, manifiestos de Kubernetes…) son `presence`: se guardan siempre, reducidos como `config`.

> **Nota (2026-12-16, tarea 5.5, datos):** las migraciones (Django, Prisma, Alembic, Drizzle) son `presence`: se guardan vacías, salvo la línea de `RunSQL`, que la lente cuenta. `schema.prisma` es `copy`. El Python que solo interesa a la lente de datos (o a ninguna) y puede declarar modelos se guarda como **esqueleto** (`modelSkeleton`): cada clase con sus bases, su `Meta` abstracta, su `__tablename__` y sus relaciones, en su línea original si el archivo tiene hallazgos y sin huecos si no. Así saleor no copia más de 700 KiB de modelos. El test acepta los esqueletos sin hallazgos (las bases abstractas), y el script compara el grafo reducido con el completo como siempre; si no coinciden, deja los dos en `.tools/real/<nombre>/`.
