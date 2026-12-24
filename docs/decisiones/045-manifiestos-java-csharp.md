# ADR-045: Manifiestos de Java, Kotlin y C# sobre el detector genérico

- **Estado:** Aceptada
- **Fecha:** 2026-12-21

## Contexto

Tarea 6A.3c del [ADR-036](036-cobertura-multilenguaje.md). Un repo con `pom.xml`, `build.gradle`,
`build.gradle.kts` o `*.csproj` salía sin nodos y la cobertura los marcaba como "manifiesto que no
se lee". El detector genérico del [ADR-044](044-manifiestos-php-ruby-rust.md) ya resuelve nodos,
catálogo y lentes; faltaban los lectores. Dos diferencias con la 6A.3b: `pom.xml` y `.csproj` son
XML (el analizador no tenía lector), y el catálogo de `stack-analyser` casi no tiene reglas de
Java (2) ni de .NET (1).

## Opciones consideradas (lectura de XML)

1. **Lector XML mínimo propio** (✅): sin dependencias; rechaza DTD y entidades, así que no hay
   XXE ni expansión exponencial; topes de tamaño, profundidad y elementos; recorrido lineal.
2. **`fast-xml-parser`:** más completo, pero suma una dependencia y su superficie de ataque, para
   leer unos pocos elementos.
3. **Ejecutar Maven, Gradle o `dotnet`:** daría el modelo efectivo, pero ejecuta código del repo
   (ADR-009); descartado.

## Decisión

Diseño C1–C8, aprobado por Jorge el 2026-12-21:

- **C1 · Ecosistemas por registro:** `maven` (lo comparten Maven y Gradle, en Java y en Kotlin) y
  `nuget`. Nombres validados con `isMavenCoordinate` (`groupId:artifactId`) e `isNugetId`; las
  tablas de NuGet usan el id en minúsculas (`tableKey`), porque NuGet no distingue mayúsculas.
- **C2 · Detector genérico con varios manifiestos:** `ManifestSpec.files` es una lista por
  prioridad de nombres exactos o extensiones (`.csproj`, sin distinguir mayúsculas). En cada
  carpeta se lee solo el primero: `pom.xml` > `build.gradle.kts` > `build.gradle`; entre varios
  `.csproj`, el primero por orden. PHP, Ruby y Rust pasan a la misma forma.
- **C3 · `manifest/xml.ts`:** el lector de la opción 1. Solo decodifica las cinco entidades
  predefinidas y las referencias numéricas; nunca lanza.
- **C4 · `pom.xml`:** `<dependencies>` directos de `<project>` (no `dependencyManagement`, plugins
  ni perfiles), sin `test`, `provided` ni `system`; el `<parent>` cuenta; `packaging` `pom` no es
  una app; versión de Java desde las propiedades habituales; `${…}` no se resuelve.
- **C5 · Gradle:** nunca se ejecuta; recorrido línea a línea (y por `{`, `}` y `;`) de
  `implementation`, `api` y `runtimeOnly` con coordenada o con `group`/`name`, de los plugins de
  Spring Boot, Quarkus, Micronaut y Ktor (cuentan como su dependencia principal) y de la toolchain
  de Java. Las configuraciones de test, `compileOnly` y los procesadores de anotaciones no
  cuentan. Es una app si declara dependencias de ejecución o un plugin de app.
- **C6 · `.csproj`:** `PackageReference` y `FrameworkReference`; el SDK Web equivale a
  `Microsoft.AspNetCore.App`; solo es una app si es ejecutable o usa el SDK Web o Worker, y no es
  de test. `TargetFramework` da la versión, que se muestra en la tecnología **.NET** (no en C#:
  `net8.0` es la versión de la plataforma, no la del lenguaje).
- **C7 · Catálogo y lentes:** `manifest-extra.ts` añade Spring Boot, Quarkus, Micronaut, Ktor,
  Javalin, ASP.NET Core, Hibernate, Entity Framework Core, SQL Server y .NET, y mapea drivers y
  clientes (Postgres, MySQL, Redis, Kafka, RabbitMQ…). Para `maven` y `nuget` solo cuenta esa
  tabla. ORM (Hibernate, JPA, Spring Data JPA, jOOQ, MyBatis, Exposed, EF Core, Dapper,
  NHibernate) y autenticación (Spring Security, jjwt, JwtBearer, ASP.NET Core Identity…).
- **C8 · Cobertura:** esos manifiestos dejan de salir como no leídos y `.java`, `.kt`, `.kts` y
  `.cs` pasan a `manifest-only`.

## Consecuencias

- Un repo Java, Kotlin o .NET muestra sus apps con su stack, ORM y autenticación.
- Lo que no se ve: catálogos de versiones de Gradle (`libs.…`), propiedades y POM padres de Maven,
  `Directory.Packages.props` y condiciones de MSBuild, y `.fsproj`/`.vbproj`.
- Un proyecto Kotlin aparece con la tecnología Java; el lenguaje de su código llega con su
  gramática (6A.6).
