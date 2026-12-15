# ADR-028: Lente de comunicación

- **Estado:** Aceptada
- **Fecha:** 2026-12-15

## Contexto

La tarea 5.2 es la primera lente que lee código, con el motor del [ADR-027](027-analisis-de-codigo.md): AST con tree-sitter en WASM y reglas como consultas. Busca clientes HTTP, URLs base y endpoints consumidos. Condiciones de partida:

- Los detectores corren cada uno por separado, sin ver lo que producen los demás, y en orden de `id` ([ADR-012](012-pipeline-analizador.md)). Un detector `communication` correría antes que los de manifiestos y gastaría su presupuesto de lectura.
- Los contenedores ya traen su carpeta en `location.path` (`apps/web/`), así que se puede saber a qué contenedor pertenece cada archivo.
- Las gramáticas declaran un script `install` (node-gyp) para su módulo nativo, que no se usa. `tree-sitter-typescript` 0.23.2 trae su propia copia de `tree-sitter-javascript` 0.23.
- El contrato no tiene un tipo de arista para HTTP sin TLS: solo `https`.

## Opciones consideradas

| Tema              | Opción                                                                   | A favor                                                                                  | En contra                                                   |
| ----------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| L1 dónde corre    | **Etapa de lentes después de los detectores, con los nodos ensamblados** | Sabe a qué contenedor va cada archivo; lee después de los manifiestos; sirve a 5.3 y 5.5 | Cambia el pipeline                                          |
| L1 dónde corre    | Un detector más                                                          | Sin cambios en el pipeline                                                               | Repite la lógica de las apps; lee antes que los manifiestos |
| L6 hosts externos | **Nodo `external:<host>` con arista**                                    | El nivel 1 muestra los servicios de terceros (Stripe, Slack)                             | Más nodos; hace falta un tope                               |
| L6 hosts externos | Solo hallazgos                                                           | Grafo más pequeño                                                                        | El diagrama no enseña con quién habla el sistema            |
| L6 endpoints      | **Hallazgos sobre el contenedor**                                        | Diagrama limpio; el detalle va en el panel                                               | No se navega a un endpoint                                  |
| L6 endpoints      | Nodos `endpoint` de nivel 4                                              | Navegables                                                                               | Un nodo por endpoint llena el diagrama                      |
| L7 HTTP sin TLS   | **Tipo de arista `http` (contrato 0.4.0)**                               | No se llama `https` a una conexión en texto plano                                        | Cambio de contrato (minor)                                  |
| L7 HTTP sin TLS   | `https` con la etiqueta "HTTP"                                           | Sin cambio de contrato                                                                   | El tipo de arista sería falso                               |

## Decisión

Se eligen las opciones en negrita.

- **L1 — Etapa de lentes** (`core/lens/`): `analyze` ensambla primero lo de los detectores y pasa esos nodos a las lentes (`Lens { id, priority, analyze(ctx) }`). Lo que devuelven entra en el ensamblado final. Las lentes corren en serie, en orden de `id`, y una que falla se aísla con el aviso `lens-failed`, que solo da el tipo de error. Una lente se espera siempre hasta el final: mira la señal en cada archivo y el parser no se libera mientras ella lo usa.
  - **Alias de host:** los detectores pueden publicar `hostAliases` (host → nodo), que no van al grafo. El de docker-compose publica el nombre de cada servicio: así `http://backend:8000` llega a `app:api` aunque el nodo se llame distinto. Un nombre que en dos carpetas apunta a nodos distintos es ambiguo y no se publica.
- **L2 — Dependencias** (versiones exactas): `web-tree-sitter` 0.27.3, `tree-sitter-javascript` 0.25.0, `tree-sitter-typescript` 0.23.2 y `tree-sitter-python` 0.25.0. Las tres gramáticas tienen `false` en `allowBuilds` y no se instala `tree-sitter` nativo. Comprobado antes de escribir código: 0.27.3 carga las cuatro gramáticas (ABI 14 y 15). El adaptador (`core/code/parser.ts`) es el único módulo que importa `web-tree-sitter`. Carga el `.wasm` de cada paquete con `createRequire().resolve` y libera cada árbol al terminar.
- **L3 — Archivos** (`core/code/files.ts`):
  - Extensiones `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.tsx` y `.py`, solo dentro de un contenedor: el nodo más profundo cuya carpeta contiene el archivo.
  - Se saltan:
    - los tests (`*.test.*`, `*.spec.*`, `__tests__/`, `test/`, `tests/`, `test_*.py`, `*_test.py`, `conftest.py`);
    - `*.d.ts` y `*.min.js`;
    - las carpetas ocultas (`.semgrep/`, `.github/`);
    - los archivos con alguna línea de más de 1 000 caracteres.
- **L4 — Límites** (`DEFAULT_CODE_LIMITS`), dentro de los del ADR-012:

  | Límite                         | Valor   |
  | ------------------------------ | ------- |
  | Archivos de código             | 5 000   |
  | Tamaño por archivo             | 256 KiB |
  | Bytes de código en total       | 32 MiB  |
  | Parseo y consultas por archivo | 2 s     |
  | Llamadas por archivo           | 50      |
  | Hallazgos por nodo             | 200     |
  | Nodos externos por grafo       | 50      |

  Al pasar uno, el resultado es parcial (`truncated`) y sale el aviso `code-limit`. Un archivo que no se puede analizar se salta con `code-skipped`, que solo da el motivo.

- **L5 — Reglas** (`lens/communication/rules.ts`), como datos: cada una dice qué llamadas cuentan, con el nombre ya resuelto por los imports del archivo, y qué representa el literal.
  - **JS/TS:** `fetch` (también `node-fetch` y `cross-fetch`), `axios(…)`, `axios.get/post/…`, las instancias de `axios.create()`, `axios.create({ baseURL })` y `new WebSocket(…)`.
  - **Python:** `requests.*`, `httpx.*`, `httpx.Client` y `httpx.AsyncClient(base_url=…)`, y `aiohttp.ClientSession(base_url=…)`.
  - El objeto de una llamada tiene que venir de un import (o de `require`): `axios.get` sin importar `axios` no cuenta. Un nombre importado de otro módulo tapa a un global con su nombre (`import fetch from "./x"`).
  - Solo literales. En plantillas y f-strings, cada expresión pasa a ser `{}`.
- **L6 — Salida:**
  - **Hallazgos** `communication`, severidad `ok`, sobre el contenedor, con archivo y línea y con `ruleId` por regla. Uno por endpoint, URL base o WebSocket distinto.
  - **URLs** (`lens/communication/urls.ts`):
    - esquemas `http`, `https`, `ws` y `wss`, o rutas que empiezan por `/`;
    - se quitan las credenciales, la query string y el fragmento;
    - host válido y en minúsculas; sin IPv6;
    - rutas con `A-Za-z0-9._~/{}:-`, de 200 caracteres como máximo;
    - se descartan si tienen forma de secreto o una serie aleatoria larga.
  - **Aristas**, solo si el host se resuelve con certeza:
    - a un alias, como un servicio de compose;
    - a un nodo `external:<host>`, si el host tiene dominio y no es una IP, `localhost`, un dominio de ejemplo ni un TLD reservado (`.test`, `.local`, `.internal`…).
  - **Tipo de arista** según el esquema: `https`, `http` o `websocket`, con el esquema como etiqueta.
- **L7 — Contrato 0.4.0:** tipo de arista `http`.
- **L8 — Pruebas:**
  - Tests sintéticos por regla, con:
    - comentarios y cadenas que no son llamadas;
    - módulos sin importar;
    - tests y archivos minificados;
    - secretos en URLs, rutas y credenciales;
    - todos los límites;
    - el plazo por archivo, el determinismo y una lente que falla.
  - La regresión de seguridad general ([ADR-009](009-linea-base-seguridad.md)) incluye código con secretos.
  - Las fixtures de repos reales guardan completo un archivo de código solo si una lente encontró algo en él.
- **L9 — Web:** la arista `http` se pinta con el color de atención y la leyenda dice "HTTP sin TLS".

**Cambio respecto a lo aprobado (nivel de los externos).** El diseño no decía en qué nivel van los nodos `external:<host>`, y el ensamblador cuelga del sistema todo nodo sin padre: Stripe aparecía _dentro_ del sistema, en el nivel 2. En C4, y en el ejemplo del contrato (`nova-store`), un servicio externo va en el nivel 1, junto al sistema. Ahora el ensamblador deja en el nivel 1 cualquier `external` o `actor` sin `parentId`, venga de una lente, de un detector o del override del usuario. Con `parentId`, se respeta. Notas en el [ADR-012](012-pipeline-analizador.md) y en el [ADR-019](019-override-infra-map-yaml.md).

## Consecuencias

- **Cobertura en repos reales:** en los 5 repos de las fixtures, la lente no encuentra nada. Allí las URLs llegan por variables o configuración (`fetch(this.url)`, `baseURL: import.meta.env.VITE_API_URL`, `requests.post(url)`), y las reglas solo leen literales. Los tests sintéticos cubren las reglas. Para ganar cobertura real habría que seguir constantes y variables de entorno: es una tarea aparte, no un ajuste de esta.
- **Fuera por ahora:** GraphQL, tRPC, gRPC, ky, got, ofetch, `requests.Session` y las instancias de axios exportadas desde otro archivo. Cada una es una regla más o un paso más en la resolución de nombres.
- El parseo es síncrono: el plazo global de 60 s solo corta entre archivos. El plazo por archivo (2 s) cancela dentro de tree-sitter.
- La CLI crece con `web-tree-sitter` y las cuatro gramáticas.

> **Nota (2026-12-15, tarea 5.5):** el ensamblador también deja en el nivel 1 los nodos `cloud` sin `parentId` (destinos de despliegue, [ADR-031](031-lentes-datos-despliegue.md)).
