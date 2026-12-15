# ADR-003: Analizador

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

El analizador lee un repo y produce `graph.json`. Primero corre como CLI local (fase 3) y después dentro de un worker en el servidor (fase 7). Debe ser determinista (mismo commit → mismo grafo) y fácil de extender con detectores nuevos.

## Opciones consideradas

| Opción                               | A favor                                                          | En contra                                                               |
| ------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Node + TS**                        | Mismo lenguaje que API, web y contrato; `stack-analyser` es Node | Análisis de código Python/Go necesitará parsers externos (tree-sitter)  |
| Python                               | Buen ecosistema de parsing                                       | Rompe el monorepo de un solo lenguaje; no reutiliza `stack-analyser`    |
| Base: `@specfy/stack-analyser` (MIT) | Reglas de detección de ~700 tecnologías ya hechas                | Último publish en npm: nov-2023 (el repo tuvo actividad hasta ene-2026) |

## Decisión

Node + TypeScript, separado en dos capas:

- `apps/analyzer/src/core`: librería pura `analyze(ruta) → Graph`, sin I/O de consola.
- `apps/analyzer/src/cli.ts`: CLI con `commander` que llama al core.

Detección de tecnologías con `stack-analyser` **detrás de un adaptador propio**; detectores de relaciones y lentes escritos a mano con la interfaz `detect(repo) → { nodes, edges, findings }`.

## Consecuencias

- **Escalabilidad:** el worker de la fase 7 importa el mismo core; se escala lanzando más workers, cada análisis es independiente.
- Si `stack-analyser` se queda sin mantenimiento, se cambia el adaptador o se hace fork (licencia MIT) sin tocar los detectores.
- El análisis de código (AST vs heurísticas + LLM) sigue diferido a la fase 5.

> **Nota (2026-12-15, tarea 5.1):** el análisis de código se hace con AST (tree-sitter en WASM), sin LLM. Detalle en [ADR-027](027-analisis-de-codigo.md).
