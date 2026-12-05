# ADR-005: Base de datos

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

Se guardan workspaces, proyectos, repos y cada análisis (grafo completo, versionado por commit). La lectura principal es "dame el grafo entero de este proyecto"; las secundarias, "hallazgos con severidad error" o "diff entre dos análisis". Multiusuario desde el diseño.

## Opciones consideradas

| Opción                 | A favor                                                    | En contra                                                            |
| ---------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| **PostgreSQL**         | Relacional + JSONB; maduro; administrado en cualquier nube | —                                                                    |
| MongoDB                | Documento natural para el grafo                            | Relaciones (workspace → proyecto → repo) y consultas cruzadas peores |
| Base de grafos (Neo4j) | Consultas de grafo nativas                                 | Costo y operación extra; el grafo se lee entero, no se recorre       |
| ORM: **Drizzle**       | SQL explícito, tipos TS, migraciones en SQL, ligero        | Menos "magia" que Prisma                                             |
| ORM: Prisma            | Muy popular, buen DX                                       | Motor aparte, más pesado; SQL menos controlable                      |

## Decisión

PostgreSQL con **Drizzle ORM** y migraciones versionadas en el repo.

## Consecuencias

- **Modelo híbrido:** cada `analysis_run` guarda el `graph.json` completo e inmutable en JSONB (lectura en una consulta) y, cuando se necesiten consultas cruzadas, se derivan tablas `node`, `edge`, `finding`.
- **Escalabilidad:** `workspace_id` en todas las tablas e índices compuestos que empiezan por él; permite Row Level Security o particionar por tenant más adelante. Grafos muy grandes se pueden mover a almacenamiento de objetos (S3/R2) guardando solo la referencia.
- Hosting de Postgres: ver [ADR-006](006-nube-hosting.md).
