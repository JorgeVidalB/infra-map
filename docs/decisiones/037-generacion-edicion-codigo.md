# ADR-037: Generación y edición de código

- **Estado:** Propuesta
- **Fecha:** 2026-12-17

## Contexto

Con el nuevo alcance (2026-12-17), Infra Map tiene que servir para **editar** un proyecto desde
el visor (fase 11) y **crearlo desde cero** eligiendo módulos (fase 10), también para quien casi
no programa. Cada producto es de un cliente distinto y se entrega con su código, documentación y
estado de seguridad (fase 13). Hay que decidir cómo se genera el código, dónde viven los
blueprints, cómo se aísla cada cliente y qué valida la CI. Restricciones:

- máxima seguridad: nada llega a la rama principal de un cliente sin revisión;
- el uso de un LLM es una decisión diferida: decide Jorge en su propio ADR;
- sin gasto en nube hasta tener clientes.

## Opciones consideradas

| Tema          | Opción                                                        | A favor                                                                      | En contra                                                        |
| ------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| G1 enfoque    | Solo plantillas deterministas                                 | Reproducible, auditable, sin coste ni datos a terceros                       | La lógica de negocio sigue siendo a mano                         |
| G1 enfoque    | Solo IA que propone PRs                                       | Flexible                                                                     | No determinista; coste; inyección de instrucciones desde el repo |
| G1 enfoque    | **Mixto: plantillas para la estructura, IA para la lógica**   | Base segura y repetible; la IA solo rellena, y siempre por PR                | Dos mecanismos; la parte de IA espera a su ADR                   |
| G2 salida     | **Siempre un PR con CI en verde y revisión humana**           | Nada entra sin revisión; deja historial                                      | Más lento que un push                                            |
| G2 salida     | Push directo                                                  | Rápido                                                                       | Sin revisión: descartado                                         |
| G3 blueprints | **Carpeta `blueprints/` en este monorepo, con test en la CI** | Se versionan y prueban junto al analizador; un PR cambia blueprint y su test | El repo crece; hay que separarlos si se vuelven muchos           |
| G3 blueprints | Repos de plantilla separados                                  | Independientes                                                               | Pruebas y versiones repartidas en muchos repos                   |
| G3 blueprints | Paquete npm                                                   | Versionado semver                                                            | Publicar paquetes; cadena de suministro más larga                |

## Decisión

Se proponen las opciones en negrita.

- **G1 — Enfoque mixto:** las plantillas generan la estructura (seguridad base, CI, tests, deploy
  y `graph.json` desde el día uno); la IA, cuando se decida su ADR, solo propone la lógica.
- **G2 — Todo por PR:** cualquier cambio, de plantilla o de IA, sale como PR en el repo del
  cliente, con CI en verde y revisión humana. Nunca un push directo ni una fusión automática.
- **G3 — Blueprints:** en una carpeta `blueprints/` de este monorepo. Un test de la CI genera
  cada blueprint y le pasa su propio `check`.
- **G4 — Aislamiento por cliente:**
  - un workspace, unos repos y una nube por cliente;
  - credenciales por cliente, nunca compartidas entre clientes;
  - la generación corre en un entorno efímero sin red, y el repo analizado sigue siendo entrada
    no confiable ([ADR-009](009-linea-base-seguridad.md)).
- **G5 — Qué valida la CI del repo generado:** su `check` (formato, lint, tipos, tests y build),
  que `infra-map analyze` produzca un grafo válido, gitleaks, CodeQL y ningún hallazgo de
  severidad alta.

## Consecuencias

- Las fases 11 (editar) y 10 (crear desde cero) parten de este ADR; cada una empieza con su
  diseño.
- La parte de IA queda bloqueada hasta el ADR del LLM: proveedor, coste, privacidad del código y
  defensa contra la inyección de instrucciones.
- Hacen falta permisos para abrir PRs en repos de clientes: depende del ADR de la GitHub App
  (7.1).
- Los blueprints se mantienen como código: Dependabot, auditoría y un test por blueprint.

## Nota (2026-12-18)

Jorge añade las apps mobile como objetivo futuro. No cambia este ADR ni se aplica todavía: los
blueprints (fase 10) y la edición (fase 11) para mobile se diseñarán al llegar, con las mismas
reglas (plantillas, todo por PR, aislamiento por cliente).
