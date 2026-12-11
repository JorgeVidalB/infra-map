# ADR-016: Detector de `docker-compose` y aristas `depends`

- **Estado:** Aceptada
- **Fecha:** 2026-12-10

## Contexto

La tarea 3.4 lee los archivos docker-compose para detectar servicios, puertos, bases de datos y relaciones. Tres puntos condicionan el diseño:

- Un compose suele llevar credenciales en `environment`, `env_file`, `secrets` o `command` ([ADR-009](009-linea-base-seguridad.md)).
- `depends_on` dice que un servicio necesita a otro, pero no por qué protocolo. El contrato 0.1.0 solo tenía tipos de arista con protocolo (`https`, `sql`, `queue`…).
- El catálogo de `stack-analyser` reconoce imágenes Docker (267 reglas), pero solo por su nombre exacto: `postgres` sí, `postgres:16-alpine` o `library/postgres` no.

## Opciones consideradas

| Tema                              | Opción                                                                | A favor                         | En contra                                          |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------- |
| F1 aristas de `depends_on`        | **Tipo `depends` en el contrato (0.2.0); `sql` o `queue` si se sabe** | Honesto; no pierde relaciones   | Cambia el contrato (compatible: valor nuevo)       |
| F1 aristas de `depends_on`        | Tipos actuales aproximados (ej. `https` con etiqueta)                 | Sin cambiar el contrato         | El grafo afirma un protocolo que no conoce         |
| F1 aristas de `depends_on`        | Solo aristas con tipo claro                                           | Sin cambiar el contrato         | Se pierden relaciones reales (API → Redis)         |
| F2 puertos publicados             | **En la descripción, con formato estricto**                           | Útil y sin riesgo               | Texto, no un campo estructurado                    |
| F2 puertos publicados             | Además, hallazgo de seguridad si una BD se publica                    | Valor inmediato                 | Adelanta la lente de seguridad (fase 5) sin diseño |
| F3 relaciones por variables       | Leer solo el host de `DATABASE_URL` y similares                       | Más relaciones                  | Exige leer valores que suelen llevar secretos      |
| F3 relaciones por variables       | **No en la 3.4**                                                      | Ni una lectura de `environment` | Se pierden relaciones no declaradas                |
| F4 `include`/`extends`/`profiles` | Seguir los archivos referenciados                                     | Más completo                    | Más superficie de ataque por algo poco común       |
| F4 `include`/`extends`/`profiles` | **Ignorarlos**                                                        | Simple                          | Repos que dependen de `include` salen incompletos  |

## Decisión

Se eligen las opciones en negrita.

- **Contrato 0.2.0:** se añade el tipo de arista `depends`, para dependencias sin protocolo conocido. Es un valor nuevo en un enum, así que solo sube la versión menor. Los grafos 0.1.0 siguen siendo válidos.
- **Archivos:**
  - Se leen `compose.y(a)ml`, `docker-compose.y(a)ml` y sus variantes (`docker-compose.override.yml`, `compose.prod.yaml`…), fuera de carpetas de pruebas, ejemplos, docs u ocultas (heurística de [ADR-015](015-detector-monorepo.md)).
  - Se parsean con `parseYaml`.
  - En una misma carpeta, primero los archivos base y después las variantes: lo posterior sobrescribe `image` y `build`, y puertos y dependencias se suman.
- **Campos leídos:** solo `image`, `build`, `ports`, `depends_on` y `links`. Nunca `environment`, `env_file`, `secrets`, `command` ni `labels`.
- **Nodos:**
  - Un servicio con `build` local es la app de esa carpeta (`app:<carpeta>`). Así se fusiona con el contenedor de `package.json` o de Python (3.5) en lugar de duplicarlo.
  - Se ignoran los `build` remotos (`https://`, `git@…`), absolutos, con variables, fuera de la raíz o hacia carpetas no indexadas. Esos servicios se tratan como servicios normales.
  - Los demás servicios son nodos `svc:<carpeta>/<servicio>`. Su tecnología sale del catálogo tras normalizar la imagen: sin registro, `library/`, etiqueta ni digest. La etiqueta se guarda como versión si pasa `safeVersion` ([ADR-014](014-detector-package-json.md)).
  - Las categorías `db`, `storage` y `queue` dan nodos `database` (como Redis en el ejemplo Nova Store); el resto, `backend`.
  - Prioridad del detector: 5. En un nodo compartido, el nombre y el tipo de `package-json` (prioridad 10) mandan.
- **Puertos:**
  - Se aceptan la sintaxis corta (`[ip:][publicado:]destino[/protocolo]`) y la larga (`target`, `published`, `protocol`), con números entre 1 y 65535 y rangos crecientes. La IP se valida pero no se copia.
  - Como mucho 20 puertos por servicio.
  - Van a la descripción del nodo: `Puertos: 8080→80, 5432`.
- **Aristas** (`depends_on` y `links`):
  - `sql` si el destino es una base relacional (PostgreSQL, MySQL, MariaDB, SQL Server, CockroachDB, TiDB, TimescaleDB, Percona);
  - `queue` si es un broker (categoría `queue`);
  - `depends` en otro caso.
  - La etiqueta indica de dónde salió (`depends_on` o `links`). Una arista por par de nodos.

## Consecuencias

- El grafo muestra la topología de ejecución: apps, bases de datos, brokers y quién depende de quién, y lo une con lo que se detectó en los manifiestos.
- La web (fase 4) tiene que dibujar `depends` como una relación genérica, por ejemplo con una línea discontinua y sin protocolo.
- Limitaciones conocidas, que se revisarán con los repos reales de la 3.7:
  - sin `include` ni `extends`;
  - imágenes propias (`ghcr.io/org/app`) sin tecnología;
  - relaciones que solo aparecen en variables de entorno, que quedan para la lente de comunicación (fase 5).
- Las `Dockerfile` sueltas (sin compose) no se leen: se decidirá en la lente de despliegue (5.5).

> **Nota (2026-12-11, correcciones de la 3.8):** dos cambios tras los repos reales de la 3.7 ([ADR-018](018-fixtures-repos-reales.md)):
>
> - **Variantes de pruebas.** Se ignoran las variantes cuyo sufijo contiene `test`, `tests`, `testing`, `e2e` o `ci` (`docker-compose.test.yml`, `compose.e2e-local.yaml`). En example-voting-app, `result/docker-compose.test.yml` duplicaba `db` y `redis` y añadía `sut`. Las variantes `override`, `dev`, `prod` o `images` se siguen leyendo, porque describen la topología real.
> - **`dockerfile` en una subcarpeta.** Se lee `build.dockerfile` (solo rutas locales, sin `:` ni `${`) para decidir de qué app es el servicio: se sube desde la carpeta del `dockerfile` hasta el contexto y se elige la primera carpeta con un manifiesto (`package.json`, `pyproject.toml` o `requirements*.txt`) que pase `isLikelyApp`. Si ninguna lo tiene, o si el `dockerfile` sale del contexto, la app es el contexto. Así, `context: .` con `dockerfile: backend/Dockerfile` es `app:backend` (full-stack-fastapi-template), y `docker/api.Dockerfile` no crea una app `docker/`. Solo se consulta el índice: el `Dockerfile` no se lee ni su ruta llega al grafo.
> - Limitación: un servicio de pruebas con `dockerfile` en la carpeta de una app (el `playwright` de full-stack-fastapi-template) se fusiona con esa app y le aporta puertos y aristas.

> **Nota (2026-12-11, revisión de la 3.8, P1):** el formato de nombre de servicio de Compose admite un token `ghp_…` de 40 caracteres, y ese nombre llega al id y al nombre del nodo. Ahora un servicio también tiene que pasar `isSafeName` ([ADR-017](017-detector-python.md), nota de la misma fecha). Si no lo pasa, el servicio se ignora, junto con las dependencias que lo nombran.
