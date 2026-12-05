# ADR-007: Formato del contrato `graph.json`

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

`graph.json` lo produce el analizador y lo consumen la web y la API. Debe validarse en los tres, generar tipos TS sin duplicar definiciones y poder evolucionar sin romper análisis viejos guardados en la BD. Todo el monorepo es TS ([ADR-004](004-backend-api.md)) y Fastify valida con JSON Schema.

## Opciones consideradas

| Opción                                       | A favor                                                                                                                           | En contra                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| JSON Schema escrito a mano + tipos generados | Neutral al lenguaje                                                                                                               | Paso de generación; JSON verboso de mantener                                   |
| Zod + exportar a JSON Schema                 | Muy popular, buena DX                                                                                                             | La conversión a JSON Schema puede perder precisión; Fastify necesita adaptador |
| **TypeBox**                                  | Se escribe en TS y el objeto **es** JSON Schema; tipos inferidos sin generar código; nativo en Fastify; validación rápida con Ajv | Menos conocido que Zod                                                         |

## Decisión

`packages/graph-schema` define el contrato con **TypeBox**, exporta los tipos TS, un validador y un archivo `graph.schema.json` generado para consumidores externos.

## Consecuencias

- Una sola definición sirve para analizador, web (validar archivos cargados) y API (validar `infra-map push`).
- Cada `graph.json` lleva `schemaVersion` (semver). Cambios incompatibles suben la versión mayor y se acompañan de una función de migración para leer análisis viejos.
- La estructura concreta se define en la fase 2, partiendo de `N`/`V` del mock.
