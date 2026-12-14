# ADR-025: Visor web: barra lateral con proyecto, repos y stack

- **Estado:** Aceptada
- **Fecha:** 2026-12-14

## Contexto

La tarea 4.5 añade la barra lateral del mock: proyectos, repositorios y stack detectado. Restricciones:

- Hoy el visor abre un solo `graph.json`. La lista de proyectos necesita la API (fase 6), y "Conectar repositorio" necesita la GitHub App, que es una decisión diferida (7.1).
- El worker es el dueño del grafo ([ADR-022](022-visor-lienzo-worker.md), L3). Al hilo principal llega `GraphInfo` al cargar.
- El contrato da los repos en `analysis.sources` (como mucho 100) y las tecnologías por nodo en `tech` (como mucho 100 por nodo). No marca cuál es un lenguaje.
- Todo el texto del grafo es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)). La CSP no cambia.

## Opciones consideradas

| Tema            | Opción                                                                     | A favor                                         | En contra                                        |
| --------------- | -------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------ |
| B1 proyecto     | **Ficha del proyecto abierto; la lista de proyectos, en la fase 6**        | Honesto: solo hay un grafo abierto              | Se parece menos al mock                          |
| B1 proyecto     | Lista con un único proyecto                                                | Como el mock                                    | Un botón que no lleva a ningún sitio             |
| B2 repos        | **Nombre, `ref @ commit`, nodos ubicados y enlace si hay `url`**           | Todo es dato del contrato                       | Sin lenguaje principal                           |
| B2 repos        | Lo anterior más el lenguaje principal                                      | Como el mock                                    | Hay que adivinarlo con heurísticas               |
| B3 stack        | **Global, agrupado por nombre, ordenado por uso; 24 visibles y "+N"**      | Resume el proyecto; estable al navegar          | No se adapta a la vista                          |
| B3 stack        | Solo el de la vista actual                                                 | Más preciso al hacer zoom                       | Cambia bajo el usuario; recalcular en cada vista |
| B3 stack        | Clic en una etiqueta para resaltar nodos                                   | Útil para explorar                              | Es el trabajo de las lentes (5.4)                |
| B4 cálculo      | **En el worker, al cargar, dentro de `GraphInfo`, con tope de 500**        | El grafo no sale del worker; una sola vez       | `GraphInfo` crece un poco                        |
| B4 cálculo      | Petición aparte al worker                                                  | `GraphInfo` no cambia                           | Una petición más sin ventaja: el dato no cambia  |
| B5 maquetación  | **Columna fija desde `lg`; plegada en pantallas estrechas**                | Como el mock; no quita sitio al lienzo en móvil | —                                                |
| B5 maquetación  | Plegable con un botón en todas las anchuras                                | Más espacio para el lienzo                      | Más estado y más casos de foco                   |
| B6 interacción  | **Solo lectura, salvo el enlace al repo y "+N"**                           | Sin solaparse con las lentes                    | —                                                |
| B7 dependencias | **Ninguna**                                                                | Nada nuevo que auditar                          | —                                                |
| B7 dependencias | shadcn/ui y Motion, como preveía el [ADR-021](021-visor-carga-ejemplos.md) | El stack de [ADR-002](002-frontend.md)          | No hacen falta para una lista y un botón         |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-14). Sin dependencias nuevas.

- **B1** (`components/Sidebar.tsx`): sección "Proyecto" con nombre, descripción y nodos por tipo (`summary.byKind`, que ya calculaba la 4.1). El generador, la fecha y el contrato siguen en la cabecera de la vista, donde ya estaban: no se repiten.
- **B2:** sección "Repositorios · N" con los de `analysis.sources`, en su orden. Cada uno lleva `ref @ commit` (7 caracteres) y los nodos con `location.repo` igual a él. Si tiene `url`, el nombre es un enlace por `safeUrl`, en otra pestaña y con `rel="noopener noreferrer"`. Sin "Conectar repositorio".
- **B3** (`graph/sidebar.ts`):
  - una etiqueta por tecnología, agrupada por nombre sin distinguir mayúsculas; cuenta nodos, no apariciones;
  - la versión solo aparece si todos los nodos que la usan coinciden;
  - orden por número de nodos y luego por nombre; el `title` dice "Usada en N nodos";
  - se ven 24 (`STACK_PREVIEW`) y un botón "+N" muestra el resto.
- **B4:** `buildSidebar` corre en el worker al cargar y viaja en `GraphInfo.sidebar`. Envía como mucho 500 tecnologías (`MAX_STACK`) y el número de las omitidas, para que un grafo hostil no infle el mensaje.
- **B5:** `<aside aria-label="Proyecto">` de 15 rem a la izquierda desde `lg`, con desplazamiento propio. En pantallas estrechas, un botón con `aria-expanded` la despliega encima de la vista.
  - **Cambio respecto a lo aprobado:** se propuso un `<details>`. Un `<details>` cerrado no se puede abrir solo con CSS desde `lg` en todos los navegadores, así que se usa un botón que solo se ve por debajo de `lg`.
- **B6:** solo lectura. Resaltar los nodos de una tecnología queda para las lentes (5.4).
- **B7:** sin dependencias. shadcn/ui y Motion siguen previstos en el [ADR-002](002-frontend.md) para cuando haya pestañas, diálogos o animaciones que los justifiquen (nota en el [ADR-021](021-visor-carga-ejemplos.md)).

## Consecuencias

- El visor ya tiene las tres columnas del mock: barra lateral, lienzo y panel de detalle.
- La CSP no cambia. El bundle principal pasa de 500 a 503 KB (165 KB con gzip).
- Comprobado en Chrome con la CSP de producción, en claro, en oscuro y a 800 px de ancho: sin violaciones ni errores.
- La lista de proyectos y "Conectar repositorio" quedan para las fases 6 y 7.
