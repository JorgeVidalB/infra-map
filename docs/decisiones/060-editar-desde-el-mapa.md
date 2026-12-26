# ADR-060: Editar desde el mapa

- **Estado:** Aceptada
- **Fecha:** 2026-12-25

## Contexto

La fase 11 permite cambiar un producto desde el visor, y que cada cambio llegue al repositorio como PR. La
tarea 11.1 empieza por lo de menos riesgo: corregir el propio mapa. La GitHub App actual es de solo lectura
([ADR-051](051-github-app.md)).

## Opciones consideradas

| Tema                 | Opción                                                                      | A favor                                    | En contra                                     |
| -------------------- | --------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------- |
| Por dónde empezar    | **Corregir el mapa** (elegida)                                              | No toca el código del cliente              | Aún no cambia el producto                     |
| Por dónde empezar    | Cambiar código                                                              | Más valor                                  | Más riesgo sin haber probado el camino        |
| Dónde guardarlo      | **`.infra-map.yaml`** ([ADR-019](019-override-infra-map-yaml.md)) (elegida) | Vive con el código y se revisa             | Se ve al aceptar el PR                        |
| Dónde guardarlo      | En nuestra base                                                             | Se ve al momento                           | El cliente no lo tiene ni lo revisa           |
| Permiso de escritura | **Una segunda GitHub App** (elegida)                                        | Quien solo mira nunca da permiso de cambio | Dos apps que instalar                         |
| Permiso de escritura | Ampliar la actual                                                           | Una sola app                               | Todos los clientes tendrían que dar escritura |
| Cambiar el archivo   | **Cambiar el texto en su sitio** (elegida)                                  | Lo demás queda igual, byte a byte          | Más código propio                             |
| Cambiar el archivo   | Que lo escriba la biblioteca `yaml`                                         | Menos código                               | Cambia el formato de líneas que nadie pidió   |

## Decisión

Diseño F1–F8 aprobado por Jorge el 2026-12-25.

- **F1 Qué se edita:** el nombre y la descripción de una pieza, u ocultarla.
- **F2 Dónde se guarda:** en el `.infra-map.yaml` del repositorio.
- **F3 Permiso:** una segunda GitHub App con `contents: write` y `pull_requests: write`, sin `workflows`.
- **F4 Cómo llega:** siempre una rama nueva y un PR, nunca la rama principal.
- **F5 Quién lo acepta:** el cliente, en GitHub.
- **F6 Quién propone:** dueños y editores. Solo un dueño instala la app.
- **F7 Varios cambios** de un proyecto van juntos en una sola propuesta.
- **F8 Sin IA.**

### Detalles

- **Límites al leer** (2026-12-26): como mucho 100 niveles y 2000 claves por mapa, comprobados antes de
  interpretar el archivo. Sin ellos, uno de 256 KiB hecho a propósito podía parar la API casi medio minuto.
- **Un paquete común:** `packages/override` lee y cambia el archivo. Lo usan el analizador y la API, así que
  lo que la API acepta es lo que el analizador lee, con las mismas reglas de texto y de secretos.
- **Cambiar el archivo:** `yaml` solo dice dónde está cada valor. Al terminar, el archivo se vuelve a leer: si
  el cambio no surte efecto o cambió algo más (un alias compartido, una entrada mal escrita), no se propone
  nada.
- **Activarlo:** un dueño confirma en GitHub quién es, y solo se activa en los repositorios conectados donde
  esa persona puede escribir. Verlo no basta: si no, alguien con acceso de lectura podría abrir PR en un
  repositorio donde otro cliente instaló la app.
- **Permiso:** uno por operación, para un solo repositorio, y se anula al terminar.
- **Rama:** `infra-map/<id de la propuesta>`, creada desde el último commit. Si ya existe, falla; si algo sale
  mal después de crearla, se borra.
- **No pisar cambios:** si `.infra-map.yaml` no es el mismo que en el commit del mapa que veía la persona, se
  avisa y no se propone nada.
- **Una propuesta sin terminar por proyecto**, garantizado por la base. Una que se quedó a medias deja de
  contar a los 5 minutos.
- **El PR** dice qué piezas cambian, no los textos: podrían mencionar a alguien. Se ven en sus archivos.
  _Nota (2026-12-26): dice también los nombres, el de antes y el nuevo, porque los ids no se entendían. Van como
  código y sin comillas invertidas, así que no mencionan a nadie. Las descripciones siguen fuera._
- **Seguimiento:** tabla `map_proposal`, con quién propuso cada cambio, el estado del PR y sus comprobaciones.
  Se pregunta al abrir el proyecto o al pulsar «Actualizar». Un token de la API no puede proponer.

## Consecuencias

- Los permisos de GitHub no limitan archivos ni ramas: que solo se escriba `.infra-map.yaml`, y solo en ramas
  `infra-map/…`, lo garantiza nuestro código.
- El mapa muestra el cambio cuando el cliente acepta el PR.
- `yaml` pasa a ser dependencia de la API.
