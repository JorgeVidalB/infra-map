# ADR-074: Marco de las pantallas

- **Estado:** Aceptada
- **Fecha:** 2027-01-02

## Contexto

Jorge probó el dashboard ([ADR-072](072-dashboard-y-formato-comun.md)) y pidió ordenarlo: los accesos rápidos, al menú lateral; el
logo, fuera del menú; y todo el contenido, dentro de una tarjeta. Aprobó la maqueta el 2027-01-02. Es otra excepción a las funciones
congeladas.

## Opciones consideradas

| Opción                                                         | A favor                                   | En contra                                        |
| -------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| **Proyectos arriba y «Requiere tu atención» debajo** (elegida) | La tabla cabe entera y se lee sin apretar | Hay que bajar para ver lo pendiente              |
| Los dos bloques en columnas                                    | Todo a la vista                           | Jorge la vio amontonada: la tabla queda estrecha |
| Una tarjeta por proyecto                                       | Cabe en una columna                       | Se pierde la comparación entre proyectos         |

## Decisión

- **Barra de arriba:** el logo a la izquierda; el tema, «Mi cuenta» y «Salir», a la vista a la derecha. En pantallas estrechas,
  esas tres opciones siguen dentro del menú.
- **Menú:** una tarjeta con el título «Menú» y, a su derecha, el botón de encoger. En el mapa sigue saliendo encogido.
- **Contenido:** el de todas las pantallas va en una tarjeta grande (`components/Frame.tsx`), también sin sesión. Al imprimir, el
  marco desaparece.
- **Accesos rápidos:** un grupo del menú, en todas las pantallas. Con varios clientes, revisar y crear preguntan para cuál.
  Un ejemplo o un archivo elegido fuera del visor espera en memoria hasta llegar a él (`navigation/open-request.ts`): nada de eso va a
  la dirección ni al almacenamiento.
- **Dashboard:** las cuatro cifras, Proyectos y «Requiere tu atención», en ese orden y a todo el ancho.
- **Solo web:** sin API, migración, contrato ni dependencias nuevas.

## Consecuencias

- El menú pregunta a la API si se puede conectar y crear en el primer cliente del que se es dueño; la respuesta se guarda en memoria
  mientras dure la página, y un fallo no se guarda.
- Un acceso rápido nuevo va en `screens/shortcuts.tsx`.
- **Nota (2027-01-02):** al entrar se va al dashboard, no a Clientes; un enlace a otra pantalla sigue en ella. El menú se encoge y se
  amplía en 200 ms, sin efecto si el sistema pide menos movimiento.
- **Nota (2027-01-02):** Jorge pidió que el título de cada pantalla siga a la vista al bajar y que las tablas enseñen cinco filas
  como mucho, con el resto dentro de la tabla. `PageHeader` queda fijo, con sus acciones y pestañas, menos en pantallas muy bajas.
  `components/Rows.tsx` limita las listas de clientes, proyectos, «Requiere tu atención» (que ya enseña todo) y mapas guardados,
  y nunca pasa de tres cuartos de la pantalla. Los informes para el cliente no cambian: al imprimir faltarían filas.
- **Nota (2027-01-02):** «Clientes» pasa de lista a tabla, con el formato de la de proyectos: estado, proyectos, urgentes, tareas sin
  cerrar y rol. Toda la fila abre el cliente. Con datos que la pantalla ya pedía; Jorge aprobó la vista previa.
- **Nota (2027-01-02):** los proyectos de un cliente también van en tabla: estado, tareas, mapa, comprobaciones de GitHub y acciones.
  Las acciones del mapa y de las comprobaciones son enlaces. Por debajo de 1280 px cada proyecto es un bloque. Jorge aprobó la vista previa.
- **Nota (2027-01-02):** en esa tabla cada proyecto ocupa una sola línea con textos cortos, y una flecha abre su detalle con los textos
  completos y las acciones (`screens/ProjectsTable.tsx`). Un permiso perdido se ve en la línea, en rojo. Por debajo de 1024 px cada
  proyecto es un bloque. Jorge aprobó la vista previa.
