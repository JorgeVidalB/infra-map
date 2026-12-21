# ADR-044: Manifiestos de PHP, Ruby y Rust con un detector genérico

- **Estado:** Aceptada
- **Fecha:** 2026-12-21

## Contexto

Tarea 6A.3b del [ADR-036](036-cobertura-multilenguaje.md). Un repo con `composer.json`, `Gemfile`
o `Cargo.toml` salía sin nodos: la cobertura ([ADR-038](038-cobertura-honesta.md)) los marcaba como
"manifiesto que no se lee". El catálogo de `stack-analyser` ([ADR-013](013-integracion-stack-analyser.md))
ya trae unas 250 reglas por ecosistema (`php`, `ruby`, `rust`). Quedan más lenguajes con
manifiesto (Java, C#, Kotlin; 6A.3c y 6A.6), así que copiar el detector de Go tres veces no escala.

## Opciones consideradas

1. **Detector genérico + un lector por lenguaje** (✅): el detector, el catálogo y las lentes son
   comunes; un lenguaje nuevo solo aporta su lector y una `ManifestSpec`.
2. **Un detector por lenguaje, copiando el de Go:** directo, pero triplica la lógica de nombres,
   versiones y nodos, y cada arreglo hay que repetirlo.
3. **Analizador de `stack-analyser` (`analyser`/`FSProvider`):** lee el disco por su cuenta, sin
   `RepoReader` ni sus topes (ADR-009); descartado como en el ADR-013.

## Decisión

Diseño B1–B6, aprobado por Jorge el 2026-12-21. Nombres en el código, M1–M4:

- **M1 · Detector genérico** (`detect/manifest-detector.ts`): un `app:<carpeta>` por manifiesto que
  describe una app, en carpetas que pasan `isLikelyApp`, con prioridad 8 (como Go y Python) y
  fusión con docker-compose. El lector devuelve un `AppManifest` (nombre, versión del lenguaje y
  dependencias de ejecución); el nombre visible es el último segmento seguro (`acme/shop` →
  `shop`) o la carpeta. Las especificaciones de PHP, Ruby y Rust viven en `detect/manifests.ts`.
- **M2 · Lectores sin dependencias nuevas ni ejecución** (`manifest/`):
  - `composer.json`: `JSON.parse` estricto; `require` sí, `require-dev` no; versión de PHP solo si
    la restricción es simple (`^8.2`).
  - `Gemfile`: es código Ruby y nunca se ejecuta; recorrido línea a línea de `gem`, `ruby` y
    bloques `group … do … end` (y la opción `group:`); las gemas solo de `development`/`test` no
    cuentan. Topes de líneas y de longitud; expresiones acotadas.
  - `Cargo.toml`: `parseToml` (tope de 256 KiB); solo con `[package]` es una app (la raíz de un
    workspace no); `[dependencies]` y `[target.*.dependencies]`, no `dev-` ni `build-`; un alias
    cuenta por su `package` real.
  - Los lockfiles no se leen todavía. Solo se copian versiones exactas `X.Y.Z`; los rangos, no.
  - Nombres validados por ecosistema (`isComposerName`, `isGemName`, `isCrateName`); la expresión
    de Composer se reescribió sin alternativas ambiguas (sin retroceso exponencial; hay test).
- **M3 · Catálogo:** nuevo tipo `DependencyEcosystem` (`npm`, `python`, `golang`, `php`, `ruby`,
  `rust`). `manifest-extra.ts` añade lo que falta (Rails, Sinatra, Sidekiq, Symfony, Slim, Axum,
  Actix Web, Rocket…) y un test comprueba que no duplica el catálogo. Los frameworks web nuevos
  cuentan como backend.
- **M4 · Lentes y cobertura:** las tablas de ORM y de autenticación se indexan por
  `DependencyEcosystem`, así que TypeScript obliga a completarlas al añadir un ecosistema
  (Eloquent, Doctrine, Active Record, Diesel, SeaORM, SQLx; Sanctum, Devise, jsonwebtoken…). La
  cobertura deja de marcar esos manifiestos como no leídos y pasa `.php`, `.rb` y `.rs` a
  `manifest-only`: se entiende el stack, no el código (eso llega con sus gramáticas en la 6A.6).

## Consecuencias

- Un repo PHP, Ruby o Rust muestra sus apps con su stack, ORM y autenticación.
- El detector de Go sigue aparte (lee `go.work` y `// indirect`); puede migrar al genérico más
  adelante si conviene.
- Lo dinámico de un `Gemfile` (`eval_gemfile`, gemas en bucles) no se ve; las versiones que
  vienen del workspace de Cargo (`workspace = true`) tampoco.
