# ADR-011: Diseño del contrato `graph.json`

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

[ADR-007](007-contrato-graph-json.md) fijó la tecnología (TypeBox). Falta decidir la forma de los datos. El punto de partida es el mock: `N` (diccionario de nodos con hallazgos por lente) y `V` (una vista por nodo, con hijos, posiciones y aristas propias de ese nivel). El formato lo genera un analizador automático, debe escalar a proyectos grandes y lo leen la web, la API y, a futuro, otros lenguajes.

## Opciones consideradas

| Tema                  | Opción                                                             | A favor                                                                                   | En contra                                                                              |
| --------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Jerarquía             | Vistas explícitas como el mock (`V`)                               | Copia directa del mock                                                                    | El analizador tendría que decidir qué se dibuja en cada nivel; duplica nodos y aristas |
| Jerarquía             | **Lista plana con `parentId` + `level`**                           | Simple de generar y de guardar en BD (fila por nodo); un nodo vive una sola vez           | La web calcula las vistas                                                              |
| Aristas entre niveles | Solo entre hermanos                                                | Fácil de dibujar                                                                          | Los detectores no siempre saben a qué nivel pertenece una relación                     |
| Aristas entre niveles | **Cualquier par de nodos + aristas implícitas** (como Structurizr) | Cada detector emite la relación al nivel que conoce; la web la proyecta a cada nivel      | Más lógica en la web                                                                   |
| Estado del nodo       | Campo `status`                                                     | Explícito                                                                                 | Puede contradecir los hallazgos; duplica información                                   |
| Estado del nodo       | **Derivado de los hallazgos (propios y de descendientes)**         | Una sola fuente; el estado en vivo (fase 7) entra como hallazgo de la lente `deployment`  | La web debe agregar                                                                    |
| Hallazgos             | Anidados en cada nodo (como el mock)                               | Lectura directa por nodo                                                                  | Peor para filtrar por lente o severidad en toda la API                                 |
| Hallazgos             | **Lista aparte con `nodeId`**                                      | Se mapea directo a la tabla `finding` ([ADR-005](005-base-de-datos.md)); fácil de filtrar | Hay que indexar por nodo en la web                                                     |
| Nombres               | Español (como el mock)                                             | Coincide con la UI                                                                        | El formato es código: mezcla idiomas en el código                                      |
| Nombres               | **Inglés y camelCase** (`parentId`, `security`)                    | Consistente con TS y con el ecosistema                                                    | La web traduce lentes y tipos al español                                               |

## Decisión

- Nodos en **lista plana** con `parentId` y `level` (1–4).
- Aristas entre **cualquier par de nodos**; la web dibuja **aristas implícitas** en cada nivel y nodos "ref" para lo que sale de la vista.
- **Sin campo de estado**: se deriva de los hallazgos.
- **Hallazgos en lista aparte**, con `lens` y `severity`.
- Claves y enums en **inglés y camelCase**; textos visibles en el idioma del proyecto analizado.
- **Layout opcional** por vista; sin él, ELK.
- **Objetos cerrados** (`additionalProperties: false`), con límites de longitud y tamaño ([ADR-009](009-linea-base-seguridad.md)).
- Versión inicial **0.1.0**; se estabiliza en 1.0.0 al cerrar la fase 4.

## Consecuencias

- El analizador no necesita conocer la presentación: emite nodos, aristas y hallazgos.
- La web concentra la lógica de vistas (hijos, aristas implícitas, refs, estado agregado). Se implementa en la fase 4 con tests propios.
- Datos del mock que eran resúmenes (estado, "3 repos", hallazgos repetidos en el nodo sistema) no se guardan: se calculan.
- Validación en dos pasos: JSON Schema + reglas semánticas (`validateGraph`), documentadas en [contrato-graph.md](../contrato-graph.md).
- La validación usa el modo interpretado de TypeBox: no necesita `eval`, así que es compatible con la CSP estricta de la web.

> **Nota (2026-12-11, contrato 0.3.0):** el id `root` queda reservado. Es la clave de la vista de nivel 1 en `layout` y en la web (`?vista=root`), así que un nodo con ese id tenía una vista inalcanzable y chocaba con la raíz. `validateGraph` lo rechaza en `/nodes/<i>/id` y el ensamblador del analizador lo descarta con un aviso `invalid-node`, también si viene del `.infra-map.yaml`. Es un límite más estricto (mayor en `1.x`), que en `0.x` sube la versión menor. Un archivo 0.2.0 sigue siendo válido salvo que use ese id. La constante es `ROOT_VIEW_ID` en `@infra-map/graph-schema/constants`. Se detectó en la tarea 4.3 ([ADR-023](023-visor-zoom-niveles.md)).

> **Nota (2026-12-25):** el estado en vivo no entra en el mapa como hallazgo; se guarda aparte ([ADR-059](059-estado-en-vivo.md)).
