# ADR-046: Gramáticas por lenguaje con un registro único

- **Estado:** Aceptada
- **Fecha:** 2026-12-21

## Contexto

Tarea 6A.6 del [ADR-036](036-cobertura-multilenguaje.md), la última de la 6A. Tras la 6A.3b y la
6A.3c, Java, C#, PHP, Ruby, Rust y Kotlin tienen nodos por su manifiesto, pero su código no se lee
(`manifest-only`): ni variables de entorno, ni URLs a otros servicios, ni claves en el código.
Añadir Go ([ADR-039](039-soporte-go.md)) obligó a tocar a mano la lista de lenguajes, el tipo
`Family` y la función `family()`, copiados en cuatro lentes y en el parser.

## Decisión

- **L1 — Un PR por lenguaje:** Java → C# → PHP → Ruby → Rust → Kotlin (por uso en SaaS).
- **L2 — Gramáticas:** paquetes MIT de tree-sitter con versión exacta y su script `install`
  denegado en `allowBuilds`; solo se carga su `.wasm` (ADR-027). Solo los usa la CLI: el bundle
  web no cambia.

  | Lenguaje | Paquete                                                                                            | `.wasm` |
  | -------- | -------------------------------------------------------------------------------------------------- | ------- |
  | Java     | `tree-sitter-java` 0.23.5                                                                          | 0,4 MB  |
  | C#       | `tree-sitter-c-sharp` 0.25.0                                                                       | 5,4 MB  |
  | PHP      | `tree-sitter-php` 0.24.2                                                                           | 1 MB    |
  | Ruby     | `tree-sitter-ruby` 0.23.1                                                                          | 2,1 MB  |
  | Rust     | `tree-sitter-rust` 0.24.0                                                                          | 1,1 MB  |
  | Kotlin   | `@tree-sitter-grammars/tree-sitter-kotlin` 1.1.0 (el paquete `tree-sitter-kotlin` no trae `.wasm`) | 3,4 MB  |

- **L3 — Registro único** (`apps/analyzer/src/core/code/languages.ts`): por lenguaje, su
  gramática, extensiones, familia de consultas, nombres y carpetas de tests y cabeceras de código
  generado. El parser, `codeLanguage`, `isGeneratedCode` y las lentes lo leen de ahí. Cada lente
  declara sus consultas como `Record<Family, …>`: un lenguaje nuevo no compila hasta que cada
  lente decide qué lee de él (aunque sea `""`). Los imports se resuelven con
  `resolveFileImports`, que elige el resolvedor de la familia.
- **L4 — Qué se lee:** huellas (variables de entorno y hosts en literales), comunicación (URLs de
  los clientes HTTP habituales, resueltos por sus imports) y, si es sencillo, alguna regla de
  seguridad en el código. La autenticación ya sale del manifiesto (ADR-044, ADR-045). Los modelos
  de ORM (JPA, EF Core, Eloquent, ActiveRecord, Diesel) quedan para una tarea de la lente de datos.
- **L5 — Se ignoran** los tests y el código generado de cada lenguaje, sin aviso.
- **L6 — Cobertura:** cada lenguaje pasa a `analyzed` en `report/languages.ts`.
- **L7 — Pruebas** con fixtures sintéticos; mismos plazos y límites por archivo; el contrato no
  cambia.

### Java (primer PR)

- Imports: nombre local → clase, solo para las clases que se siguen; `import pkg.*` no da nombres
  (no se sabe cuáles trae).
- Huellas: `System.getenv("X")`; hosts en `string_literal`, también en bloques `"""…"""`.
- Comunicación: `URI.create`, `new URI/URL` (java.net), métodos de `RestTemplate`,
  `WebClient`/`RestClient` (`create` y `baseUrl`), OkHttp (`Request.Builder().url`) y Retrofit
  (`baseUrl`). En una llamada sobre un valor (`method-first-arg`), si varias clases
  importadas tienen el método, gana la que nombra el receptor (`new Retrofit.Builder()`).
- Seguridad: clave de JWT escrita en el código con java-jwt (`Algorithm.HMAC256("…")`).
- Se ignoran `src/test/`, `*Test.java`, `*Tests.java`, `*TestCase.java` y `*IT.java`, y los
  archivos con la cabecera de protoc o una anotación `@Generated` de clase (sin sangría; la de
  Lombok va en los miembros).

### C# (segundo PR)

- `using`: cada clase que se sigue y vive en un espacio de nombres importado queda con su nombre
  corto; `System` y `System.Net.Http` cuentan siempre (`ImplicitUsings` del SDK). `using A = B;`
  da el alias.
- Huellas: `Environment.GetEnvironmentVariable("X")`; hosts en cadenas normales, `@"…"`,
  `"""…"""` e interpoladas.
- Comunicación: `new Uri(…)`, métodos de `HttpClient` y sus extensiones JSON, `new RestClient(…)`
  (RestSharp) y `RestService.For<T>(…)` (Refit).
- Seguridad: consulta `patterns` nueva, con una regla por nombre de captura (`PATTERN_RULES`), para
  patrones que se expresan enteros en la consulta: clave de JWT en
  `new SymmetricSecurityKey(Encoding.UTF8.GetBytes("…"))` y TLS sin verificar
  (`ServerCertificate(Custom)ValidationCallback` a `=> true` o a
  `DangerousAcceptAnyServerCertificateValidator`). Un `new(…)` sin tipo no se reconoce.
- Se ignoran `*Test.cs` y `*Tests.cs`, las carpetas de proyectos de tests (`Shop.Tests`), `bin/`,
  `obj/`, `*.Designer.cs`, `*.g.cs` y los archivos con la cabecera `// <auto-generated>`.
- Las carpetas que se saltan pasan a ser patrones (`skippedDirs: RegExp[]`).

### PHP (tercer PR)

- Gramática `tree-sitter-php.wasm` (la que admite HTML fuera de `<?php`).
- `use`: nombre local → clase (alias o último segmento); `new \Clase` con la ruta completa
  también cuenta en Guzzle.
- Huellas: `getenv("X")`, `env("X")` de Laravel, `$_ENV["X"]` y `$_SERVER["X"]`; hosts en
  cadenas, también interpoladas y heredoc.
- Comunicación: `curl_init`, Guzzle (`base_uri` y sus métodos) y el cliente `Http` de Laravel
  (estático y en cadena). Si el receptor no nombra la clase, gana la primera regla: Guzzle va
  antes, porque las cadenas de Laravel empiezan siempre por `Http::`.
- Seguridad: clave de JWT en `JWT::encode` (firebase/php-jwt) y TLS sin verificar
  (`CURLOPT_SSL_VERIFYPEER/HOST` a `false` o `0`, `'verify' => false` de Guzzle).
- Se ignoran `*Test.php`, `vendor/` y las vistas `*.blade.php`.
- Las cadenas interpoladas de PHP y C# comparten lectura (`{}` por cada expresión); los
  argumentos envueltos en `argument` (PHP, C#) se desenvuelven en la lente de seguridad.

### Ruby (cuarto PR)

- Sin imports: las constantes de Ruby son globales (Bundler carga las gemas), así que las que se
  siguen (`HTTParty`, `Faraday`, `JWT`…) cuentan sin `require`.
- Huellas: `ENV["X"]` y `ENV.fetch("X")`; hosts en cadenas y heredocs.
- Comunicación: `URI("…")`/`URI.parse` (Net::HTTP), HTTParty, rest-client y Faraday
  (`Faraday.new("…")` y `url:`).
- Seguridad: clave escrita en `JWT.encode/decode`, `JWT.decode(token, clave, false)` (firma sin
  verificar), `OpenSSL::SSL::VERIFY_NONE` y `ssl: { verify: false }`.
- Se ignoran `*_spec.rb`, `*_test.rb`, `spec/` y `vendor/`.

### Rust (quinto PR)

- `use`: nombre local → ruta (`env` → `std::env`, `Client` → `reqwest::Client`, listas y `as`).
  Los crates son globales: una ruta que empieza por uno que se sigue (`reqwest::get`), en un
  `use` o en el código, lo deja ligado. `resolveCallee` resuelve la primera parte de una ruta
  con `::` (`env::var` → `std::env::var`).
- Huellas: `env::var`, `std::env::var(_os)`, `dotenvy::var` y las macros `env!` y `option_env!`;
  hosts en cadenas normales y crudas.
- Comunicación: `reqwest::get`, métodos de un cliente de reqwest y `ureq::get/post/…`.
- Seguridad: clave escrita en `EncodingKey/DecodingKey::from_secret` (`b"…"` o `"…".as_bytes()`)
  y `danger_accept_invalid_certs/hostnames(true)`.
- Se ignoran `tests/`, `benches/`, `target/` y los archivos con `// @generated`.

### Kotlin (sexto PR)

- Imports como en Java (`resolveJavaImports`), más el alias `import a.B as C`; un `import a.*`
  (token suelto en esta gramática) no da nombres.
- Java y Kotlin comparten reglas (`JVM`): java.net (`URI(…)` y `URL(…)` son la forma de Kotlin
  de `new`), Spring, OkHttp, Retrofit y la clave de java-jwt. Propia de Kotlin: Ktor
  (`client.get/post/…`, con `io.ktor.client.HttpClient` importado).
- Huellas: `System.getenv("X")`; hosts en `"…"` y `"""…"""`.
- Cadenas: la gramática da `$nombre` como un fragmento `$` suelto seguido del nombre; se lee como
  parte calculada, igual que `${…}`.
- Se ignoran `*Test.kt`, `*Tests.kt`, `*IT.kt`, `androidTest/` y `build/`. Los `.kts` siguen siendo
  scripts de Gradle que lee el detector de manifiestos: la cobertura los llama "Kotlin (Gradle)".
- Modelos de datos y reglas de Android (manifiesto, `Retrofit` con `BuildConfig`) quedan fuera.

### Carga perezosa (en el PR de PHP)

Las lentes compilaban al empezar las consultas de todos los lenguajes, y con ello cargaban todas
las gramáticas aunque el repo no tuviera ese lenguaje. Con PHP, el test de determinismo pasó de su
plazo en CI. `scanCode` llama ahora a `prepare(language)` una vez por lenguaje, antes de parsear
su primer archivo: solo se cargan las gramáticas que el repo usa.

## Consecuencias

- Añadir un lenguaje es, sobre todo, datos: su entrada en el registro, sus consultas por lente y
  sus reglas. TypeScript señala cada sitio pendiente.
- Las reglas de "método sobre un valor" siguen siendo heurísticas: cuentan si el archivo importa
  la clase, sin saber el tipo del receptor.
- Arreglo de paso: el generador de fixtures de repos reales no copiaba los manifiestos del
  detector genérico (`.csproj`, `pom.xml`…). `example-voting-app` gana en su instantánea el stack
  de su worker .NET (sale de la 6A.3c, no de esta tarea).

> **Nota (2026-12-24):** `@tree-sitter-grammars/tree-sitter-kotlin` 1.1.0 declara
> `npm-check-updates` ^17 como dependencia de ejecución, aunque es una herramienta de línea de
> comandos y aquí solo se lee el `.wasm`. Tiene un aviso moderado (GHSA-xm8c-hvjf-c5q9, corregido
> en 23.1.0) que Dependabot no puede resolver, porque el rango ^17 no lo permite y no hay una
> versión más nueva de la gramática. Un override la quita del árbol; se revisa al actualizar la
> gramática.
