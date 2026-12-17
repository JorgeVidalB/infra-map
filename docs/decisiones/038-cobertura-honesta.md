# ADR-038: Cobertura honesta

- **Estado:** Aceptada
- **Fecha:** 2026-12-17

## Contexto

Tarea 6A.1 del [ADR-036](036-cobertura-multilenguaje.md) (M1). En la prueba con un repo privado
real, el back en Go salió vacío y sin aviso. El grafo no tenía forma de decir qué partes no se
entendieron: las advertencias del análisis solo salen por la consola de la CLI y nunca llegan al
visor ni a la API.

## Opciones consideradas

| Tema        | Opción                                                              | A favor                                                         | En contra                                            |
| ----------- | ------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------- |
| K1 contrato | **Campo opcional `coverage` (0.5.0)**                               | Llega al visor y a la API; los grafos anteriores siguen válidos | Hay que regenerar ejemplos e instantáneas            |
| K1 contrato | Advertencias en el grafo                                            | Ya existen                                                      | Texto suelto: el visor no puede agruparlas           |
| K2 lenguaje | **Tabla propia de extensiones (referencia: linguist, MIT)**         | Sin dependencias; datos simples                                 | Hay que mantenerla                                   |
| K2 lenguaje | linguist como dependencia                                           | Completo                                                        | Es una gema de Ruby                                  |
| K3 estado   | **Fijo por lenguaje (`analyzed`, `manifest-only`, `unsupported`)**  | Determinista y fácil de probar                                  | No ve que un archivo concreto no tenía nada que leer |
| K3 estado   | Según lo que se leyó de verdad                                      | Más exacto                                                      | Depende del orden y del presupuesto de lectura       |
| K6 visor    | **Aviso en la cabecera, sección en la barra lateral y en el panel** | No inventa nodos                                                | Un hueco sin contenedor no se ve en el lienzo        |
| K6 visor    | Nodos "sin analizar" en el lienzo                                   | Más visible                                                     | Mezcla en el grafo cosas que no se detectaron        |

## Decisión

Se eligen las opciones en negrita.

- **K1 — Contrato 0.5.0:** `coverage: { complete, languages[], gaps[] }`.
  - `languages`: `name` (de la tabla, nunca del repo), `files` y `status`. Máximo 100.
  - `gaps`: `repo`, `path`, `reason`, `language?`, `files` y `nodeId?`. Máximo 500.
  - `reason`: `unsupported-language`, `unsupported-manifest`, `no-owner`, `limit` o `skipped`.
  - `validateGraph` comprueba que los lenguajes no se repiten, que cada `repo` está en
    `analysis.sources` y que cada `nodeId` existe.
- **K2 — Tabla de lenguajes** (`apps/analyzer/src/core/report/languages.ts`): unas 45
  extensiones de lenguajes de programación; el marcado y los datos (HTML, JSON, YAML) no cuentan.
  Shell y PowerShell se listan, pero no generan huecos (son auxiliares).
- **K3 — Estado fijo:** `analyzed` para JavaScript, TypeScript y Python; `manifest-only` para
  Terraform (la lente de despliegue lo cuenta); `unsupported` para el resto, SQL incluido hasta la
  6A.4. Un test comprueba que toda extensión con gramática está como `analyzed`.
- **K4 — Agrupación:** por el contenedor que contiene el archivo (`nodeId`). Fuera de ellos, o
  dentro de un contenedor en la raíz, por la carpeta de primer nivel (de segundo dentro de `apps/`,
  `packages/`, `services/`, `libs/`, `modules/` o `cmd/`); los archivos de la raíz, en `./`. Un
  hueco por carpeta, motivo y lenguaje. No cuentan los tests, `testdata/`, los ejemplos, la
  documentación ni las carpetas ocultas.
- **K5 — Manifiestos sin leer:** `go.mod`, `go.work`, `pom.xml`, `build.gradle(.kts)`,
  `Cargo.toml`, `Gemfile`, `composer.json`, `Package.swift`, `mix.exs`, `pubspec.yaml` y
  `*.csproj`, `*.fsproj` y `*.vbproj`: un hueco con la ruta exacta del archivo.
- **Archivos saltados:** `Diagnostics` guarda aparte (hasta 20 000) los archivos que no se leyeron
  (`skipped`: demasiado grandes, ilegibles, minificados o con tiempo agotado) o que quedaron fuera
  por un límite (`limit`). No dependen del tope de 200 advertencias.
- **Seguridad:** al grafo solo llegan rutas del índice de `RepoReader`, sin forma de secreto
  (`looksLikeSecret`) ni series aleatorias largas; un hueco con una ruta así se descarta.
- **K6 — Visor:** el worker calcula la cobertura al cargar (como mucho 100 huecos al hilo
  principal) y la ficha de cada nodo trae sus huecos (hasta 50). La cabecera avisa "N partes sin
  analizar" o "Análisis parcial"; la barra lateral tiene la sección "Cobertura" con los huecos y
  los lenguajes; el panel del nodo, "Sin analizar". Un grafo sin `coverage` no muestra nada.
- **K7 — CLI:** tras la línea del grafo, un resumen por stderr con hasta 20 huecos.

## Consecuencias

- El ADR-036 pasa a Aceptada: esta es su primera tarea.
- **Repos reales ([ADR-018](018-fixtures-repos-reales.md)):** la fixture reducida solo guarda los
  archivos que se leen, así que su cobertura no es la del repo completo. La comprobación de
  fidelidad compara los grafos sin `coverage`; las instantáneas guardan la cobertura de la
  fixture (sirve para comprobar el determinismo).
- La carpeta del módulo es `core/report/`: `coverage/` la ignoran `.gitignore` y el propio
  `RepoReader`. El reporte en lenguaje simple (6B) irá en la misma carpeta.
- En este repo aparecen dos huecos: las migraciones SQL de `apps/api/` y un archivo JavaScript de
  la raíz.
- La 6A.2 (Go) quita `go.mod` y `go.work` de los manifiestos sin leer y pasa Go a `analyzed`.
