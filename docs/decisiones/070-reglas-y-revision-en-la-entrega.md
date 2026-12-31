# ADR-070: El mapa guarda qué se buscó, y la entrega cuenta la última revisión

- **Estado:** Aceptada
- **Fecha:** 2026-12-31

## Contexto

La prueba en el Mac antes de la demo encontró seis fallos. Los más graves: «Analizar de nuevo» no hacía nada con el mismo código
aunque hubiera reglas nuevas; un mapa viejo decía que había buscado cosas que no buscó; y una entrega salía en verde con un
hallazgo manual de riesgo alto sin resolver. Jorge pidió corregirlos el 2026-12-31.

## Opciones consideradas

| Tema         | Opción                                           | A favor                              | En contra                                       |
| ------------ | ------------------------------------------------ | ------------------------------------ | ----------------------------------------------- |
| Qué se buscó | **Lista de reglas en el mapa** (elegida)         | Dice lo que de verdad se aplicó      | Cambia el contrato, a 0.7.0                     |
| Qué se buscó | Deducirlo de la versión del analizador           | Sin campo nuevo                      | Una huella no dice qué reglas había             |
| Repetir o no | **Comparar la versión del analizador** (elegida) | Cualquier cambio de reglas repite    | También repite con cambios que no son de reglas |
| Hallazgos    | **Los de la última revisión cerrada** (elegida)  | Son fijos y la persona ya los revisó | Para quitar uno hay que cerrar otra revisión    |
| Hallazgos    | Los del borrador                                 | Siempre al día                       | Un texto a medias llegaría al cliente           |

## Decisión

1. **Analizar de nuevo.** Con el mismo código solo se salta el análisis si la versión del analizador es la misma. Esa versión lleva
   una huella que ahora cubre también las reglas de `packages/graph-schema`. Ante la duda, se repite.
2. **Reglas en el mapa.** `analysis.rules` guarda cada regla aplicada; si una lente falla, las suyas no salen. De esa lista sale «Qué
   busca Infra Map». Un mapa sin ella dice que no consta qué se buscó. Sin avisos y con reglas que faltan, la luz es gris, también
   en la lista de proyectos. Si una regla existente aprende a encontrar más casos, se sube su número en `RULE_REVISIONS`.
3. **Entrega.** Cuenta los hallazgos abiertos de la última revisión cerrada: uno de riesgo alto la pone en rojo y uno medio, en
   amarillo. Los que ya da el mapa no se repiten. Lo revisado a mano sale de «Qué no se revisó». Nunca lleva rutas de archivos.
4. **Bases de datos.** Se comparan por motor, no por el nombre de la pieza: Postgres deja de salir como nueva si ya estaba.
5. **Resumen.** Filas de frontend, backend, base de datos, nube y otros servicios, con «No detectado». Si solo hay tablas, dice
   «Detectada, sin saber cuál».
6. **Revisión sin hallazgos.** Dice qué buscó Infra Map y qué se revisó a mano.
7. **Lenguajes.** El mapa no dice «Se entendió todo» si hay uno, como SQL, que no se analiza a fondo.

## Consecuencias

- Migración `0021`: columna `rules` en los mapas guardados. Hay que aplicarla antes de arrancar la API.
- Los proyectos ya guardados sin avisos salen en gris hasta que se analicen otra vez.
- Cambia lo aprobado en el [ADR-068](068-informe-revision.md): un hallazgo manual ya cuenta fuera del informe de revisión. La luz del
  Resumen y la de la lista siguen saliendo solo del mapa.
- Un hallazgo resuelto sigue contando hasta que se cierre otra revisión sin él. La pantalla de entregas lo avisa.
- Un aviso descartado como falso sigue saliendo en el Informe, el Resumen y la lista, que solo miran el mapa.
- Las entregas guardadas no cambian.

## Ajustes del 2026-12-31, antes de la demo

- **Aviso descartado:** no sale en la entrega ni cuenta en su luz; el informe dice cuántos se descartaron. Si después aparece en más
  lugares, vuelve a salir: alguno no lo ha visto nadie. En las revisiones anteriores a este cambio se reconoce por el título.
- **Qué cambió:** un aviso que estaba en la otra entrega y se descartó va en «Avisos descartados al revisar», no en «Problemas que
  ya no aparecen»: el mapa lo sigue dando.
- **Una sola lista:** la entrega junta los problemas del mapa y los hallazgos manuales, cada uno una vez, y los totales salen de esa
  lista. Un hallazgo manual con el título de otro es el mismo. Las mejoras van en su grupo, con su cuenta. Si la persona dio menos
  riesgo que el mapa a un aviso, manda el mapa.
- **Lista de proyectos:** dice «Hay reglas nuevas: analízalo de nuevo» si al último mapa le falta alguna regla de ahora. También sale
  si una lente falló en ese análisis, porque sus reglas no constan.
- **Bases de datos:** la entrega nombra el motor («Postgres»), no la pieza («db»).
- **Prioridad:** al elegir riesgo alto, un hallazgo pasa a «Ahora», salvo que la persona ya hubiera elegido otra.
- Las entregas ya guardadas se siguen viendo como se guardaron.
