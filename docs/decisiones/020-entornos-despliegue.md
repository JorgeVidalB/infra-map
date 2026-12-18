# ADR-020: Entornos `dev` y producción

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

Hoy solo existe la rama `main`, protegida: se trabaja en ramas `feat/*`, `fix/*`, `docs/*` o `chore/*`, y se fusiona con PR y squash. Todavía no hay nada desplegado. La web se publicará en la tarea 4.6 (Cloudflare Pages, [ADR-006](006-nube-hosting.md)), y la API y la base de datos en la fase 6.

Se necesita un entorno `dev` estable donde ver lo último que se ha fusionado, separado de producción. Restricciones:

- Seguridad ([ADR-009](009-linea-base-seguridad.md)): permisos mínimos en GitHub Actions, acciones fijadas por SHA y secretos separados por entorno.
- Un solo desarrollador: el flujo no debe duplicar PRs ni ramas que haya que sincronizar.
- Con squash, dos ramas permanentes divergen en cada fusión.

## Opciones consideradas

| Opción                                                                                                                          | A favor                                                                    | En contra                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A) Rama `dev` permanente: `feat/*` → `dev`, y release de `dev` a `main` (producción)                                            | Separación conocida                                                        | Dobla los PRs; con squash, `dev` y `main` divergen (el paso a `main` necesita un merge commit); otra rama que proteger y en CI |
| B) Solo `main` + previews por PR                                                                                                | Cero mantenimiento; Cloudflare Pages lo da gratis                          | No hay un `dev` estable y compartido                                                                                           |
| **C) Solo `main` con entornos de despliegue: `main` → `dev` automático; tag `v*` → producción con aprobación; previews por PR** | `dev` estable y al día, producción controlada; el flujo de ramas no cambia | Hay que hacer releases por tag                                                                                                 |

## Decisión

**Opción C.**

| Entorno    | Se despliega con                    | Para qué                              |
| ---------- | ----------------------------------- | ------------------------------------- |
| Preview    | Cada PR (Cloudflare Pages)          | Revisar un cambio antes de fusionarlo |
| `dev`      | Cada fusión en `main`, automático   | Ver lo último integrado; URL estable  |
| Producción | Un tag `vX.Y.Z` y aprobación manual | Lo que usan los usuarios              |

- **GitHub Environments:** `dev` y `production`. `production` exige aprobación manual y solo acepta tags `v*`. Cada entorno tiene sus propios secretos y variables. Ningún secreto se comparte entre entornos.
- **Workflow:** el deploy va en un workflow propio, separado de `ci.yml`, con `permissions` mínimos y acciones fijadas por SHA. Un deploy solo corre si la CI del mismo commit está en verde.
  - _Nota 2026-12-14:_ el deploy es un job de `ci.yml` con sus propios permisos, porque con un workflow aparte (`workflow_run`) la ref sería `main` y no el tag. Los previews usan un Environment `preview` propio, porque `dev` solo acepta `main` ([ADR-026](026-deploy-visor.md)).
- **Versiones:** los tags siguen semver. El changelog sale de los commits de Conventional Commits.
- **Configuración por entorno:** solo con variables de entorno (12-factor, [ADR-006](006-nube-hosting.md)), nunca con ramas ni con código condicional.
- **Fase 6:** cada entorno tiene su API y su base de datos propias (rama de Neon por entorno). Los previews de PR no tocan datos de `dev` ni de producción.

## Consecuencias

- El flujo de ramas actual no cambia: `main` protegida, ramas cortas y squash.
- La tarea 4.6 crea los entornos, el workflow de deploy y la primera release (`v0.1.0`).
- La URL de `dev` y la de producción se fijan en la 4.6. El dominio propio queda para la fase 7.
- Hacer el workflow de deploy exige subir un archivo en `.github/workflows/`: se sube por SSH, porque el token de `gh` no tiene el scope `workflow`.
- Si algún día hacen falta varias personas o QA manual, se puede añadir un entorno `staging` entre `dev` y producción sin cambiar el flujo de ramas.

> **Nota (2026-12-18):** `dev` ya no despliega `main` sino `develop`; `main` solo recibe fases
> cerradas. Ver [ADR-042](042-rama-develop.md).
