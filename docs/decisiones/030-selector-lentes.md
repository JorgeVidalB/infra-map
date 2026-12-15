# ADR-030: Selector de lentes en el visor

- **Estado:** Aceptada
- **Fecha:** 2026-12-15

## Contexto

La tarea 5.4 lleva al visor las lentes que ya producen el analizador (comunicación, [ADR-028](028-lente-comunicacion.md), y seguridad, [ADR-029](029-lente-seguridad.md)) y las que llegarán en la 5.5 (datos y despliegue). El roadmap pide atenuar los nodos sin datos de la lente elegida y resaltar sus aristas. Condiciones de partida:

- El worker es el dueño del grafo. Al hilo principal solo llegan `GraphInfo`, `LaidOutView` y `NodeDetail` ([ADR-022](022-visor-lienzo-worker.md)), y las vistas se guardan en caché ([ADR-023](023-visor-zoom-niveles.md), N6).
- Los hallazgos de las lentes viven sobre todo en los contenedores (nivel 2): el sistema del nivel 1 no tiene hallazgos propios.
- Los nodos `external` (Stripe) no tienen hallazgos: la lente de comunicación pone el hallazgo en el contenedor que llama y una arista hacia el externo.
- Las aristas no tienen lente en el contrato, solo un tipo (`https`, `sql`…).
- El mock (`docs/mock/infra-map-mock.html`) ya dibuja el selector: botones con un contador de alertas, nodos atenuados y aristas resaltadas por tipo.

## Opciones consideradas

| Tema                    | Opción                                                               | A favor                                                                       | En contra                                                                            |
| ----------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| W1 dónde se calcula     | **Resumen por lente en cada `ViewNode`, calculado en el worker**     | Cambiar de lente es instantáneo, sin repetir ELK; la caché no cambia; ADR-022 | Unos bytes más por nodo (4 entradas como mucho)                                      |
| W1 dónde se calcula     | `view(viewId, lens)` en el worker                                    | Viaja solo lo que se muestra                                                  | La caché crece ×5; cada cambio de lente repite la petición con las mismas posiciones |
| W1 dónde se calcula     | En el hilo principal                                                 | —                                                                             | Necesita los hallazgos: rompe el ADR-022                                             |
| W2 "sin datos"          | Solo hallazgos propios                                               | Simple                                                                        | El sistema del nivel 1 quedaría siempre atenuado                                     |
| W2 "sin datos"          | **Propios o de descendientes, o un extremo de una arista resaltada** | Igual que el estado; Stripe se ve en comunicación                             | Regla con dos partes                                                                 |
| W3 historial            | **`?lente=` con `replaceState`**                                     | El enlace abre la lente; "atrás" no recorre los cambios de lente              | No se deshace un cambio de lente con "atrás"                                         |
| W3 historial            | `?lente=` con `pushState`                                            | "Atrás" deshace un cambio de lente                                            | Llena el historial                                                                   |
| W4 estado con una lente | El global                                                            | Sin cambios                                                                   | En comunicación saldría en rojo un nodo por un problema de seguridad                 |
| W4 estado con una lente | **El de la lente, con un contador de alertas**                       | Responde a "¿cómo está la seguridad del front?"                               | El mismo nodo cambia de color según la lente                                         |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-15).

- **W1 — Resumen en el worker.** `indexGraph` calcula, junto al estado, un resumen por lente de cada nodo: la peor severidad y el número de alertas (`warn` y `error`), contando sus descendientes. Cada `ViewNode` lleva `lenses` con las lentes que tienen hallazgos. El hilo principal elige la lente y decide qué atenuar y qué resaltar (`graph/lenses.ts`, lógica pura que solo importa constantes del contrato). `GraphInfo.lenses` dice qué lentes tienen datos en el grafo.
- **W2 — Qué se atenúa y qué se resalta.**
  - Un nodo tiene datos de una lente si tiene hallazgos de ella, propios o de sus descendientes, o si está en un extremo de una arista resaltada. Si no, se atenúa (opacidad 0,4), pero se puede seguir pulsando y enfocando.
  - Aristas resaltadas (`LENS_EDGE_KINDS`):

    | Lente        | Tipos de arista                                          |
    | ------------ | -------------------------------------------------------- |
    | Seguridad    | `oauth` y `http` (tráfico sin TLS)                       |
    | Comunicación | `http`, `https`, `websocket`, `grpc`, `queue`, `webhook` |
    | Datos        | `sql`, `fk`, `queue`                                     |
    | Despliegue   | `deploy`                                                 |

    Las demás quedan tenues. Con "Todo", el lienzo se ve como antes.

- **W3 — URL.** `?lente=seguridad|comunicacion|datos|despliegue`, validada contra un mapa fijo (`LENS_SLUGS`): cualquier otro valor es "Todo". Como `vista`, solo va en la URL con un ejemplo abierto. Cambiar de lente reescribe la entrada actual (`replaceState`) y no va en `history.state`. "Atrás" mantiene la lente elegida y corrige la URL de la entrada a la que vuelve.
- **W4 — Estado.** Con una lente, el punto del nodo y la pastilla del panel dan la peor severidad de esa lente, y el nodo lleva un contador con sus alertas. Con "Todo", el estado global.
- **W5 — Selector y panel.**
  - En la cabecera, "Todo" y las cuatro lentes, con las alertas de los nodos de la vista (sin contar los ref). Una lente sin datos en el grafo sale igualmente, marcada con "–" y con el texto "sin datos" para lectores de pantalla.
  - El panel solo muestra los hallazgos de la lente. El worker filtra antes de recortar a `MAX_DETAIL_FINDINGS` (`node(nodeId, lens)`), y `parseRequest` rechaza una lente que no es del contrato.
- **W6 — Accesibilidad.**
  - Botones con `aria-pressed` en un `role="group"` (no `tablist`: no hay paneles de pestaña).
  - Nada depende solo del color: el nodo atenuado dice "Sin datos en la lente …" en texto oculto, el contador lleva "alertas", y una arista resaltada es más gruesa.
  - La opacidad tiene transición, desactivada con `prefers-reduced-motion`. A 800 px el selector pasa a su propia línea.
- **W7 — Pruebas.** Tests de la lógica pura (resumen, totales, URL, `parseRequest`), de `toFlow` (nodos atenuados y aristas) y de integración en `App` (cambio de lente, URL, historial, panel). Comprobado en Chrome headless contra `vite preview`.
- **W8 — Contrato:** sin cambios. Sin dependencias nuevas.

## Consecuencias

- Cambiar de lente no pide nada al worker salvo la ficha del panel.
- La regla de "sin datos" y las aristas por lente quedan en la sección "Cómo lo interpreta la web" de [docs/contrato-graph.md](../contrato-graph.md).
- Con los repos reales, la lente de comunicación aún no encuentra nada (límite del ADR-028), así que en ellos casi todo se atenúa. Nova Store, el ejemplo del mock, tiene datos de las cuatro lentes.
- Datos y despliegue ya se pueden elegir; quedarán llenos cuando la 5.5 produzca sus hallazgos.
