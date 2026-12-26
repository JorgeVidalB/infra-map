# ADR-061: Arreglar avisos del informe

- **Estado:** Aceptada
- **Fecha:** 2026-12-26

## Contexto

El informe explica cada problema y cómo se arregla ([ADR-047](047-informe-semaforo.md)), y la 11.1 ya propone
cambios con un PR ([ADR-060](060-editar-desde-el-mapa.md)), pero solo en `.infra-map.yaml`. La tarea 11.2 lleva
ese camino al código, sin IA y sin ejecutar el proyecto.

## Opciones consideradas

| Tema                | Opción                                              | A favor                              | En contra                                     |
| ------------------- | --------------------------------------------------- | ------------------------------------ | --------------------------------------------- |
| Qué se arregla      | **Cambiar un valor ya escrito** (elegida)           | No hay que adivinar nada             | Cubre pocos avisos                            |
| Qué se arregla      | También Dockerfiles, claves y migraciones           | Cubre más                            | Puede romper la aplicación o no resolver nada |
| Permiso «Workflows» | **No pedirlo** (elegida)                            | Una clave robada no toca workflows   | Esos avisos solo tienen instrucciones         |
| Permiso «Workflows» | Pedirlo                                             | Permite fijar acciones de terceros   | Con la clave se podría llegar a los secretos  |
| Dónde se calcula    | **En el proceso aislado de los análisis** (elegida) | El código se lee lejos de las claves | Tarda más que un clic                         |
| Dónde se calcula    | En la API                                           | Más rápido                           | Un archivo hostil se lee junto a las claves   |
| Dónde se calcula    | En el mapa, al analizar                             | Ya estaría listo                     | Un mapa subido a mano podría pedir cambios    |

## Decisión

Diseño A1–A9 aprobado por Jorge el 2026-12-26.

- **A1 Qué se arregla:** cookies de sesión con `secure` u `httpOnly` a `false`, cookies de Django a `False` y la
  comprobación de certificados desactivada en JavaScript, Python y Go. La lista es `FIXABLE_RULE_IDS`. Si la
  opción falta, o el lenguaje es otro, no se arregla solo.
- **A2 Qué no:** claves y `.env`, JWT, Dockerfiles, base de datos y workflows.
- **A3 Permisos:** los mismos de la 11.1, sin «Workflows».
- **A4 Dónde se calcula:** en el proceso aislado de los análisis ([ADR-056](056-analisis-automatico.md)).
- **A5 Antes del PR:** el archivo es el mismo que el del mapa; la API solo acepta cambios de una lista cerrada en
  los archivos del aviso; y al volver a analizar, el aviso ya no está y no aparece otro.
- **A6 Un PR por problema,** con todos los lugares que se puedan arreglar, y dice cuáles quedan. No puede haber
  dos abiertos para el mismo problema.
- **A7 Qué ve la persona:** los archivos, el cambio y qué debe probar; después, el estado del PR.
- **A8 Quién:** dueños y editores proponen; el cliente acepta en GitHub.
- **A9 Los demás avisos:** «Copiar para quien programa».

### Detalles

- **Trabajo:** tabla `alert_fix`. Mientras se prepara, la fila guarda el hash de la clave de su proceso, que usa
  las mismas rutas `/v1/jobs` que un análisis. No pasa por la cola: hay alguien esperando. Dos a la vez por
  workspace, y uno sin noticias se da por perdido a los 12 minutos.
- **Qué recibe el proceso:** el texto de los archivos (20 como mucho) y las líneas del aviso. Los lugares salen del
  mapa guardado, no de la petición.
- **Qué puede devolver:** posiciones y un valor de la lista cerrada de `packages/override/src/patches.ts`. La API
  comprueba que en esa posición está el valor contrario.
- **Mapas sin commit** (subidos con la CLI): no se puede saber si el código es el mismo, así que no se arregla.
- **Escritura:** un solo commit con la API de Git, y después la rama y el PR. Solo archivos normales, nunca enlaces
  simbólicos ni rutas que empiezan por punto.

## Consecuencias

- Nuestro código deja de escribir solo `.infra-map.yaml`. Sigue sin escribir nunca en `.github/` ni en una rama
  que ya exista.
- Infra Map no ejecuta la aplicación: el PR lo dice y explica qué probar.
- En los cinco repos reales de las fixtures no aparece ninguno de los cuatro avisos. Abundan los de workflows y
  Dockerfiles.
- Pendiente aparte: `deployment/unpinned-action` no reconoce `.github/workflows/actions.lock`.
