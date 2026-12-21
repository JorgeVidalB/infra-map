# ADR-043: Rama `develop` con entorno de pruebas

- **Estado:** Aceptada
- **Fecha:** 2026-12-18

## Contexto

Hasta ahora cada tarea se fusionaba en `main` y `main` se desplegaba en `dev`
([ADR-020](020-entornos-despliegue.md)). Jorge quiere que `main` refleje solo fases o subfases
cerradas, y probar el trabajo en curso en un entorno aparte de producción.

## Opciones consideradas

1. **`develop` despliega en el `dev` actual** (✅): Worker `infra-map-dev` y API `dev` (Cloud Run
   y rama `dev` de Neon). Sin coste, sin tokens ni proyectos nuevos.
2. **Entorno `staging` nuevo para `develop`:** otro Environment, token de Cloudflare y proyecto de
   GCP. Más configuración y más superficie sin ganar nada mientras haya una sola persona.

## Decisión

Plan D1–D7, aprobado por Jorge el 2026-12-18:

- **D1.** `develop` → `dev`; los previews de PR siguen igual.
- **D2.** `main` solo recibe el PR `develop → main` al cerrar una fase o subfase (o una urgencia).
  Después, tag `vX.Y.Z` en `main` → producción con aprobación manual, como antes. Urgencias: rama
  `fix/*` desde `main`, PR a `main` y luego PR `main → develop`.
- **D3.** CI: `push` en `main` y `develop` (en `main` solo la CI, sin deploy). La imagen de la API
  se guarda y se despliega solo en `develop` y en tags. CodeQL también en `develop`.
- **D4.** Tareas → `develop` con squash; `develop → main` con merge commit, para que las ramas no
  diverjan y `develop` nunca necesite un push forzado.
- **D5.** Ruleset de `develop` igual que el de `main`; `develop` es la rama por defecto (PRs y
  Dependabot apuntan ahí, `target-branch` en `dependabot.yml`); `main` admite merge commits.
- **D6.** El Environment `dev` acepta `develop` (y la condición OIDC de GCP, si filtra por rama).
  Los ajustes los hace el Claude con navegador.
- **D7.** Documentación: este ADR, `CLAUDE.md`, `CONTRIBUTING.md` y las guías de deploy.

## Consecuencias

- Producción no cambia: sigue saliendo de un tag con aprobación.
- Un merge commit en `main` por cada fase; el historial de `develop` sigue lineal (squash).
- Un PR abierto contra `main` antes del cambio se fusiona antes o se apunta a `develop`.
