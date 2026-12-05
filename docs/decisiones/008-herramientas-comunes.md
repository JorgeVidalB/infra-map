# ADR-008: Herramientas comunes

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

Un monorepo TS ([ADR-001](001-estructura-repositorios.md)) con varias apps. Se necesitan herramientas rápidas, que ya se conozcan y que sigan funcionando cuando el repo crezca.

## Opciones consideradas

| Tema         | Opción             | A favor                                                          | En contra                                         |
| ------------ | ------------------ | ---------------------------------------------------------------- | ------------------------------------------------- |
| Lint/formato | **oxlint + oxfmt** | Muy rápidos; ya se usan                                          | Dos herramientas                                  |
| Lint/formato | Biome              | Una sola herramienta                                             | Cambiar de hábito sin ganancia clara              |
| Orquestación | **Turborepo**      | Caché de tareas y "solo lo afectado" en CI; configuración mínima | Una dependencia más                               |
| Orquestación | Solo `pnpm -r`     | Cero configuración                                               | Reconstruye todo siempre; CI más lento al crecer  |
| E2E          | **Playwright**     | Prueba el lienzo real (clics, zoom, Esc); capturas visuales      | CI más lento (se corre solo si cambia `apps/web`) |

## Decisión

- **pnpm** (workspaces) + **Turborepo**.
- **TypeScript estricto**, `tsconfig` base compartido.
- **oxlint + oxfmt**.
- **Vitest** para unitarias; **Playwright** para E2E y regresión visual de la web.
- **GitHub Actions**: un solo workflow de CI con `turbo run … --affected` en PRs (más simple que un workflow por app y escala igual); filtros `paths:` solo en los workflows de deploy por app.
- **Conventional Commits**, validados con commitlint en un hook de lefthook.
- **Dependabot** para dependencias y alertas de seguridad.

## Consecuencias

- La CI se mantiene rápida aunque crezca el número de apps y paquetes.
- Las pruebas visuales protegen la parte gráfica, que es la más fácil de romper sin notarlo.
