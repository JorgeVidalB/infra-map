# ADR-069: Pantalla Resumen de cada proyecto

- **Estado:** Aceptada
- **Fecha:** 2026-12-31

## Contexto

Para saber cómo está el proyecto de un cliente hay que mirar en seis sitios: informe, mapa, tareas, cambios, revisiones y
entregas. Es el tercer punto antes de empezar la consultoría. Jorge aprobó el diseño S1–S7 el 2026-12-31, en un solo PR.

## Opciones consideradas

| Tema  | Opción                                     | A favor                     | En contra                                              |
| ----- | ------------------------------------------ | --------------------------- | ------------------------------------------------------ |
| Dónde | **Primera pestaña del proyecto** (elegida) | Junta lo que está repartido | Una pestaña más                                        |
| Dónde | Una pantalla general de todos los clientes | Vista global                | Repite en parte las listas de clientes y de proyectos  |
| Datos | **Los que ya da la API** (elegida)         | Sin API ni migración nuevas | Tres peticiones más al abrir el proyecto               |
| Datos | Una ruta nueva de la API con todo          | Una sola petición           | Otra ruta que mantener, y un fallo deja todo en blanco |

## Decisión

- **Al abrir un proyecto (S2)** se ve el resumen. La dirección sin `pantalla` es la suya, y el informe pasa a `?pantalla=informe`.
  Un enlace a una vista, una pieza o una lente sigue abriendo el mapa.
- **Estado (S3):** la luz del informe, con lo que falta por analizar y lo que Infra Map no revisa (`NOT_REVIEWED_SHORT`, en
  `review.ts`), también en verde ([ADR-067](067-falso-verde.md)).
- **Contenido (S4):** los tres primeros problemas; aplicaciones, bases de datos, servicios y tecnologías, que prepara el worker en
  `graph/overview.ts`; tareas, cambios, revisión y entregas. Cada bloque enlaza a su pantalla.
- **Solo lectura (S5):** sin edición ni PDF.
- **Cada bloque carga aparte (S6):** si uno falla, lo dice y los demás se ven. Nunca dice «ninguna» sin saberlo.
- **Dónde no sale (S7):** en los ejemplos, los archivos y los mapas anteriores de un proyecto, que siguen abriendo el informe.

## Consecuencias

- Un enlace guardado a un proyecto, sin `pantalla`, abría el informe y ahora abre el resumen.
- Los hallazgos manuales no cambian la luz: siguen solo en el informe de revisión ([ADR-068](068-informe-revision.md)).
- **Nota (2026-12-31):** la entrega sí los cuenta, y el Resumen separa frontend, backend, base de datos y nube
  ([ADR-070](070-reglas-y-revision-en-la-entrega.md)).
- Si Infra Map empieza a revisar dependencias o permisos, hay que cambiar `NOT_REVIEWED_SHORT`.
