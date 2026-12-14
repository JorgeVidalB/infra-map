# ADR-023: Visor web: zoom por niveles, breadcrumb, URL propia y transición

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

La tarea 4.3 completa la navegación que la 4.2 dejó a medias ([ADR-022](022-visor-lienzo-worker.md)): solo se podía entrar en un nodo de nivel 1 y volver con "Subir un nivel". Restricciones:

- El worker es el dueño del grafo. Al hilo principal solo llegan la cabecera y la vista calculada (ADR-022, L3).
- [ADR-002](002-frontend.md) prevé TanStack Router con el nivel en la URL, Zustand para el estado y Motion para las animaciones.
- La URL es entrada no confiable, como el grafo ([ADR-009](009-linea-base-seguridad.md)): cualquiera puede mandar un enlace con parámetros hostiles.
- La CSP de producción no cambia (`script-src 'self'`, `style-src 'self'`).
- El comportamiento de referencia es el del mock (`renderCrumbs`, `transition`, `enter`, `goTo` y el `keydown` de Esc).

## Opciones consideradas

| Tema          | Opción                                                                     | A favor                                                       | En contra                                                     |
| ------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------- |
| N1 clic       | **Como el mock: con hijos entra; sin hijos, nada hasta la 4.4; ref nunca** | Fiel al mock; niveles 1 a 4                                   | El clic en un nodo sin hijos no hace nada hasta la 4.4        |
| N2 ruta       | **La calcula el worker (`trail` en la vista)**                             | El hilo principal sigue sin el grafo; una sola fuente         | La vista crece unas decenas de bytes                          |
| N2 ruta       | La guarda el hilo principal al navegar                                     | Sin tocar el worker                                           | Se pierde al abrir un enlace o con "atrás"                    |
| N3 Esc        | **Sube un nivel; se ignora en campos de texto y con un diálogo abierto**   | Como el mock, sin pisar a otros controles                     | —                                                             |
| N4 URL        | **History API propia (`?ejemplo=…&vista=…`)**                              | Sin dependencias; ~80 líneas; validación explícita            | Habrá que migrarla a un router                                |
| N4 URL        | TanStack Router ahora                                                      | El router de ADR-002                                          | Dependencia grande para dos parámetros; solo hay una pantalla |
| N5 transición | **Web Animations API dentro de `graph-view`**                              | Sin dependencias; no toca atributos `style`, la CSP no cambia | Unas 100 líneas propias                                       |
| N5 transición | Motion                                                                     | API cómoda                                                    | Dependencia para una sola animación                           |
| N6 caché      | **En el worker, por grafo**                                                | Volver a una vista no repite ELK                              | Memoria acotada por los nodos con hijos                       |
| N7 encuadre   | **`fitView` en cada vista**                                                | Cada vista se ve entera                                       | Se pierde el zoom del usuario al cambiar de vista             |
| N8 estado     | **`useState` en `App`**                                                    | Sin dependencias; el estado es pequeño                        | Habrá que moverlo si lo comparten el panel y la barra lateral |
| N8 estado     | Zustand ahora                                                              | El de ADR-002                                                 | Sin consumidores fuera de `App` todavía                       |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-11). Sin dependencias nuevas.

- **N1** (`App.tsx`): se entra en cualquier nodo con hijos; los ref nunca (los excluye `toFlow`). Desaparece el tope `MAX_ENTER_LEVEL` de la 4.2.
- **N2** (`views.ts`, `ViewHeader.tsx`): cada vista lleva `trail`, la ruta desde `root` (con el nombre del proyecto) hasta ella. El breadcrumb es un `<nav aria-label="Ruta">`: cada miga es un botón salvo la actual, que lleva `aria-current="page"`. La raíz se llama "‹proyecto› · contexto". Se identifica por su posición, no por el id: el contrato no reserva `root` como id de nodo. Se mantiene "Subir un nivel".
- **Foco:** al subir, vuelve al botón del nodo del que se venía. React Flow oculta los nodos hasta medirlos, así que se reintenta durante unos fotogramas. Al entrar, el foco va al marco del lienzo.
- **N3:** Esc sube un nivel. Se ignora con modificadores, con el foco en `input`, `textarea`, `select` o un elemento editable, y con un `dialog[open]`, `[role=dialog]` o `[role=alertdialog]` en la página.
- **N4** (`navigation/url.ts`):
  - parámetros `ejemplo` y `vista`. La vista raíz se omite: `?ejemplo=nova-store` es el nivel 1;
  - `pushState` al navegar; `popstate` ("atrás" y "adelante") navega sin añadir entradas;
  - cada entrada guarda en `history.state` una clave del grafo abierto y la vista. Así "atrás" funciona también con un archivo, que no va en la URL. La clave lleva un id aleatorio de la carga de la página: `history.state` sobrevive a una recarga, pero el grafo no;
  - solo los ejemplos son enlazables. Al recargar sin grafo que abrir, la URL se limpia;
  - **validación:** `ejemplo` solo vale si es el id exacto de uno de `EXAMPLES`. `vista` tiene que cumplir `ID_PATTERN`, con 200 caracteres como mucho (`isViewId`); si no, se usa `root`. Si la vista no existe en el grafo, se muestra `root` y la URL se corrige. Cualquier otro parámetro se descarta. Ningún valor se usa para construir rutas ni peticiones: el ejemplo se busca en la lista y la vista en el índice del worker. `history.state` también se valida;
  - el worker valida también el `viewId` de cada mensaje con `isViewId` (defensa en profundidad);
  - `ID_PATTERN` e `ID_MAX_LENGTH` pasan a `@infra-map/graph-schema/constants`, sin cambio de versión del contrato, para validar en el hilo principal sin TypeBox.
- **TanStack Router pasa a la fase 6.** Cuando la web lea proyectos de la API, habrá varias pantallas (proyectos, mapa, ajustes) y rutas con parámetros: entonces compensa un router. La migración solo toca `navigation/url.ts` y los manejadores de `App`.
- **N5** (`graph-view/transition.ts` y `GraphCanvas.tsx`): como el mock. La vista actual se amplía (al entrar, ×1,9) o se reduce (al subir, ×0,7) y se funde en 230 ms; luego llega la nueva (desde ×0,82 o ×1,25) en 300 ms.
  - El punto de origen va en los fotogramas (`transformOrigin`), sin tocar `style`. Al entrar, se mide el nodo en pantalla; al subir, se calcula dónde quedará en el lienzo encuadrado (`fittedOrigin`). Entre ramas distintas, desde el centro.
  - Sin animación con `prefers-reduced-motion: reduce` o si el navegador no tiene `element.animate`.
  - Una navegación nueva cancela la salida y la llegada en curso.
  - Comprobado en Chrome con la CSP de producción: la animación corre y no hay violaciones.
- **N6** (`worker/service.ts`): caché de promesas por id de vista. Dos peticiones seguidas comparten el cálculo. Solo se guardan las vistas que existen, así que un id inventado no ocupa memoria. Se vacía al cargar otro grafo y en `dispose`.
- **N7:** `fitView` en cada vista nueva (el lienzo se monta con `key={view.id}`).
- **N8:** el estado sigue en `useState` de `App`. Zustand entra en la 4.4 o la 5.4, cuando lo compartan el panel, la barra lateral o las lentes.

## Consecuencias

- Se navega del nivel 1 al 4 con clic, migas, "Subir un nivel", Esc y "atrás". Las vistas de los ejemplos se pueden enlazar.
- La CSP no cambia. El bundle principal pasa de 485 a 492 KB (162 KB con gzip).
- `set-state-in-effect` (oxlint) obligó a derivar durante el render el cambio de vista sin animación. Al abrir la página, el estado inicial ya es "cargando" si la URL pide un ejemplo. Queda una excepción comentada: el efecto inicial llama a `load`, que solo cambia el estado tras el `await`.
- **Pendiente para el contrato:** un nodo con id `root` choca con la vista raíz (ya pasaba en la 4.2). Conviene reservarlo en la validación, como cambio menor.
- La 4.4 (panel de detalle) usará el clic en nodos sin hijos para seleccionar, y podría llevar el nodo seleccionado a la URL; se decidirá en su diseño.

> **Nota (2026-12-11, contrato 0.3.0):** el pendiente de las consecuencias quedó resuelto: el contrato reserva el id `root` ([ADR-011](011-diseno-contrato-graph.md), nota) y la web toma `ROOT_VIEW` de `ROOT_VIEW_ID`. El breadcrumb sigue identificando la raíz por su posición, que no depende del id.
