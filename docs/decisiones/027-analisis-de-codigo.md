# ADR-027: Cómo se analiza el código

- **Estado:** Aceptada
- **Fecha:** 2026-12-15

## Contexto

La tarea 5.1 decide cómo leen el código las lentes de la fase 5: comunicación (5.2), seguridad (5.3) y datos y despliegue (5.5). Hasta ahora los detectores solo leen manifiestos y configuración ([ADR-012](012-pipeline-analizador.md)), y el [ADR-003](003-analizador.md) dejó esta decisión para la fase 5. Restricciones:

- El repo analizado es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)): no se ejecuta nada y ningún valor libre llega al grafo sin un formato estricto.
- El análisis es determinista: mismo commit, mismo grafo ([ADR-003](003-analizador.md)). Los diffs de la fase 8 dependen de ello.
- El mismo core corre en la CLI local y en el worker de la fase 7.
- Scripts de instalación bloqueados salvo lista explícita (`allowBuilds` y `strictDepBuilds`).
- Los 5 repos reales de las fixtures ([ADR-018](018-fixtures-repos-reales.md)) son JS/TS y Python.

Qué necesita cada lente:

| Lente                  | Qué busca                                                                 | Qué hace falta                                                                                   |
| ---------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 5.2 Comunicación       | Clientes HTTP, URLs base, endpoints consumidos                            | Distinguir `fetch("/api")` o `axios.create({ baseURL })` de un comentario: AST                   |
| 5.3 Seguridad          | Librerías de auth, manejo de tokens, secretos en código, deps vulnerables | Manejo de tokens: AST. Secretos: texto. Librerías: manifiestos. Deps vulnerables: base de avisos |
| 5.5 Datos y despliegue | Migraciones, modelos del ORM, Dockerfiles, workflows de CI                | Configuración: su propio formato. Modelos del ORM: AST                                           |

Datos del registro npm (2026-12-15):

- `web-tree-sitter` 0.27.3 (MIT, actualizado el 2026-12-14): WASM, sin scripts de instalación ni binarios nativos. 4,7 MB.
- Las gramáticas traen su `.wasm` compilado: Python 458 KB, JavaScript 412 KB, TypeScript 1,4 MB y TSX 1,4 MB. Sus paquetes declaran un script `install` (node-gyp) para el módulo nativo, que no se usa. `tree-sitter-typescript` no se actualiza desde nov-2024 (0.23.2).
- `tree-sitter` (nativo) se compila con node-gyp al instalar. `oxc-parser` (solo JS/TS) trae 19 binarios por plataforma; `@ast-grep/napi`, 9, con JS/TS/HTML/CSS de serie.

## Opciones consideradas

| Tema                   | Opción                                                      | A favor                                                                                                        | En contra                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 motor               | Heurísticas de texto (recorrido lineal, como `settings.py`) | Cero dependencias; rápido y determinista                                                                       | No distingue código, comentarios y tests: falsos positivos; reglas frágiles por lenguaje                                                        |
| C1 motor               | **AST con tree-sitter en WASM (`web-tree-sitter`)**         | Un motor para JS, TS, TSX y Python, ampliable; sin scripts ni binarios; el WASM aísla la memoria; determinista | Dependencia nueva (4,7 MB más gramáticas); `tree-sitter-typescript` lleva un año sin cambios; parseo síncrono                                   |
| C1 motor               | Un parser por lenguaje (`oxc-parser` para JS/TS)            | El más rápido y preciso en TS                                                                                  | No hay equivalente en Node para Python: dos motores y dos formas de escribir reglas; binarios nativos                                           |
| C1 motor               | `ast-grep` (`@ast-grep/napi`)                               | Reglas por patrón muy legibles (`fetch($URL)`)                                                                 | Binario nativo; Python solo con registro dinámico de lenguajes                                                                                  |
| C1 motor               | LLM como base                                               | Entiende casos ambiguos                                                                                        | Envía código a un tercero; no determinista; coste por análisis; el repo puede inyectar instrucciones al modelo (por ejemplo, ocultar hallazgos) |
| C2 papel del LLM       | **Fuera del analizador; se decide en su propio ADR (7.1)**  | Sin coste, sin datos a terceros, sin inyección de instrucciones                                                | Sin resúmenes ni nombres generados por ahora                                                                                                    |
| C2 papel del LLM       | Capa opcional apagada por defecto, solo resúmenes y nombres | Valor añadido sin tocar los hallazgos                                                                          | Decide ahora algo diferido (proveedor, coste, privacidad) sin necesidad                                                                         |
| C3 reglas              | **Consultas de tree-sitter como datos, una por `ruleId`**   | Cada regla se lee sola; añadir un lenguaje no toca el pipeline; tests por regla                                | Hay que aprender el lenguaje de consultas                                                                                                       |
| C3 reglas              | Código TS que recorre el árbol en cada regla                | Flexible                                                                                                       | Reglas largas y repetidas                                                                                                                       |
| C4 lenguajes           | **JS, TS, TSX y Python**                                    | Los de los repos reales; cubren los detectores actuales                                                        | Go, Java y el resto esperan                                                                                                                     |
| C4 lenguajes           | Además Go y Java desde el inicio                            | Más repos cubiertos                                                                                            | Sin fixtures reales que los prueben                                                                                                             |
| C5 configuración (5.5) | **Formato propio de cada archivo, sin AST de código**       | Dockerfile línea a línea, workflows con `yaml` (ya en uso), migraciones por ruta                               | —                                                                                                                                               |

## Decisión

Se eligen las opciones en negrita.

- **C1 — Motor:** AST con `web-tree-sitter` y las gramáticas en WASM.
  - Solo se carga el `.wasm` de cada gramática. Sus scripts de instalación se deniegan en `allowBuilds` (`false`).
  - El parser se crea en el core, detrás de un adaptador propio (como `stack-analyser`, [ADR-013](013-integracion-stack-analyser.md)): los detectores no importan `web-tree-sitter`, y cambiar una gramática no toca el pipeline.
  - Las versiones y la lista de paquetes exactos se fijan al implementar la 5.2, que es cuando entra la dependencia.
- **C2 — LLM:** fuera del analizador. Sigue siendo una decisión diferida y se tomará en su propio ADR en la fase 7 (7.1).
- **C3 — Reglas:** cada regla es una consulta de tree-sitter guardada como dato, con su `ruleId` (`communication/http-base-url`) y tests propios. El código TS solo valida y da formato a lo capturado.
- **C4 — Lenguajes:** JavaScript, TypeScript, TSX y Python. Uno nuevo entra cuando haya un repo real que lo pida, con su fixture.
- **C5 — Configuración:** Dockerfiles línea a línea, workflows con `yaml` y migraciones por ruta. Sin AST.
- **Seguridad y límites** (para cualquier regla):
  - Presupuesto propio para el código dentro de los límites del [ADR-012](012-pipeline-analizador.md): número máximo de archivos parseados y tope por archivo, más bajo que el general. Se saltan los archivos minificados y generados. Los valores se fijan en la 5.2.
  - Corte por archivo con el callback de progreso del parser, y el plazo cooperativo entre archivos.
  - Al grafo solo llegan literales con formato estricto. De una URL se descartan las credenciales y la query string, y pasa por `looksLikeSecret`.
  - Los errores del parser y de las consultas no se propagan: la advertencia guarda solo el tipo de error.
  - El código se lee siempre con `RepoReader`.
- **Fuera de este ADR:** las dependencias vulnerables (5.3) necesitan una base de avisos (por ejemplo, OSV), con red o incluida en el paquete. Se decide en la 5.3.
- **Contrato:** sin cambios.

## Consecuencias

- **Privacidad:** el código nunca sale de la máquina del usuario ni del worker.
- **Determinismo:** igual que los detectores actuales; las reglas se prueban con las fixtures de repos reales, que tendrán que guardar también los archivos de código que lean.
- **Coste:** la CLI crece unos 4,7 MB más las gramáticas (unos 3,7 MB las cuatro). El análisis lee muchos más archivos que hoy, por eso el presupuesto propio.
- **Mantenimiento:** `tree-sitter-typescript` lleva un año sin publicar. Si se queda atrás con la sintaxis nueva de TS, el adaptador permite cambiar esa gramática o el motor.
- La 5.2 empieza con su diseño: dependencias exactas, límites, primeras reglas y cambios en las fixtures.

> **Nota (2026-12-15, tarea 5.2):** dependencias fijadas: `web-tree-sitter` 0.27.3 y las gramáticas `tree-sitter-javascript` 0.25.0, `tree-sitter-typescript` 0.23.2 y `tree-sitter-python` 0.25.0, con sus scripts de instalación denegados. Límites, reglas y salida en [ADR-028](028-lente-comunicacion.md).
