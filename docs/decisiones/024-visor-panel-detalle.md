# ADR-024: Visor web: panel de detalle del nodo

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

La tarea 4.4 añade el panel de detalle del mock: tipo, nombre, descripción, estado, ubicación, tecnologías, hallazgos por lente y cambios recientes. Restricciones:

- El worker es el dueño del grafo. Al hilo principal solo llegan la cabecera y la vista calculada ([ADR-022](022-visor-lienzo-worker.md), L3), así que los datos del nodo hay que pedirlos.
- El clic ya tiene un uso: entrar en un nodo con hijos ([ADR-023](023-visor-zoom-niveles.md), N1).
- Todo el texto del grafo y la URL son entrada no confiable ([ADR-009](009-linea-base-seguridad.md)). La CSP no cambia.
- [ADR-002](002-frontend.md) prevé Zustand y shadcn/ui para el visor.

## Opciones consideradas

| Tema                    | Opción                                                                         | A favor                                                | En contra                                              |
| ----------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------ |
| D1 sin selección        | **El nodo de la vista; en la raíz, el sistema si es único**                    | Siempre hay contexto; como el mock                     | —                                                      |
| D1 sin selección        | Panel vacío                                                                    | Más simple                                             | Espacio sin uso                                        |
| D2 selección            | **Como el mock: con hijos entra; el resto (refs incluidos) se selecciona**     | Encaja con N1 y con el foco al subir                   | Un nodo con hijos solo se selecciona al subir desde él |
| D2 selección            | Clic selecciona; doble clic o botón entra                                      | Todo se puede seleccionar                              | Cambia N1; doble clic poco accesible                   |
| D3 datos                | **Petición `node(id)` al worker con la ficha del nodo**                        | El worker sigue siendo el dueño; la vista no crece     | Una petición por selección                             |
| D3 datos                | Mandar los nodos completos con cada vista                                      | Sin peticiones                                         | Vistas más pesadas; datos que casi nunca se miran      |
| D4 enlaces              | **Solo la `url` del nodo y la del repo, por `safeUrl`; la ubicación, texto**   | No se construyen URLs con datos no confiables          | No se salta al archivo                                 |
| D4 enlaces              | Construir `…/blob/<ref>/<ruta>`                                                | Salto directo al código                                | Supone GitHub; URL hecha con datos del grafo           |
| D5 nodo en la URL       | **`&nodo=<id>` con `replaceState`, validado**                                  | Enlazable; no llena el historial                       | Más casos de validación                                |
| D5 nodo en la URL       | Esperar a la fase 5                                                            | Menos código                                           | Sin enlaces a un nodo                                  |
| D6 estado y componentes | **`useState` y Tailwind**                                                      | Sin dependencias                                       | Habrá que migrar si el estado se comparte más          |
| D6 estado y componentes | Zustand y shadcn/ui ya                                                         | El stack de ADR-002                                    | Dependencias sin necesidad real todavía                |
| D7 disposición          | **Columna derecha; debajo del lienzo en pantallas estrechas; sin `aria-live`** | Como el mock; el lector de pantalla no lo relee entero | —                                                      |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-11). Sin dependencias nuevas.

- **D1** (`App.tsx`, `contextNode`): sin selección, el panel muestra el nodo de la vista ("· vista actual"). En la raíz, el nodo `system` de nivel 1 si solo hay uno; si no, pide elegir un nodo.
- **D2:**
  - todos los nodos del lienzo son botones. Con hijos (y sin ser ref), entra. Si no, selecciona y lleva `aria-pressed`; otro clic deselecciona;
  - un clic en el fondo del lienzo quita la selección;
  - al entrar no queda nada seleccionado. Al subir queda seleccionado el nodo del que se venía, el mismo que recibe el foco;
  - el panel tiene "Entrar en …" si el nodo mostrado tiene hijos, no es ref y no es la vista actual;
  - Esc sigue subiendo un nivel (N3), aunque haya selección.
- **D3** (`graph/detail.ts`, `worker/`): petición `node` con id validado por `isNodeId` (forma de id y distinto de `root`). La ficha lleva:
  - descripción, tecnologías, ubicación (con la URL del repo si `analysis.sources` la trae), `url`, actividad con sus commits y estado agregado;
  - los hallazgos propios, del más grave al más leve y por lente, como mucho 200 (`MAX_DETAIL_FINDINGS`), con el total aparte;
  - el recuento de hallazgos de sus descendientes.

  El índice del worker agrupa los hallazgos por nodo al cargar.

- **D4:** los enlaces pasan por `safeUrl` y se abren con `rel="noopener noreferrer"`. No se construyen enlaces a archivos: se deja para cuando la API conozca el proveedor de cada repo (fase 6).
- **D5** (`navigation/url.ts`):
  - `nodo` se añade a la URL con `replaceState`: seleccionar no crea entradas, y "atrás" vuelve a la vista anterior con la selección que tenía;
  - el nodo se guarda también en `history.state`, validado al leerlo;
  - un `nodo` sin forma de id de nodo, `root` o un nodo que no está en la vista se descarta, y la URL se corrige.
- **D6:** `useState` en `App` y Tailwind. shadcn/ui puede entrar cuando haya pestañas o diálogos (lentes, fase 5); Zustand, en la 5.4.
- **D7:** `<aside aria-label="Detalle del nodo">` de 20 rem a la derecha, con desplazamiento propio. En pantallas estrechas va debajo del lienzo y la página se desplaza. Mientras llega una ficha nueva se mantiene la anterior (`aria-busy`). Los actores no muestran hallazgos ni cambios, como en el mock.

## Consecuencias

- Se puede inspeccionar cualquier nodo y enlazarlo en los ejemplos.
- La CSP no cambia. El bundle principal pasa de 492 a 500 KB (165 KB con gzip).
- Comprobado en Chrome con la CSP de producción, en claro, en oscuro y a 800 px de ancho: sin violaciones ni errores.
- La barra lateral (4.5) y las lentes (fase 5) podrán reutilizar la ficha del nodo y `LENS_LABELS`.
