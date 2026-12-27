# ADR-066: Historial y comparación de mapas

- **Estado:** Aceptada
- **Fecha:** 2026-12-27

## Contexto

Cada proyecto guarda hasta 200 mapas ([ADR-057](057-actualizar-solo.md)), pero solo se ve el último. La fase 8 enseña el
historial y qué cambió entre dos mapas, también a quien no programa. Sin contratar servicios.

En los 8 últimos cambios del mapa de ejemplo de este repositorio (32 piezas), 3 no cambiaron nada y en los otros 5 entre 2
y 21 piezas solo cambiaron de línea en su archivo. Comparar los archivos tal cual llenaría la lista de ruido.

## Opciones consideradas

| Tema                 | Opción                                                | A favor                         | En contra                                       |
| -------------------- | ----------------------------------------------------- | ------------------------------- | ----------------------------------------------- |
| Quién compara        | **El navegador; la API guarda las cuentas** (elegida) | No carga el servidor            | Se descargan dos mapas                          |
| Quién compara        | La API                                                | Una respuesta pequeña           | Dos mapas de hasta 50 MB por petición           |
| Pieza que se mueve   | **Quitada y añadida, con una nota** (elegida)         | No adivina                      | Dos líneas en vez de una                        |
| Pieza que se mueve   | Unirlas por nombre                                    | Una línea                       | Puede unir dos piezas distintas                 |
| Cambio de analizador | **Huella del código en cada mapa** (elegida)          | No depende de subir una versión | Avisa aunque el cambio no toque ninguna regla   |
| Cambio de analizador | Versión a mano                                        | Legible                         | Si se olvida, culpa a tu código de lo que no es |
| Al llegar a 200      | **Borrar antes los que no cambiaron nada** (elegida)  | El historial llega más atrás    | Se pierde el commit de esos mapas               |
| Al llegar a 200      | Borrar siempre el más antiguo                         | Más simple                      | Muchos huecos los ocupan mapas iguales          |

## Decisión

Diseño H1–H10 aprobado por Jorge el 2026-12-27.

- **H1 Dónde:** una pestaña «Cambios» en el proyecto.
- **H2 Por defecto:** cada mapa con el anterior; se pueden elegir otros dos.
- **H3 Qué cuenta:** piezas (nombre, tipo, sitio y tecnologías con su versión), conexiones y problemas.
- **H4 Piezas movidas:** quitada y añadida, con la nota «puede ser la misma».
- **H5 Problemas:** «ya no aparece», nunca «arreglado».
- **H6 Analizador:** cada mapa dice con qué versión se hizo, y se avisa si son distintas.
- **H7 Quién compara:** el navegador.
- **H8 Al llegar a 200:** se borra antes el más antiguo que no cambió nada.
- **H9 Mapas antiguos:** solo para mirar.
- **H10 Quién:** todos los miembros del workspace.

### Detalles

- **Comparar** (`packages/graph-schema/src/compare.ts`): función pura. Piezas por `id`; conexiones por origen, destino y tipo;
  problemas por lente, regla, pieza y archivo, contando repeticiones. No cuentan la línea, la actividad ni la descripción.
- **Cuentas:** `analysis_run` guarda siete, calculadas contra el mapa anterior en la misma transacción que lo inserta. Van
  vacías en el primero y en los de antes de esta decisión.
- **Huella:** el empaquetado añade a `generator.version` doce cifras del SHA-256 del código del analizador y de
  `packages/override` (`apps/analyzer/scripts/fingerprint.ts`). Sin empaquetar no se pone: el mapa de ejemplo no cambia.
- **Al borrar** uno sin cambios, las cuentas del siguiente siguen valiendo: su anterior era igual.
- **API:** `GET …/analyses` añade el commit, la versión del analizador, la luz del informe y las cuentas.
- **Web** (`screens/changes.tsx`): un mapa anterior va en la URL como `?version=<id>`. Con él abierto no hay tareas,
  arreglos, piezas ni ediciones. Los mapas sin cambios se esconden, salvo el último y el abierto.
- **Comparación** (`graph/comparison.ts`, en un worker que se cierra al terminar): los dos mapas van en la URL como
  `?desde=<id>&hasta=<id>` y se ordenan por fecha. Lo que lleva dentro una pieza nueva se cuenta, no se repite. Cada lista
  enseña 100 como mucho, con su total. El enlace a GitHub usa el repositorio conectado y los commits guardados.

## Consecuencias

- Los mapas de antes se pueden abrir y comparar, pero salen sin resumen y sin saber con qué versión se hicieron.
- Guardar un mapa lee también el anterior. Es lineal, y el proyecto ya estaba bloqueado.
- El informe de entrega podrá decir qué cambió entre dos entregas; se decide después de probar esta fase.
