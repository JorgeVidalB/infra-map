# ADR-068: Informe de revisión con hallazgos manuales

- **Estado:** Aceptada
- **Fecha:** 2026-12-30

## Contexto

La consultoría empieza por revisar proyectos de clientes. El informe de entrega ([ADR-065](065-entregar-a-clientes.md)) cuenta
un proyecto terminado: no dice el riesgo, la evidencia, el esfuerzo ni la prioridad de cada problema, y no admite lo que
encuentra una persona. Infra Map no revisa dependencias, permisos ni lógica de negocio, así que ese trabajo es manual.

Jorge aprobó el diseño R1–R8 el 2026-12-30, en un solo PR.

## Opciones consideradas

| Tema       | Opción                                      | A favor                                    | En contra                                             |
| ---------- | ------------------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| Dónde      | **Un informe nuevo en Infra Map** (elegida) | Parte de los avisos y guarda versiones     | Una pantalla y dos tablas más                         |
| Dónde      | Un documento para rellenar a mano           | Está antes                                 | Hay que copiar cada aviso                             |
| Esfuerzo   | **Lo pone siempre la persona** (elegida)    | El cliente no lee una cifra inventada      | Hay que rellenarlo en cada aviso                      |
| Esfuerzo   | Una propuesta por regla                     | Menos trabajo                              | Depende del proyecto, y nadie la comprobaría          |
| Quién arma | **Una función compartida** (elegida)        | La vista previa y lo guardado son lo mismo | Vive en `graph-schema`, que ya no es solo el contrato |

## Decisión

- **Hallazgo (R2):** título, riesgo (alto, medio, bajo) con qué puede pasar, evidencia, qué hacer, esfuerzo (pequeño, mediano,
  grande) y prioridad (ahora, pronto, más adelante).
- **Avisos del mapa (R3):** entran con los textos de su ficha, y se pueden editar. Sus lugares los pone la API al cerrar: archivo
  y línea, nunca el código. Uno falso se descarta con un motivo, que lee el cliente.
- **Hallazgos manuales (R4):** los mismos campos. Los de OSV-Scanner se escriben así; su archivo no se importa.
- **Luz (R5):** la pone el riesgo más alto, contando los manuales. Sin alto ni medio, es gris si falta código por analizar
  ([ADR-067](067-falso-verde.md)). La del mapa y la de la lista de proyectos no cambian.
- **Qué se revisó a mano (R6):** lo que la persona marca, con hasta dónde llegó, sale de «Qué no se revisó». Las listas son las de
  `review.ts`.
- **Borrador y versiones (R7):** un borrador por proyecto (`review_draft`), que se guarda solo; con número de revisión, para que
  dos ventanas no se pisen. Al cerrarlo queda un informe que no cambia (`review_report`), y el borrador sirve para el siguiente.
  Solo se cierra completo y con el último mapa. Prepara un dueño; leen todos los miembros, y ningún token.
- **PDF (R8):** cada hallazgo y las listas de qué se busca, qué no se revisó y qué falta por analizar no se parten entre páginas.
  También en el informe de entrega.

`packages/graph-schema/src/review-report.ts` junta el borrador con el mapa y arma el informe.

## Consecuencias

- El informe lleva rutas de archivos del cliente. El de entrega sigue sin llevarlas.
- Se rechazan los textos con claves de formato conocido. Las demás no se detectan, y la pantalla lo avisa.
- Si un aviso cambia de nivel en un mapa nuevo, se conserva el riesgo que puso la persona, y al lado sale el del mapa.
- Entran los 100 avisos más graves. Si hay más, el informe dice cuántos quedan y no puede ser verde.
- Un hallazgo que no quepa en una página se parte: el navegador no puede evitarlo.
- **Nota (2026-12-31):** la entrega cuenta los hallazgos de la última revisión cerrada ([ADR-070](070-reglas-y-revision-en-la-entrega.md)).
