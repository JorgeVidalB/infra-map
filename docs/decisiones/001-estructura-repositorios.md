# ADR-001: Estructura de repositorios

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

El proyecto tiene tres espacios (analizador, web, API) y un contrato compartido (`graph.json`). Se necesita que cada espacio tenga su propio CI y deploy, pero un solo desarrollador lo mantiene y el contrato va a cambiar seguido en las fases 2–4. La prioridad es la agilidad.

## Opciones consideradas

| Opción                                                | A favor                                                                                                        | En contra                                                                                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Multi-repo (`infra-map`, `-analyzer`, `-web`, `-api`) | Historial y permisos separados; se puede abrir uno sin los demás                                               | Cada cambio de contrato exige publicar versión (tag git, npm o GitHub Packages) y actualizarla en cada repo; config de lint/TS/CI repetida; tokens en CI si son privados |
| **Monorepo pnpm**                                     | El contrato se consume con `workspace:*`; un PR cambia contrato + CLI + web; config y tooling en un solo lugar | No se puede tener una parte pública y otra privada; mezcla lenguajes si la API es Python                                                                                 |

## Decisión

Un solo repo `infra-map` con workspaces de pnpm:

```
infra-map/
  apps/
    analyzer/        # CLI Node + TS
    web/             # React + React Flow
    api/             # se crea en la fase 6
  packages/
    graph-schema/    # contrato: JSON Schema + tipos TS generados
  docs/
  pnpm-workspace.yaml
```

## Consecuencias

- El contrato no se publica como paquete: analyzer y web lo importan vía `workspace:*`. Si la API es Python, valida contra el `graph.schema.json` del mismo repo.
- La separación por espacio se mantiene con CI que solo corre lo afectado (`turbo --affected`) y deploys independientes por app (workflows con filtro `paths:`).
- `apps/api` no se crea hasta la fase 6.
- Si en el futuro una parte debe ser pública por separado (ej. la CLI open source), se extrae con `git filter-repo` conservando su historial.
- Se descarta el multi-repo propuesto el 2026-12-04 (ver [bitácora](../bitacora.md)).
