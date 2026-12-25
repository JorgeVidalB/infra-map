# ADR-059: Estado en vivo

- **Estado:** Aceptada
- **Fecha:** 2026-12-25

## Contexto

La tarea 7.6 pide mostrar cómo está un proyecto ahora: el último resultado de GitHub Actions y si su web
responde. Por ahora no se contrata ningún servicio, así que todo tiene que funcionar en local.

## Opciones consideradas

| Tema                | Opción                                                           | A favor                                      | En contra                                                   |
| ------------------- | ---------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------- |
| Dónde guardarlo     | **Aparte del mapa, solo lo último** (elegida)                    | Cambia sin analizar otra vez                 | Una tabla más                                               |
| Dónde guardarlo     | Como hallazgo del mapa ([ADR-011](011-diseno-contrato-graph.md)) | Un solo sitio                                | El mapa describe el código, y el estado cambia sin él       |
| Cómo enterarse      | **El repaso y un botón** (elegida)                               | Funciona en local                            | Hasta 5 minutos de retraso                                  |
| Cómo enterarse      | Avisos de GitHub                                                 | Al momento                                   | No llegan a local; se añaden al publicar                    |
| Permiso             | **Uno aparte del que lee el código** (elegida)                   | Sin aprobarlo, el mapa se sigue actualizando | Más peticiones a GitHub                                     |
| Permiso             | El mismo                                                         | Menos peticiones                             | GitHub lo niega entero, y parecería un repositorio retirado |
| Vigilar webs caídas | **Después de publicar** (elegida)                                | Vigila siempre                               | Falta hasta entonces                                        |
| Vigilar webs caídas | Ahora, en local                                                  | Se ve antes                                  | Con el ordenador dormido no vigila                          |

## Decisión

Diseño E1–E6 aprobado por Jorge el 2026-12-25.

- **E1 Qué se muestra:** el último resultado de cada comprobación en la rama por defecto.
- **E2 Permiso:** `actions: read`, solo lectura. Cada cuenta conectada lo aprueba una vez.
- **E3 Cuándo:** con el repaso de [ADR-057](057-actualizar-solo.md) y al pulsar «Actualizar».
- **E4 Dónde se guarda:** tabla `repository_checks`, una fila por repositorio, sin historial.
- **E5 Dónde se ve:** en la lista de proyectos y arriba del mapa, no en cada pieza: GitHub no dice a cuál
  corresponde.
- **E6 Webs caídas:** después de publicar. Visitar direcciones que escribe un cliente exige protecciones
  propias contra SSRF.

### Detalles

- **Quién decide el estado:** solo cuentan `push`, `schedule`, `workflow_dispatch`,
  `repository_dispatch` y `dynamic`, y del propio repositorio. Un comentario o el PR de una copia ajena
  también ejecutan workflows, y no pueden cambiar el estado del proyecto.
- **No cuentan** las ejecuciones omitidas, las de workflows borrados o desactivados ni las de
  actualizaciones de Dependabot.
- Se miran las 100 últimas ejecuciones de la rama y se guardan 20 comprobaciones como mucho; primero,
  las que fallan.
- **Qué se guarda:** nombre (sin caracteres de control, 100 como mucho), resultado, fecha e id de la
  ejecución. Nunca los registros. El enlace lo construye la API.
- **Sin el permiso aprobado,** GitHub responde 422 al pedirlo. La API lo apunta y la web lo explica.
- Son cuatro peticiones más por repositorio en cada repaso; se queda lejos del límite de GitHub.

## Consecuencias

- Cambia lo previsto en [ADR-011](011-diseno-contrato-graph.md): el estado en vivo no entra en el mapa.
- Hay que añadir `actions: read` a la app de GitHub de cada entorno y aprobarlo en cada instalación.
- La edición por PR (fase 11) reutiliza esta lectura para saber si un cambio pasa sus comprobaciones.
- Al publicar: aviso `workflow_run` y vigilancia de webs, con su propio diseño.
