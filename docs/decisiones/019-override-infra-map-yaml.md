# ADR-019: Override del usuario con `.infra-map.yaml`

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

La tarea 3.6 permite al usuario corregir el grafo con un archivo `.infra-map.yaml` en su repo. Los repos reales de la 3.7 mostraron los huecos que las heurísticas no cubren:

- tecnologías que el catálogo no reconoce, como `typebox` o `commander` ([ADR-014](014-detector-package-json.md));
- servicios externos (Stripe, S3) que ningún detector ve;
- tipos dudosos, como un worker sin framework HTTP;
- nodos de ruido que se escapan de los filtros.

Restricciones:

- **Entrada no confiable.** El archivo vive en el repo analizado ([ADR-009](009-linea-base-seguridad.md)). Aunque lo escriba el usuario, en el SaaS cualquiera puede subir un repo, y un secreto pegado por error no debe llegar al grafo.
- **Prioridad 1000.** El override gana a los detectores automáticos (0–99). Su `module` sí pisa un tipo concreto ([ADR-012](012-pipeline-analizador.md), nota de la 3.5).
- **Fusión ciega.** Un detector no ve lo que emiten los demás. El contrato obliga a que todo nodo tenga `kind` y `name`, pero el usuario quiere poder cambiar solo el nombre.

## Opciones consideradas

| Tema                   | Opción                                                                                        | A favor                                                                              | En contra                                                |
| ---------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| H1 ubicación           | **Solo `.infra-map.yaml` en la raíz**                                                         | Un solo sitio y nada que fusionar                                                    | Quien use `.yml` tiene que cambiar el nombre             |
| H1 ubicación           | Admitir también `.yml`                                                                        | Más tolerante                                                                        | Si existen los dos, hay que decidir cuál gana            |
| H1 ubicación           | Un archivo por carpeta                                                                        | Cerca del código                                                                     | Varios archivos que fusionar y más superficie            |
| H2 alcance             | Solo corregir nodos existentes                                                                | Mínimo                                                                               | No cubre servicios externos                              |
| H2 alcance             | **Corregir, crear nodos, añadir aristas y ocultar nodos**                                     | Cubre los huecos reales                                                              | Ocultar exige cambiar el ensamblador                     |
| H2 alcance             | Además, quitar tecnologías, aristas y hallazgos                                               | Control total                                                                        | Más formato; nada lo pide todavía                        |
| H3 encaje              | Exigir `kind` y `name` en cada entrada                                                        | El ensamblador no cambia                                                             | Obliga a copiar el tipo para renombrar                   |
| H3 encaje              | **Nodos parciales (`patches`) y `hide`, solo de detectores no automáticos (prioridad ≥ 100)** | El usuario escribe solo lo que cambia                                                | Cambia el ensamblador                                    |
| H4 validación          | Rechazar el archivo entero ante cualquier error                                               | Predecible                                                                           | Un error de escritura anula todo                         |
| H4 validación          | **Por entrada; el archivo entero solo si falla `version` o la estructura de arriba**          | Como package-json, campo por campo                                                   | El usuario tiene que mirar los avisos                    |
| H5 secretos            | Confiar: el archivo es del usuario                                                            | Nada que mantener                                                                    | Un secreto pegado por error llegaría al grafo            |
| H5 secretos            | **Filtro `looksLikeSecret` con formas conocidas; la entrada se descarta**                     | Cierra el hueco y sirve para el riesgo residual de [ADR-017](017-detector-python.md) | Lista que mantener; no ve secretos sin forma reconocible |
| H6 forma de las listas | **Listas con `id`, como en `graph.json`**                                                     | Mismo formato que el contrato                                                        | Hay que tratar los ids repetidos                         |
| H6 forma de las listas | Mapa con el id como clave                                                                     | `uniqueKeys` detecta los repetidos                                                   | Claves como `app:apps/web` resultan raras en YAML        |

## Decisión

Se eligen las opciones en negrita. Formato (guía de uso en [infra-map-yaml.md](../guias/infra-map-yaml.md)):

```yaml
version: 1
nodes:
  - id: app:apps/api # existe: se corrige
    name: API de pedidos
    kind: backend
    tech: [{ name: TypeBox }] # se suma a lo detectado
  - id: ext:stripe # no existe: se crea (exige name y kind)
    name: Stripe
    kind: external
    url: https://stripe.com
edges:
  - { from: app:apps/api, to: ext:stripe, kind: https, label: pagos }
hide:
  - app:tooling/github
```

- **Detector `infra-map-yaml`** (`core/detect/infra-map-yaml.ts`):
  - Prioridad 1000 y en `DEFAULT_DETECTORS`.
  - Solo lee `.infra-map.yaml` en la raíz. Si existe `.infra-map.yml`, avisa de que no se lee (solo mira el índice).
- **Parser** (`core/manifest/override.ts`, `parseOverride`):
  - `parseYaml` con un tope propio de 256 KiB.
  - Arriba solo se admiten `version: 1` (obligatorio), `nodes` (≤ 500), `edges` (≤ 2 000) y `hide` (≤ 500). Si falla algo de eso, el archivo se ignora entero con un aviso.
  - Cada entrada se valida con TypeBox (`additionalProperties: false`):
    - **`id`, `parentId`, `from`, `to` y `hide`:** con `ID_PATTERN`.
    - **`kind`:** de `NODE_KINDS` o de `EDGE_KINDS`.
    - **`name` y `label`:** como mucho 200 caracteres, en una sola línea.
    - **`description`:** como mucho 2 000 caracteres; admite saltos de línea.
    - **Textos:** sin caracteres de control ni controles de dirección Unicode (U+202A–U+202E, U+2066–U+2069).
    - **`url`:** solo `http(s)`, sin espacios ni credenciales.
    - **`tech`:** nombre con `[A-Za-z0-9][A-Za-z0-9 .+#/_-]{0,49}`; versión con `safeVersion`.
  - Se descartan también las entradas que no cambian nada, las que son su propio padre y las aristas de un nodo consigo mismo. Del sistema solo se admiten `tech` y `description`, y el sistema no se puede ocultar.
  - Si un id se repite, gana la última entrada, con aviso.
  - Los avisos dan la posición (`nodes[3] no cumple el formato; se ignora`) y nunca citan el contenido.
- **Secretos** (`core/secrets.ts`, `looksLikeSecret`):
  - Detecta tokens de GitHub, GitLab, AWS, Google, Stripe, Slack, npm y `sk-…`, además de JWT, claves PEM y URLs con `usuario:clave@`.
  - Se aplica a la entrada entera (`JSON.stringify`), ids incluidos.
  - Las expresiones no tienen cuantificadores anidados: su coste es lineal.
- **Ensamblador** (nota en [ADR-012](012-pipeline-analizador.md)):
  - `DetectorResult` gana `patches` (nodos parciales), `hide` y `warnings`. Los avisos pasan a `diagnostics` con el código nuevo `detector-warning`.
  - **`patches` y `hide`:** solo se aplican si vienen de un detector no automático (prioridad ≥ 100). Si los manda un automático, se ignoran con un aviso.
  - **Un patch:**
    - sobre un nodo existente, gana en todos los campos y se suma a sus tecnologías;
    - sobre uno inexistente, crea el nodo solo si trae `kind` y `name`; si no, avisa.
  - **`hide`:**
    - quita el nodo y sus descendientes;
    - sus aristas y hallazgos desaparecen sin aviso;
    - si el id no existe, avisa.
  - **El sistema:** solo toma `tech` y `description`, venga de quien venga. Antes aceptaba cualquier campo salvo tipo y nombre.
- **Fixtures:** `fixtureKind` copia el `.infra-map.yaml` de la raíz ([ADR-018](018-fixtures-repos-reales.md)). Ninguno de los 5 repos lo tiene: las fixtures no cambian y los 5 siguen idénticos.
- **Contrato:** sin cambios; sigue en 0.2.0.

## Consecuencias

- Los huecos del catálogo, los servicios externos y el ruido que se escapa se corrigen sin tocar los detectores.
- La regresión de seguridad de `analyze.test.ts` incluye overrides hostiles:
  - secretos en cualquier campo;
  - ids con `../`;
  - URLs `javascript:` o con credenciales;
  - controles de dirección y campos desconocidos;
  - tags de código, bomba de alias, varios documentos y archivo enorme;
  - un `.infra-map.yaml` enlazado fuera de la raíz.
- El filtro de secretos no ve contraseñas sin forma reconocible: es una red de seguridad, no una garantía. En la 3.8 se valorará aplicarlo también a los nombres de npm y PyPI.
- No se puede quitar una tecnología, una arista ni un hallazgo detectados, solo ocultar nodos enteros. Si los repos reales lo piden, se amplía `version: 1` con campos nuevos o se pasa a `version: 2`.
- El ruido del servicio `playwright` de full-stack-fastapi-template ([ADR-016](016-detector-docker-compose.md)) no se puede quitar con el override, porque está fusionado con `app:frontend`.
- Queda para más adelante un JSON Schema del archivo para el autocompletado del editor.

> **Nota (2026-12-15, tarea 5.2):** un nodo `external` o `actor` del override sin `parentId` queda en el nivel 1, junto al sistema, en lugar de dentro de él (C4). Para ponerlo dentro de un nodo, basta con darle `parentId`. Motivo en [ADR-028](028-lente-comunicacion.md).

> **Nota (2026-12-15, tarea 5.5):** lo mismo vale para un nodo `cloud` del override sin `parentId`: queda en el nivel 1. Motivo en [ADR-031](031-lentes-datos-despliegue.md).

> **Nota (2026-12-25):** la lectura del archivo, `yaml.ts` y `secrets.ts` están ahora en `packages/override`, que también usa la API para proponer cambios ([ADR-060](060-editar-desde-el-mapa.md)). Las reglas no cambian.
