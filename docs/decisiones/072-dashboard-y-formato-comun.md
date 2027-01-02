# ADR-072: Dashboard y formato común de las pantallas

- **Estado:** Aceptada
- **Fecha:** 2027-01-02

## Contexto

Jorge pidió que la página de inicio sea un dashboard con acceso a lo más importante, y que todas las pantallas tengan el mismo
formato: un título arriba a la izquierda que diga de qué trata y las mismas proporciones. Dio como referencia otro proyecto suyo,
Cloki, y aprobó la propuesta visual el 2027-01-02. Es otra excepción a las funciones congeladas.

## Opciones consideradas

| Tema    | Opción                                                | A favor                                | En contra                                       |
| ------- | ----------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| Aspecto | **Estructura de Cloki, colores de hoy** (elegida)     | Sigue siendo Infra Map, claro y oscuro | No es idéntico a la referencia                  |
| Aspecto | Marco siempre oscuro, como Cloki                      | Más parecido                           | El modo claro deja de serlo del todo            |
| Datos   | **Las rutas que ya hay, para cada cliente** (elegida) | Sin API ni migración nuevas            | Tres peticiones por cliente, cinco si algo urge |
| Datos   | Una ruta nueva con todos los proyectos                | Una sola petición                      | Otra ruta que mantener                          |

## Decisión

- **Dashboard (D1):** sustituye a Inicio ([ADR-071](071-pagina-de-inicio.md)). Cuatro cifras de todos los clientes, «Requiere tu
  atención», accesos rápidos y todos los proyectos con filtros. Cada cosa lleva a su pantalla.
- **Cabecera común (D2):** `PageHeader`, con las pantallas de encima, el título, una línea que lo explica y las acciones a la derecha.
  Es el `h1` de la pantalla.
- **Mismas proporciones (D3):** `PAGE_PADDING` y `PAGE_WIDTH` (1440 px como mucho) en todas. Solo el mapa ocupa todo el ancho. Entrar,
  recuperar y la invitación son una sola tarjeta en el centro.
- **Pestañas (D4):** dentro de un proyecto el título es la pestaña; el proyecto va debajo y las pestañas, bajo el título.
- **Informes (D5):** los que se imprimen para el cliente no cambian de tamaño ni de contenido.
- **Solo web (D6):** sin API, migración, contrato ni dependencias nuevas.

## Consecuencias

- Una pantalla nueva empieza por `PageHeader` y usa `Panel` para cada bloque.
- Si no se leen los proyectos de un cliente, el dashboard lo dice; si no se sabe cuál urge, lleva a su cliente. Nunca dice que no
  hay nada pendiente por un fallo.
- «Último análisis» solo sale en los proyectos que se analizan en la nube: los mapas subidos con la CLI no lo traen en estas rutas.
- **Nota (2027-01-02):** los accesos rápidos pasan al menú y el dashboard cambia de orden ([ADR-074](074-marco-de-las-pantallas.md)).
