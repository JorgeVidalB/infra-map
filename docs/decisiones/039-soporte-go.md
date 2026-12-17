# ADR-039: Soporte de Go

- **Estado:** Aceptada
- **Fecha:** 2026-12-17

## Contexto

Tarea 6A.2 del [ADR-036](036-cobertura-multilenguaje.md) (M2). En la prueba con un repo privado
real, el back en Go (101 archivos) salió vacío. Desde la 6A.1 ([ADR-038](038-cobertura-honesta.md))
el analizador avisa de ello, pero no lo entiende: no hay detector de `go.mod` ni reglas para Go.
`stack-analyser` ya trae unas 170 reglas de módulos de Go (SDKs de AWS y Google Cloud, GORM…),
pero ningún detector se las pasaba, y le faltan los frameworks web y los drivers más comunes.

## Opciones consideradas

| Tema                | Opción                                                          | A favor                                                            | En contra                                           |
| ------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| G1 `go.mod`         | **Parser propio línea a línea**                                 | Sin dependencias; formato simple; todo pasa por formatos estrictos | Hay que mantenerlo                                  |
| G1 `go.mod`         | Ejecutar `go mod` o usar una librería                           | Exacto                                                             | Ejecuta herramientas sobre el repo (ADR-009)        |
| G2 catálogo         | **`stack-analyser` más una tabla propia corta (`go-extra.ts`)** | Mismo patrón que Python; un test evita duplicados                  | Hay que revisarla al actualizar `stack-analyser`    |
| G3 gramática        | **`tree-sitter-go` 0.25.0 (MIT, WASM de 217 KB)**               | Mismo motor (ADR-027); sin compilar nada                           | Una dependencia más; su script `install` se deniega |
| G4 forma de llamada | **Segundo y tercer argumento, y método sobre cualquier valor**  | Cubre `http.NewRequest` y `resty.New().SetBaseURL(…)`              | Tres formas nuevas de regla                         |

## Decisión

Se eligen las opciones en negrita.

- **G1 — Detector `go`:** un contenedor `app:<carpeta>` por cada `go.mod` de una carpeta que
  puede ser una app, con prioridad 8 (se fusiona con el `build` de docker-compose).
  - Lee `module`, `go` y `require` (suelto o en bloque); ignora `replace`, `exclude`, `retract`,
    `tool`, `toolchain` y `godebug`. Las dependencias `// indirect` no cuentan.
  - Rutas de módulo con formato estricto (`isGoModulePath`: sin `..` ni espacios, hasta 300
    caracteres); versiones solo si son semver simples (`v1.10.0` → `1.10.0`).
  - Nombre: el último segmento del módulo sin la versión mayor, si es seguro; si no, la carpeta.
  - `go.work` no se lee: cada módulo es su propia app y la raíz solo lo es con su propio `go.mod`.
- **G2 — Catálogo:** ecosistema `golang` en `TechCatalog`. `go-extra.ts` añade Gin, Echo, Fiber,
  chi y gRPC (que deciden `backend`), pgx y `lib/pq` (Postgres), go-redis (Redis) y el driver de
  MySQL. Las tablas propias buscan por la ruta sin versión mayor (`tableKey`, `goModuleBase`).
  La versión solo se da si el módulo es la propia tecnología (Gin sí; pgx no es Postgres).
- **G3 — Gramática:** `tree-sitter-go` 0.25.0 con su script de instalación denegado en
  `allowBuilds`. `.go` pasa a `analyzed` en la cobertura y `go.mod`/`go.work` salen de los
  manifiestos sin leer.
- **G4 — Comunicación:** imports con alias (`resolveGoImports`); `http.Get`, `Post`, `Head` y
  `PostForm` (primer argumento), `http.NewRequest` (segundo) y `NewRequestWithContext` (tercero),
  y la URL base de resty (`SetBaseURL` en un archivo que importa resty). Las formas se llaman
  `second-arg`, `third-arg` y `method-first-arg` (el diseño hablaba de una forma `nth-arg`).
  Las rutas que expone el servidor (`r.GET` de Gin) quedan para un futuro "endpoints expuestos".
- **G5 — Seguridad:** `InsecureSkipVerify: true` en cualquier literal compuesto (`warn`, como
  `rejectUnauthorized: false` en JS) y librerías de auth de Go (golang-jwt, go-oidc,
  go-jwt-middleware, jwx, `x/crypto` y `x/oauth2`; Cognito sale del catálogo).
- **G6 — Datos:** GORM, ent, sqlx y Bun como ORM por sus dependencias. pgx y `lib/pq` no se
  marcan como ORM (cambio respecto al diseño): son drivers y ya salen como Postgres en el stack.
  Los modelos con AST y las migraciones `.sql` van en la 6A.4.
- **G7 — Qué se salta:** `_test.go`, `testdata/`, `vendor/` (ya ignorada) y los archivos con la
  cabecera `// Code generated … DO NOT EDIT.` en sus primeros 2 KB, sin aviso.

## Consecuencias

- Con un repo sintético con la forma del repo privado (Go + Gin, React, Astro, Terraform), el back
  sale como `backend` con Gin, AWS S3, Rekognition, Cognito y Postgres, la llamada a la API de
  WhatsApp aparece como nodo externo (`graph.facebook.com`) y solo quedan como huecos el SQL y
  Astro.
- Lo que sigue pendiente del repo privado: nombrar los servicios por su huella (WhatsApp, Neon),
  los recursos de Terraform y las migraciones `.sql` (6A.3 y 6A.4).
- El contrato no cambia.
