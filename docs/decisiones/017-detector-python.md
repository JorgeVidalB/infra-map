# ADR-017: Detector Python

- **Estado:** Aceptada
- **Fecha:** 2026-12-10

## Contexto

La tarea 3.5 lee los proyectos Python: `requirements.txt`, `pyproject.toml` y el `settings.py` de Django. Cinco puntos condicionan el diseño:

- **TOML.** `pyproject.toml` es TOML. El parser que trae `stack-analyser`, `@iarna/toml`, no tiene cambios desde 2020 ([ADR-013](013-integracion-stack-analyser.md)).
- **Credenciales.** Un `requirements.txt` puede llevar índices privados (`--index-url https://usuario:token@…`) y dependencias por URL ([ADR-009](009-linea-base-seguridad.md)).
- **`settings.py` es código Python.** Nunca se ejecuta y además contiene `SECRET_KEY` y las contraseñas de `DATABASES`.
- **El catálogo Python es pobre.** Tiene 132 reglas, todas con nombres literales que distinguen mayúsculas (`SQLAlchemy`, `sentry_sdk`): `sqlalchemy` o `sentry-sdk` no coinciden. No tiene Flask, FastAPI, psycopg ni redis-py.
- **Tipo de las apps.** Hoy el tipo de un nodo compartido lo pone package-json (prioridad 10). Una app Django con un `package.json` solo para Tailwind saldría `module`. Lo mismo le pasa a un worker del compose sin framework HTTP.

## Opciones consideradas

| Tema                         | Opción                                                                 | A favor                                                         | En contra                                                                   |
| ---------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------- |
| G1 parser TOML               | **`smol-toml` 1.9.1 exacta, con envoltorio y tope de 256 KiB**         | Mantenido, sin dependencias, con provenance, TOML 1.0           | 4 avisos de DoS en su historia (el último, cuadrático, corregido en 1.9.0)  |
| G1 parser TOML               | `@iarna/toml` (ya en el árbol)                                         | Sin dependencias nuevas                                         | Sin cambios desde 2020; nadie corrige sus fallos                            |
| G1 parser TOML               | `toml` 5.0.1                                                           | Muy usado                                                       | 6 avisos altos (2 de contaminación de prototipo), corregidos hace dos meses |
| G1 parser TOML               | Parser propio de un subconjunto                                        | Cero dependencias                                               | TOML no es trivial: riesgo de leer mal                                      |
| G2 `requirements.txt`        | **Formato estricto; sin seguir `-r`**                                  | Nunca lee índices, URLs ni rutas                                | Las dependencias de un `-r` fuera de los nombres conocidos se pierden       |
| G2 `requirements.txt`        | Seguir los `-r`                                                        | Más completo                                                    | Más superficie                                                              |
| G3 `pyproject.toml`          | **PEP 621, PEP 735, Poetry y `dev-dependencies` de uv**                | Cubre los gestores habituales                                   | Pipenv, PDM y los workspaces de uv quedan fuera                             |
| G4 `settings.py`             | **Literales de una lista cerrada → tecnologías de la app**             | No copia nada; coste lineal, sin regex                          | No distingue ramas `if` ni `dj-database-url`                                |
| G4 `settings.py`             | Además, aristas hacia la BD del compose                                | Más relaciones                                                  | Exige leer hosts, que son valores                                           |
| G4 `settings.py`             | No leerlo                                                              | Cero riesgo                                                     | Se pierde el motor de BD                                                    |
| G5 huecos del catálogo       | **Índice normalizado (PEP 503) + tabla propia corta**                  | Flask y FastAPI se reconocen; `sqlalchemy` coincide             | Tabla que mantener (un test avisa si el catálogo la duplica)                |
| G5 huecos del catálogo       | Solo el catálogo / esperar al override (3.6)                           | Nada que mantener                                               | Flask y FastAPI salen `module`                                              |
| G6 tipo en nodos compartidos | **`module` no pisa un tipo concreto (solo en detectores automáticos)** | Arregla Django + Tailwind y el worker del compose con una regla | Cambia el ensamblador ([ADR-012](012-pipeline-analizador.md), nota fechada) |
| G6 tipo en nodos compartidos | Python con más prioridad que package-json                              | Simple                                                          | Una app Node con un `pyproject` de herramientas pasaría a Python            |
| G7 qué carpetas cuentan      | **`isLikelyApp` ([ADR-015](015-detector-monorepo.md))**                | Coherente con npm y compose                                     | Una app en `docs/` se pierde                                                |

## Decisión

Se eligen las opciones en negrita.

- **G1 — TOML** (`core/manifest/toml.ts`, `parseToml`):
  - `smol-toml` 1.9.1 con versión exacta. `pnpm audit` queda limpio y el paquete no pide scripts de instalación.
  - Tope propio de 256 KiB (en bytes UTF-8): el parser es síncrono y el plazo de 60 s no lo corta.
  - Los errores se tragan y sus mensajes nunca se propagan.
  - Comprobado con tests:
    - devuelve objetos sin prototipo: `__proto__` y `constructor.prototype` no contaminan `Object.prototype`;
    - las entradas de sus avisos (anidamiento, miles de comentarios, claves con puntos, `[[x]]` repetidos, enteros enormes) terminan en milisegundos.
- **G2 — `requirements.txt`** (`core/manifest/python.ts`):
  - **Archivos:** `requirements.txt`, `requirements[-_.]*.txt` y `requirements/*.txt`; los de `requirements/` son de la carpeta padre. Los nombres con `dev`, `test`, `lint`, `docs`, `local`, `typing` o `ci` son de desarrollo.
  - **Formato:** se unen las continuaciones `\` y se quitan los comentarios. Se descartan:
    - las líneas que empiezan por `-` (`-r`, `-c`, `-e`, `--index-url`…);
    - las opciones al final de la línea (`--hash`);
    - las rutas, las URLs, `git+…` y las variables.
  - **Lo que se copia:** de cada requisito, el nombre (PEP 508, como mucho 100 caracteres) y un único especificador PEP 440 simple. De `nombre @ url`, solo el nombre.
  - **Topes:** 5 000 líneas y 1 000 caracteres por línea lógica.
- **G3 — `pyproject.toml`:**
  - **Ejecución:** `[project].dependencies`, los extras que no son de desarrollo y `[tool.poetry.dependencies]`.
  - **Desarrollo:** los extras de desarrollo, `[dependency-groups]`, `[tool.uv].dev-dependencies`, `[tool.poetry.dev-dependencies]` y los grupos de Poetry.
  - **Nunca se leen** `[[tool.poetry.source]]` ni los valores `git`, `url` o `path` de una dependencia (solo su nombre, sin versión).
  - Un `pyproject` sin `[project]`, sin `[tool.poetry]` y sin dependencias (solo configuración de herramientas) no crea nodo.
- **G4 — `settings.py`** (`core/manifest/django.ts`):
  - Se leen `settings.py` y `settings/*.py`, y se asignan a la app Python más cercana por encima.
  - Se busca con `includes`, entre comillas, una lista cerrada de prefijos: motores de PostgreSQL (y PostGIS), MySQL y SQLite, y cachés Redis (`django.core.cache.backends.redis`, `django_redis.cache`) y Memcached.
  - Se saltan las líneas que empiezan por `#`. Solo sale la clave de tecnología.
- **G5 — Catálogo:**
  - El adaptador construye un índice por nombre normalizado (PEP 503) a partir de `dependencies.list.python`, que es API pública. `sanitizeDependencyNames` admite el ecosistema `python`.
  - `core/tech/python-extra.ts` añade Flask, FastAPI y uv, y asigna drivers a sus tecnologías: psycopg, psycopg2 y asyncpg → PostgreSQL; redis y django-redis → Redis; pika → RabbitMQ; kafka-python y confluent-kafka → Kafka; boto3 → AWS; motor → MongoDB; aiomysql → MySQL.
  - `django`, `flask` y `fastapi` entran en `BACKEND_KEYS`.
- **G6 — Nodos:**
  - Un contenedor `app:<carpeta>` por app, con Python siempre como tecnología. Poetry se añade si hay `[tool.poetry]` o `poetry.lock`, y uv si hay `uv.lock` (solo se mira si el archivo existe).
  - Prioridad 8, entre docker-compose (5) y package-json (10).
  - El tipo lo deciden las dependencias de ejecución y `settings.py`, no las de desarrollo (D3 de [ADR-014](014-detector-package-json.md)).
  - La versión solo se copia si el paquete es la propia tecnología (`django` → Django). La de un driver no es la de su servicio: `psycopg2==2.9.9` no es la versión de PostgreSQL.
  - **Ensamblador:** en los detectores automáticos (prioridad ≤ 99), `module` no pisa un tipo más concreto. El override del usuario (3.6) sí puede ponerlo.
- **G7 — Carpetas:** `isLikelyApp` para manifiestos y `settings.py`. Sin aristas entre paquetes Python.
- **Contrato:** sin cambios (sigue en 0.2.0).

**Cambio en la implementación (G3, nombre del proyecto).** El nombre aprobado era "`project.name` o `tool.poetry.name` si cumple PEP 508". La regresión de seguridad mostró que un token con forma de GitHub (`ghp_…`) **es** un nombre PEP 508 válido, así que llegaba al grafo. Ahora el nombre también tiene que estar en minúsculas, como en npm; si no, se usa la carpeta. Los nombres de las dependencias no tienen este riesgo: al grafo solo llega el nombre de tecnología del catálogo.

## Consecuencias

- El worker Python del compose (`build: ./worker`) ya no sale vacío: se fusiona con su `app:worker` y gana Python, Celery, Redis, etc.
- Una app Django con un `package.json` de herramientas sigue siendo `backend`. Su nombre visible sale del `package.json` (prioridad 10).
- La tabla propia hay que revisarla al actualizar `stack-analyser`. Un test falla si el catálogo ya trae alguna de sus entradas o si alguna regla Python deja de ser un nombre literal.
- **Riesgo residual:** un token en minúsculas que además cumpla las reglas de nombre de npm o PyPI podría llegar al grafo como nombre de un contenedor. Afecta por igual a npm y a Python. Se revisa en la 3.8 (por ejemplo, con un filtro de formas de secreto conocidas).
- Pendiente para la 3.7–3.8:
  - la versión de un driver npm (`pg: "8"` → Postgres 8) sigue copiándose; la regla de G6 se podría aplicar también a npm;
  - Pipenv, PDM, los workspaces de uv y las aristas entre paquetes Python;
  - ver si `settings.py` con `dj-database-url` es frecuente en repos reales.

> **Nota (2026-12-11, correcciones de la 3.8):** la raíz de un workspace de uv (`[tool.uv.workspace]`) **sin** `[project]` ya no crea `app:.`. Sus tecnologías (Python, uv y las de `[dependency-groups]`) van al nodo sistema, como D1 de [ADR-014](014-detector-package-json.md) con la raíz de un workspace npm. En full-stack-fastapi-template, el `pyproject.toml` raíz solo tenía `dependency-groups` y creaba un `app:.` falso. Si la raíz tiene `[project]`, uv la trata como miembro del workspace y sigue siendo una app. Los `members` del workspace no se leen: cada miembro sigue siendo una app por su propio manifiesto.

> **Nota (2026-12-11, revisión de la 3.8, P1 y P3):**
>
> - **Riesgo residual de los nombres, cerrado.** Un nombre de proyecto también tiene que pasar `isSafeName` (`core/secrets.ts`): no puede tener forma de secreto conocida (`looksLikeSecret`, [ADR-019](019-override-infra-map-yaml.md)) ni una serie de 24 o más letras y dígitos seguidos que mezcle ambos (un token hexadecimal o base36 sin prefijo). Si no lo pasa, se usa la carpeta. Se aplica igual a npm ([ADR-014](014-detector-package-json.md)) y a los servicios de compose ([ADR-016](016-detector-docker-compose.md)).
> - **Versión de un cliente que se llama como su servicio.** Además de la regla del mismo nombre (G6), la versión no se copia si la tecnología es de una categoría de servicio remoto (`SERVICE_TYPES` en `core/tech/kind.ts`: `db`, `queue`, `storage`, `cloud`, `hosting`, `saas`, `monitoring`, `analytics`, `auth`, `payment`, `ai`, `communication`, `notification`, `collaboration` y `cms`). `elasticsearch==5.5.3` ya no es Elasticsearch 5.5.3 (bakerydemo). La versión del servicio llega por la imagen de docker-compose. Pérdida aceptada: Celery es `queue` en el catálogo y pierde su versión. Opciones descartadas: la regla del mismo nombre sola (no lo resuelve) y una lista de drivers concretos (siempre faltaría alguno).
