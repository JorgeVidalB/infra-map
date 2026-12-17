# ADR-036: Cobertura y análisis multilenguaje

- **Estado:** Aceptada (2026-12-17, con la 6A.1)
- **Fecha:** 2026-12-17

## Contexto

El 2026-12-17 se analizó en local un repo privado real (back en Go, web en React, landing en
Astro, Terraform, servicios de AWS y de mensajería, Postgres administrado). El grafo salió con 9
nodos, 6 aristas y 32 hallazgos. Lo de JS/TS, Docker y GitHub Actions salió bien, pero:

1. el back en Go (101 archivos) salió vacío **y sin aviso**: no hay detector de `go.mod` ni
   reglas para Go;
2. los servicios de AWS no aparecen como nodos, solo "Terraform: 5 archivos";
3. un servicio externo de mensajería no aparece, porque la lente de comunicación solo lee JS y
   Python;
4. el Postgres administrado no aparece, solo el Postgres local del compose;
5. 57 migraciones `.sql` no generan hallazgos en la lente de datos;
6. hay ruido: 7 "posible secreto" en `.env.example`, `env.*.example.yaml`, el compose local y un
   workflow de tests, y un aviso por un `.env` que no está versionado.

Con el nuevo alcance (crear, editar, mantener y entregar muchos productos de clientes), el
analizador tiene que servir para cualquier tecnología y **decir lo que no entiende**. Siguen
valiendo las restricciones del [ADR-009](009-linea-base-seguridad.md), del
[ADR-012](012-pipeline-analizador.md) y del [ADR-027](027-analisis-de-codigo.md): no se ejecuta
nada, todo pasa por `RepoReader`, el análisis es determinista y el código no sale de la máquina.

## Opciones consideradas

| Tema                 | Opción                                                                     | A favor                                                                           | En contra                                                                 |
| -------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| M1 cobertura         | Usar las `warnings` que ya existen                                         | El contrato no cambia                                                             | Texto suelto: el visor no puede mostrar qué partes quedan sin cubrir      |
| M1 cobertura         | **Bloque `coverage` en el grafo**                                          | El visor lo muestra por carpeta; los diffs de la fase 8 lo comparan               | Contrato 0.5.0; hay que regenerar los ejemplos y las instantáneas         |
| M1 cobertura         | Solo en la salida de la CLI                                                | Sencillo                                                                          | No llega al visor ni a la API                                             |
| M2 motor             | **tree-sitter en WASM (ADR-027), con gramáticas y reglas como datos**      | Un motor ya probado; un lenguaje nuevo es una gramática más sus reglas            | Cada gramática suma de 0,4 a 1,5 MB                                       |
| M2 motor             | Un parser por lenguaje, o ast-grep                                         | —                                                                                 | Descartados en el ADR-027 (varios motores, binarios nativos)              |
| M3 huellas           | **Catálogo propio en datos, tras comprobar qué cubre `stack-analyser`**    | Independiente del lenguaje; cada entrada se prueba sola; sin duplicar el catálogo | Hay que mantenerlo                                                        |
| M3 huellas           | Solo `stack-analyser`                                                      | Nada que mantener                                                                 | No mira variables de entorno ni recursos de Terraform                     |
| M4 `.env` versionado | **Comprobar si `.gitignore` lo ignora, con el comparador de globs propio** | Texto plano y comparador ya usado ([ADR-015](015-detector-monorepo.md))           | No ve un `.env` añadido con `git add -f`                                  |
| M4 `.env` versionado | Leer `.git/index`                                                          | Exacto                                                                            | Formato binario: más superficie de ataque al parsear entrada no confiable |
| M5 IA de respaldo    | **Diferida: se decide en su propio ADR**                                   | Sin coste ni datos a terceros mientras tanto                                      | Lo que el catálogo no reconoce solo queda como "no cubierto"              |

## Decisión

Se proponen las opciones en negrita.

- **M1 — Cobertura honesta (primero):** el grafo dice qué carpetas, lenguajes y manifiestos no se
  entendieron, con conteos y rutas en formato estricto (sin contenido del archivo). El visor lo
  muestra junto a cada nodo vacío. Sube el contrato a 0.5.0.
- **M2 — Un motor, muchos lenguajes:** tree-sitter en WASM, con gramáticas y reglas como datos.
  Go va primero (`tree-sitter-go`, MIT); después Java, C#, PHP, Ruby, Rust y Kotlin, uno por PR.
  Esto amplía la regla C4 del ADR-027: un lenguaje nuevo entra con fixtures sintéticos aunque no
  haya un repo público de prueba.
- **M3 — Huellas independientes del lenguaje:** un catálogo de datos con:
  - manifiestos (`go.mod`, `pom.xml`, `build.gradle`, `Gemfile`, `composer.json`, `Cargo.toml`,
    `*.csproj`);
  - nombres de variables de entorno (`DATABASE_URL` con el host de un proveedor conocido,
    `AWS_*`…), sin leer ni guardar nunca el valor;
  - recursos de Terraform, Dockerfiles, Kubernetes y SDKs conocidos.
- **M4 — Menos ruido:**
  - lo que está en `*.example*`, en plantillas o en un compose local baja a "info";
  - un `.env` que `.gitignore` ignora no genera aviso.
- **M5 — IA de respaldo:** decisión diferida. Su ADR compara: modelo local, API con datos
  mínimos (sin código, solo nombres) o desactivada por defecto, con coste, privacidad y
  determinismo. Solo se usaría para lo que el catálogo no reconoce y nunca para quitar hallazgos.
- **M6 — Reutilización** (licencias comprobadas el 2026-12-17 con la API de GitHub):

  | Proyecto                     | Licencia   | Uso                                                                                       |
  | ---------------------------- | ---------- | ----------------------------------------------------------------------------------------- |
  | `specfy/stack-analyser`      | MIT        | Ya en uso ([ADR-013](013-integracion-stack-analyser.md)); se revisa qué manifiestos cubre |
  | `github-linguist/linguist`   | MIT        | Su `languages.yml` como datos de extensión → lenguaje para la cobertura                   |
  | `go-enry/go-enry`            | Apache-2.0 | Escrito en Go: no sirve como dependencia; misma fuente de datos que linguist              |
  | `tree-sitter/tree-sitter-go` | MIT        | Gramática de Go (M2)                                                                      |
  | `CodeBoarding/CodeBoarding`  | MIT        | LLM más análisis estático, en Python: ideas, no dependencia                               |
  | `swark-io/swark`             | AGPL-3.0   | Diagramas con LLM: no se copia código (licencia incompatible con FSL)                     |
  | Archify                      | —          | Varios repos con ese nombre; no se pudo confirmar cuál es la herramienta: no se usa       |
  | Lovable, v0                  | Cerradas   | Solo como referencia de producto                                                          |
  | `stackblitz/bolt.new`        | MIT        | Referencia para la fase 10; sin cambios desde dic-2024                                    |

- **M7 — Tests:** solo fixtures sintéticos que imiten la estructura del repo privado; nunca su
  código, ni en fixtures, ejemplos o issues. Al cerrar cada tarea se vuelve a correr la CLI en
  local sobre el repo privado y se compara.

## Consecuencias

- **Orden:** cobertura → Go → catálogo de huellas → migraciones `.sql` → ruido → más lenguajes
  (fase 6A del roadmap). Cada tarea empieza con su diseño.
- **Contrato:** 0.5.0 con `coverage`; hay que regenerar los ejemplos y las instantáneas de los
  repos reales.
- **Tamaño:** la CLI crece con cada gramática; si pesa demasiado, las gramáticas se cargan bajo
  demanda.
- **Privacidad:** sin cambios: el código no sale de la máquina mientras M5 siga diferida.

> **Nota (2026-12-17, tarea 6A.1):** M1 se concreta en el [ADR-038](038-cobertura-honesta.md)
> (contrato 0.5.0). Este ADR pasa a Aceptada.
