# ADR-042: Migraciones `.sql` en la lente de datos

- **Estado:** Aceptada
- **Fecha:** 2026-12-18

## Contexto

Tarea 6A.4 del [ADR-036](036-cobertura-multilenguaje.md). La lente de datos
([ADR-031](031-lentes-datos-despliegue.md)) solo contaba los `.sql` de Prisma y Drizzle, y la
cobertura ([ADR-038](038-cobertura-honesta.md)) marcaba el resto de SQL como "no entendido". Un
repo privado real con back en Go guarda su esquema en 56 migraciones `NNNN_x.up.sql`/`.down.sql`,
sin ORM: el mapa no mostraba ninguna tabla.

## Opciones consideradas

1. **Lector propio por sentencias, con expresiones acotadas** (✅): sin dependencias; cubre lo que
   cambia el mapa (crear, alterar, renombrar y borrar tablas, `REFERENCES`, RLS).
2. **`tree-sitter-sql`:** más preciso, pero es una gramática de la comunidad y una dependencia WASM
   nueva para pocas sentencias.
3. **Solo contar:** lo mínimo, pero no da tablas.

## Decisión

Diseño S1–S7, aprobado por Jorge el 2026-12-18 (`lens/data/sql.ts`):

- **S1. Detección.** Un `.sql` es migración si una carpeta de su ruta es `migrations*`, `migrate`
  o `schema(s)`, o si su nombre va numerado (`0001_x.sql`) o es de Flyway (`V1__x.sql`,
  `R__x.sql`). Herramienta: Prisma y Drizzle como antes; marca `-- +goose Up` (goose) o
  `-- migrate:up` (dbmate); `.up.sql`/`.down.sql` es "SQL (up/down)" (no se afirma
  golang-migrate: el formato lo comparten varias herramientas y el repo puede tener un runner
  propio); Flyway; si no, "SQL". Fuera, las carpetas ocultas, de pruebas y de ejemplos.
- **S2. Lectura.** Por sentencias (`;`): `CREATE TABLE` (no las temporales), `ALTER TABLE`
  (`REFERENCES`, `RENAME TO`, `ENABLE`/`FORCE ROW LEVEL SECURITY`), `RENAME TABLE`, `DROP TABLE`
  (también en lista) y `CREATE POLICY … ON`.
- **S3. Orden.** Solo la parte de subida (archivos `up` o la sección Up de goose y dbmate), en
  orden natural de ruta (`V2` antes que `V10`). Los pares `up`/`down` cuentan como una migración
  y el hallazgo dice "con reversión".
- **S4. Grafo.** Sin cambiar el contrato: nodo `table` (familia `sql`) y arista `fk`, con los
  topes de siempre. Solo en contenedores; si el contenedor ya tiene tablas de un ORM, el SQL solo
  se cuenta.
- **S5. Seguridad.** Antes de leer se borran comentarios (`--`, `/* */` anidados) y cadenas
  (`'…'` y `$tag$…$tag$`), así que el cuerpo de una función no crea tablas. Expresiones ancladas
  y acotadas; tope de 20 000 sentencias por archivo y 64 KiB por sentencia. Los nombres pierden
  comillas y esquema y pasan por `IDENTIFIER`; sin comillas se guardan en minúsculas (como
  Postgres). No se ejecuta nada.
- **S6. Hallazgos.** "Migraciones de SQL (up/down): N, con reversión"; "RLS: N tablas" en el
  contenedor y "RLS activado" en cada tabla.
- **S7. Cobertura.** Las migraciones son el lenguaje "SQL (migraciones)" con estado
  `manifest-only`; el resto de `.sql` sigue como SQL sin soporte.

## Consecuencias

- El repo real pasa a mostrar sus 21 tablas, 40 relaciones y 17 tablas con RLS, y su cobertura
  queda "todo entendido".
- Límites conocidos: un `DROP CONSTRAINT` no quita la relación (no se sabe a qué tabla apuntaba);
  dos esquemas con la misma tabla se funden; las cadenas con barra invertida de MySQL (`\'`)
  pueden confundir al lector (solo se pierden tablas, nunca sale texto del repo).
