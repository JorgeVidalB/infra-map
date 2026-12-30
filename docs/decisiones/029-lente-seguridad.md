# ADR-029: Lente de seguridad

- **Estado:** Aceptada
- **Fecha:** 2026-12-15

## Contexto

La tarea 5.3 es la segunda lente, sobre la etapa del [ADR-028](028-lente-comunicacion.md) y el motor del [ADR-027](027-analisis-de-codigo.md). El roadmap pide cuatro cosas: librerías de auth, manejo de tokens, secretos en código y dependencias vulnerables. Condiciones de partida:

- El analizador no lee ningún lockfile. Los detectores guardan rangos (`^5.0.0`), no versiones exactas, así que ninguna base de vulnerabilidades se puede consultar con lo que hay.
- `SECRET_SHAPES` (`core/secrets.ts`) ya existía como red de seguridad: un texto libre con forma de secreto no llega al grafo ([ADR-019](019-override-infra-map-yaml.md), H5).
- En el catálogo de stack-analyser, el tipo `auth` solo tiene 16 proveedores SaaS (Auth0, Clerk, Cognito, Better Auth…). Faltan `passport`, `jsonwebtoken`, `PyJWT`, `django-allauth` y otras.
- `warn` y `error` cambian el estado de los nodos en el visor: es la peor severidad de los hallazgos del nodo y de sus descendientes.

## Opciones consideradas

| Tema                        | Opción                                       | A favor                                      | En contra                                                                                                       |
| --------------------------- | -------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| S1 dependencias vulnerables | API de OSV desde la CLI                      | Gratis, datos al día                         | Envía nombres y versiones a un tercero (incluidos paquetes privados); red en la CLI y en la CI; no determinista |
| S1 dependencias vulnerables | Base de OSV descargada o incluida            | Sin red ni terceros; determinista si se fija | Decenas a cientos de MB; hay que actualizarla y verificarla; desactualizada da falsos negativos sin avisar      |
| S1 dependencias vulnerables | Grafo de dependencias de GitHub o Dependabot | Gratis; GitHub ya tiene el código            | Exige permisos de la GitHub App (decisión diferida); no sirve en la CLI; no determinista                        |
| S1 dependencias vulnerables | **Dejarlo para la fase 7**                   | Sin coste ni riesgo ahora                    | La lente no cubre esta parte todavía                                                                            |
| S2 dónde buscar secretos    | Solo código                                  | Mínimo                                       | Se pierde lo más habitual: `.env`, YAML, workflows                                                              |
| S2 dónde buscar secretos    | **Código y configuración**                   | Cubre lo habitual                            | Más lecturas                                                                                                    |
| S4 librerías de auth        | Solo el catálogo                             | Ya existe                                    | Solo los 16 SaaS                                                                                                |
| S4 librerías de auth        | Imports en el código                         | Más preciso                                  | Repite lo que dicen los manifiestos y gasta presupuesto                                                         |
| S4 librerías de auth        | **Manifiestos: catálogo y lista propia**     | Determinista y barato                        | Hay que mantener la lista                                                                                       |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-15).

- **S1 — Dependencias vulnerables: fase 7.** Las tres fuentes necesitan antes leer los lockfiles (tarea nueva en el roadmap). La API de OSV y GitHub rompen "mismo commit, mismo grafo", y GitHub depende de la GitHub App. La fuente se decide en la 7.1. Lo más probable es consultar desde el servidor y guardar en `analysis` la fecha de la consulta.
- **S2 — Secretos en el código.**
  - **Formas:** `SECRET_SHAPES` pasa a ser una lista con id, etiqueta y severidad. `looksLikeSecret` sigue igual, y la clave de Stripe se separa en `stripe-key` (`live`) y `stripe-test-key`. `hasRandomRun` no se usa para detectar, porque los hashes y los ids darían demasiados falsos positivos.
  - **Búsqueda:** por texto, línea a línea, y no con el AST. Un secreto en un comentario también es una fuga.
  - **Archivos:**
    - el código, también el que está fuera de los contenedores;
    - `.env` y `.env.*`;
    - las extensiones `.yaml`, `.yml`, `.json`, `.toml`, `.ini`, `.properties`, `.cfg` y `.conf`;
    - los `Dockerfile`;
    - `.github/workflows/`.
  - **Lo que se salta:** los tests y fixtures (`test/`, `tests/`, `__tests__/`, `fixtures/`, `__fixtures__/`, `__mocks__/`, `testdata/`), el resto de carpetas ocultas, los lockfiles y los archivos con líneas de más de 1 000 caracteres.
  - **Lectura:** `scanCode` recibe la opción `text`. Lee esos archivos con los mismos límites y pasa el texto antes de parsear el código. Así cada archivo se lee una sola vez por lente.
  - **Hallazgo:** `security/secret-<forma>`, con el tipo, el archivo y la línea. Nunca el valor, ni un fragmento, ni la columna. Su dueño es el contenedor más profundo que contiene el archivo, o el sistema si no hay ninguno.
  - **`.env` local** (no `.env.example`, `.sample`, `.template`, `.dist` ni `.defaults`): `security/env-file` (`warn`), sin leer sus valores. Un secreto dentro baja a `warn`: ahí es lo esperable, y el riesgo es que esté versionado. El analizador no lee `.gitignore` ni ejecuta `git` ([ADR-009](009-linea-base-seguridad.md)), así que el mensaje pide comprobarlo.
  - **gitleaks:** protege este repo; la lente informa sobre el repo analizado. No es una dependencia. Los tests construyen los secretos falsos en tiempo de ejecución.
- **S3 — Manejo de tokens** (`lens/security/rules.ts`, reglas como datos y mensajes fijos):

  | Regla                       | Lenguaje | Severidad | Qué busca                                                                                           |
  | --------------------------- | -------- | --------- | --------------------------------------------------------------------------------------------------- |
  | `token-in-web-storage`      | JS/TS    | warn      | `localStorage`/`sessionStorage.setItem` con una clave de token                                      |
  | `token-cookie-from-js`      | JS/TS    | warn      | `document.cookie = "token=…"`                                                                       |
  | `cookie-without-httponly`   | JS/TS    | warn      | `res.cookie`/`reply.setCookie` de un token sin `httpOnly: true`                                     |
  | `cookie-without-secure`     | JS/TS    | warn      | Lo mismo con `secure: false`                                                                        |
  | `jwt-hardcoded-secret`      | JS/TS/Py | error     | `jsonwebtoken.sign/verify`, `jwt.encode/decode` con un literal como clave                           |
  | `jwt-verification-disabled` | Py       | error     | `jwt.decode` con `options={"verify_signature": False}` o `verify=False`                             |
  | `jwt-none-algorithm`        | JS/TS/Py | error     | `algorithm(s)` con `"none"`                                                                         |
  | `tls-verification-disabled` | JS/TS/Py | warn      | `verify=False` (requests, httpx), `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED = "0"` |
  | `django-insecure-cookie`    | Py       | warn      | `SESSION_COOKIE_HTTPONLY`, `SESSION_COOKIE_SECURE` o `CSRF_COOKIE_SECURE = False` en un módulo      |
  - **Nombre de token:** tiene una palabra entera de la lista (`token`, `jwt`, `auth`, `session`, `sid`, `secret`, `password`, `bearer`…), en camelCase, snake_case o kebab-case. `authToken` cuenta, `author` no.
  - **Imports:** un módulo que se sigue (`jsonwebtoken`, `jwt`, `jose`, `requests`, `httpx`) tiene que venir de un import, ahora también con nombre (`import { sign } from "jsonwebtoken"`). Los globales (`localStorage`, `document`, `res`) cuentan sin él.
  - **Solo literales:** unas opciones de cookie que no son un objeto literal, o que tienen `...`, no se juzgan.
  - La resolución de imports y la lectura de literales pasan a `lens/syntax.ts`, compartido con la lente de comunicación, que no cambia de comportamiento.

- **S4 — Librerías de auth.**
  - Los detectores `package-json` y `python` publican las dependencias de ejecución de cada contenedor (`dependencies`, como `hostAliases`), que no van al grafo. La lente compara esos nombres con el catálogo (`type: auth`) y con `AUTH_LIBRARIES` (13 de npm y 13 de PyPI).
  - **Hallazgo:** `security/auth-library` (`ok`), uno por librería y contenedor, con el nombre visible del catálogo o de la lista.
- **S5 — Severidades.**
  - `error`: la regla por sí sola demuestra el problema (un secreto con forma inequívoca, la verificación de JWT anulada, una clave JWT literal).
  - `warn`: una práctica arriesgada que puede estar justificada (tokens en el almacenamiento web, cookies sin flags, TLS desactivado, un `.env` local, claves de prueba de Stripe, URLs con usuario y contraseña).
  - `ok`: información, como una librería de auth.
  - Ante la duda, `warn`: un falso `error` pone en rojo toda la rama.
- **S6 — Límites, pruebas, contrato y web.**
  - **Límites:** los de `DEFAULT_CODE_LIMITS`, que la configuración también consume. Como mucho 20 secretos por archivo y 200 hallazgos por nodo.
  - **Pruebas:**
    - tests por regla y por forma de secreto, con negativos;
    - que ningún valor llegue al grafo ni a los avisos;
    - los límites y el determinismo.
  - **Contrato:** sin cambios (`lens: security`, las tres severidades y `ruleId` ya existían).
  - **Web:** sin cambios.

## Cambios respecto a lo aprobado

- **Fixtures de repos reales.** Lo aprobado decía "nunca se guarda un archivo con un secreto: el script falla". Pero bakerydemo tiene una clave de API de Google de demostración en `settings/base.py`, y con esa regla no habría fixture de bakerydemo. Ahora el script hace esto:
  - vacía la línea de cada secreto de severidad `error` antes de guardar el archivo;
  - excluye esos hallazgos al comparar el grafo completo con el reducido.

  El secreto sigue sin llegar a este repo, y gitleaks sigue siendo la segunda red. La configuración con hallazgos se guarda reducida a esas líneas, y las demás se vacían para que los números de línea no cambien. Un `settings.py` con hallazgos se reduce igual (nota en el [ADR-018](018-fixtures-repos-reales.md)).

## Consecuencias

- **Repos reales:**

  | Repo                        | Hallazgos de seguridad                                                                                                |
  | --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
  | create-t3-turbo             | Better Auth en cuatro contenedores                                                                                    |
  | full-stack-fastapi-template | `access_token` en `localStorage`, `.env` versionado (con una URL con credenciales) y PyJWT                            |
  | saleor                      | `jwt.decode` sin verificar la firma (intencionado: solo mira el emisor) y URLs con credenciales en CI y `settings.py` |
  | bakerydemo                  | Clave de Google en `settings.py` (excluida de la fixture) y una URL con credenciales en compose                       |
  | example-voting-app          | Una URL con credenciales                                                                                              |

- **Falsos positivos conocidos:** las URLs de ejemplo en comentarios (`postgres://usuario:clave@db`) salen como `warn`. El propio ejemplo de infra-map tiene tres, en la documentación de `secrets.ts` y `manifest/python.ts`. Filtrarlas necesitaría distinguir comentarios en la búsqueda por texto, o reconocer valores de ejemplo.
- **Fuera por ahora:** dependencias vulnerables (S1), secretos sin forma reconocible (contraseñas cualquiera), cookies de otras librerías (`cookies.set`, `next/headers`) y opciones que llegan por variables.
- La CLI no crece: sin dependencias nuevas.
- **2026-12-30:** las claves de JWT y de sesión se siguen hasta su constante en el mismo archivo ([ADR-067](067-falso-verde.md)).
