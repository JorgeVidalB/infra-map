# ADR-004: Backend / API

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

La API (fases 6–7) guarda proyectos, recibe `graph.json`, sirve grafos, y luego maneja login, GitHub App y webhooks. El análisis pesado lo hace el analizador (Node). El proyecto es un monorepo TS ([ADR-001](001-estructura-repositorios.md)) y debe escalar sin reescrituras.

## Opciones consideradas

| Opción           | A favor                                                                                                                                                                                         | En contra                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Django + DRF     | Conocido; admin, auth y migraciones incluidos                                                                                                                                                   | Segundo lenguaje con su propio tooling y CI; tipos del contrato duplicados; el worker Node no reutiliza código de la API |
| FastAPI          | Ligero; Pydantic desde JSON Schema                                                                                                                                                              | Mismos costos de Python que Django, sin admin ni auth                                                                    |
| **Fastify + TS** | Mismo lenguaje y tooling que el monorepo; importa `graph-schema` directo; valida con JSON Schema nativo (Ajv); de los frameworks Node más rápidos; plugins para auth, rate limit, CORS, OpenAPI | Sin admin; ORM y auth se eligen aparte                                                                                   |
| NestJS           | TS con estructura tipo Django (módulos, DI)                                                                                                                                                     | Mucho boilerplate para una API chica; iteración más lenta                                                                |

## Decisión

Fastify + TypeScript en `apps/api`, con validación por JSON Schema (TypeBox, ver [ADR-007](007-contrato-graph-json.md)) y OpenAPI generado desde las rutas.

## Consecuencias

- **Escalabilidad:** API sin estado (sesión en BD o token), escala horizontalmente detrás de un balanceador. Nada pesado corre dentro de un request: el análisis va a un worker (cola diferida a fase 7).
- La lógica de dominio vive en módulos sin dependencia de Fastify, para poder reutilizarla desde el worker o cambiar de framework.
- Sin admin: se usan las herramientas del ORM (ej. Drizzle Studio) o un panel propio si hace falta.
- Auth se decide en la fase 7 (diferida).
- Se descarta Django pese a conocerlo: el costo de un segundo lenguaje en el monorepo supera lo que aporta el admin.
