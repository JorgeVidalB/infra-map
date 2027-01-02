# ADR-022: Visor web: lienzo con React Flow, layout ELK y Web Worker

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

La tarea 4.2 sustituye el resumen provisional de la 4.1 ([ADR-021](021-visor-carga-ejemplos.md)) por el lienzo de los niveles 1 y 2. Restricciones:

- [ADR-002](002-frontend.md): React Flow, layout con ELK en un Web Worker y renderizado aislado en un módulo `graph-view`.
- Validar 10 000 nodos tarda 274 ms y 50 000 nodos, 1,3 s (ADR-021, W5): la validación tiene que salir del hilo principal.
- El grafo es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)) y la CSP de producción no cambia (`script-src 'self'`, `style-src 'self'`, `font-src 'self'`).
- Las reglas de las vistas (hijos, aristas implícitas, nodos "ref", estado agregado) ya están en [docs/contrato-graph.md](../contrato-graph.md) ([ADR-011](011-diseno-contrato-graph.md)).
- El diseño visual es el del mock (`docs/mock/infra-map-mock.html`).

## Opciones consideradas

| Tema                     | Opción                                                                   | A favor                                                                    | En contra                                               |
| ------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| L0 licencia de ELK       | **elkjs (EPL-2.0), sin modificar, con su licencia en el build**          | El mejor layout jerárquico; ya elegido en ADR-002                          | Hay que publicar su licencia                            |
| L0 licencia de ELK       | `@dagrejs/dagre` (MIT)                                                   | Licencia más simple                                                        | Peor layout; sin nodos compuestos                       |
| L1 alcance               | **Nivel 1 + entrar en un nodo de nivel 1 (nivel 2) + "Subir"**           | Se ven los dos niveles; el ejemplo Infra Map tiene un solo nodo en la raíz | Navegación mínima que la 4.3 completa                   |
| L1 alcance               | Solo nivel 1                                                             | Menos código                                                               | El nivel 2 no se vería hasta la 4.3                     |
| L2 vistas                | **Módulo puro `graph/views.ts`, probado en Node**                        | Independiente de React Flow; corre en el worker                            | —                                                       |
| L3 dueño del grafo       | **El worker; al hilo principal solo llegan cabecera y vista**            | Nunca se clona el grafo entero; escala a 50 000 nodos                      | Toda consulta es asíncrona (el panel de la 4.4 también) |
| L3 dueño del grafo       | El worker valida y devuelve el grafo entero                              | Más simple                                                                 | Clonar 23 MB vuelve a bloquear el hilo principal        |
| L4 protocolo             | **`postMessage` propio con id por petición; carga nueva = worker nuevo** | Sin dependencias; `terminate()` cancela de verdad un layout largo          | Unas 60 líneas propias                                  |
| L4 protocolo             | Comlink                                                                  | API cómoda                                                                 | Dependencia más; no aporta la cancelación               |
| L5 tamaño de nodo        | **Fijo por tipo (178×96; sistema 230×116)**                              | Layout antes de pintar, determinista y testeable                           | Los nombres largos se cortan a dos líneas               |
| L5 tamaño de nodo        | Medir en el DOM y luego colocar                                          | Tamaño exacto                                                              | Dos pasadas; no se puede probar fuera del navegador     |
| L6 `layout` del contrato | **Se usa si cubre todos los nodos de la vista; si no, ELK entero**       | Nova Store queda como el mock                                              | Una posición que falte descarta las demás               |
| L6 `layout` del contrato | Ignorarlo / mezclar fijas con ELK                                        | Más simple / aprovecha más                                                 | Desperdicia el dato / complejo y frágil                 |
| L7 aristas               | **Las dibuja React Flow; ELK solo coloca nodos**                         | Menos código                                                               | Más cruces que con rutas ortogonales                    |
| L7 aristas               | Rutas ortogonales de ELK                                                 | Menos cruces                                                               | Componente de arista más complejo                       |
| L8 aislamiento           | **`src/graph-view/`, con oxlint prohibiendo `@xyflow/*` fuera**          | El límite de ADR-002 se comprueba solo                                     | —                                                       |
| L9 CSP                   | **Sin cambios; worker como archivo del mismo origen**                    | La CSP de producción no se toca                                            | No se puede usar `?worker&inline`                       |
| L10 fuentes              | **Las del sistema**                                                      | Cero bytes y cero dependencias; la CSP no cambia                           | No es exactamente Geist, como en el mock                |
| L10 fuentes              | Geist alojada en `public/fonts` (OFL)                                    | Fiel al mock                                                               | ~100 KB y archivos de terceros en el repo               |
| L11 estilo y escala      | **Tokens del mock en variables CSS; claro/oscuro según el sistema**      | Un solo origen de colores para Tailwind y React Flow                       | —                                                       |

## Decisión

Se eligen las opciones en negrita (aprobadas el 2026-12-11).

- **Dependencias** (PR #15, aparte): `@xyflow/react` 13.1.0 (MIT) y `elkjs` `^0.12.2` (la 0.13.0 está deprecada). Ninguna tiene scripts de instalación, `eval` ni `new Function`. @xyflow no inyecta `<style>`; elkjs solo crea un Worker si se le pasa `workerUrl`, que no se usa.
- **Worker** (`src/worker/`):
  - `service.ts`: leer (archivo o ejemplo por id de la lista), validar, indexar y calcular vistas con layout. Es el mismo código en el worker y en los tests.
  - `graph.worker.ts`: solo transporte. `client.ts`: peticiones con id; si el worker falla o lo bloquea la CSP, todas las pendientes se resuelven con error. Los errores nunca llevan mensaje (podría citar el archivo).
  - `App` crea un worker por carga y termina el anterior.
- **Vistas** (`src/graph/views.ts`): las reglas de `contrato-graph.md`. Un nodo "ref" es el nodo de la otra rama que cuelga del mismo ancestro que la vista (o de la raíz). Entre implícitas, gana la primera; una explícita gana siempre. Las vistas de Nova Store coinciden con las del mock (test).
- **Layout** (`src/graph/layout.ts`): `elk.bundled.js` dentro del worker, `layered` de izquierda a derecha. Las posiciones del contrato son el centro del nodo, en % de un lienzo de 1600×1000.
- **Lienzo** (`src/graph-view/`): `GraphCanvas` recibe la vista calculada. Un nodo en el que se puede entrar es un `<button>` real; los "ref" nunca. Controles en español. A partir de 200 nodos, `onlyRenderVisibleElements`.
- **En la 4.2 solo se entra en nodos de nivel 1.** El breadcrumb, la URL, Esc y las transiciones son de la 4.3.
- **Licencia de ELK:** `public/licenses/elkjs.txt` (idéntico al del paquete; un test lo comprueba) y `public/licenses/README.txt` con el origen del código.
- **Contrato:** las constantes (versión, enumeraciones y niveles) pasan a `constants.ts`, exportado también como `@infra-map/graph-schema/constants`. La raíz exporta lo mismo que antes (sin cambio de versión). El hilo principal de la web solo importa valores de `/constants`: la raíz carga TypeBox, que solo hace falta en el worker. oxlint lo impide fuera de `src/worker/` (los tipos sí se pueden importar).
- **`vite preview`** sirve las cabeceras de `public/_headers`: en local se prueba con la CSP de producción.
- **`GraphSummary` desaparece.** `summarize` pierde la lista por niveles (solo la usaba él) y se queda con los recuentos; `KIND_LABELS` se usa en los nodos.

## Consecuencias

- La validación y el layout ya no bloquean la pantalla. ELK coloca 500 nodos en ~90 ms y 1 000 en ~155 ms (Node, aristas ×1,5).
- Bundle principal: 484 KB (159 KB con gzip). Sin el cambio de `/constants`, TypeBox añadía unos 60 KB más. El worker pesa 1,5 MB (casi todo ELK) y solo se descarga al abrir un grafo.
- Comprobado en Chrome con la CSP de producción (`vite preview`): el worker carga y no hay violaciones de CSP ni errores en consola, en claro y en oscuro.
- La 4.4 (panel de detalle) pedirá los datos del nodo al worker: el hilo principal no tiene el grafo.
- Al actualizar elkjs hay que copiar su licencia (`cp node_modules/elkjs/LICENSE.md public/licenses/elkjs.txt`); el test avisa.

> **Nota (2026-12-11, L7 cambiada durante la implementación):** las curvas bezier de React Flow entre asas laterales daban vueltas con las posiciones del contrato, que no van de izquierda a derecha (por ejemplo, `redis → worker` en Nova Store), y las etiquetas de una pareja ida/vuelta se solapaban. Las aristas pasan a ser **rectas entre los bordes de los nodos, como en el mock**. La geometría se calcula en `toFlow` (pura y probada), porque los nodos no se mueven. Una pareja ida/vuelta se separa 9 px en paralelo y cada etiqueta se acerca a su origen. Sigue siendo React Flow quien dibuja (L7); las rutas ortogonales de ELK siguen siendo una opción futura dentro de `graph-view`.

> **Nota (2026-12-11, alerta de CodeQL en el PR #16):** CodeQL marcó `js/missing-origin-check` (media) en el `message` del worker. Un worker dedicado solo recibe mensajes de la página que lo crea, pero se corrigió como defensa en profundidad. El worker acepta solo un `origin` vacío (el de un worker dedicado, comprobado en Chrome) o el del propio sitio, y valida la forma del mensaje con `parseRequest` antes de usarlo, copiando solo los campos conocidos. Tests con orígenes ajenos y mensajes malformados. La alerta salía en `refs/pull/16/merge`, no en `/head`: al revisar las alertas de un PR hay que consultar las dos refs.

> **Nota (2026-12-11, tarea 4.3):** `fitViewOptions.padding: 0.15` no dejaba margen: en React Flow 13 un número son píxeles (`Math.floor(0.15)` = 0). Pasa a `"10%"` del lienzo por lado. Se vio al comprobar la 4.3 en Chrome. Ya se entra en todos los niveles: [ADR-023](023-visor-zoom-niveles.md).

> **Nota (2027-01-01, botón de tema):** el tema ya no depende solo del sistema. Un botón en la cabecera lo cambia y lo guarda en `localStorage` (solo `light` o `dark`, nada más); al volver al tema del sistema se borra. Los colores usan `light-dark()`, con un solo valor por token. `public/theme.js` lo aplica antes de pintar: es un archivo aparte porque la CSP no admite scripts en línea.

> **Nota (2027-01-02, L10 cambiada):** la web usa Public Sans, alojada en el propio sitio, en lugar de la letra del sistema: [ADR-073](073-letra-de-la-web.md).
