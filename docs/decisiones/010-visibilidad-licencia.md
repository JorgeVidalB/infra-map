# ADR-010: Visibilidad del repo y licencia

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

El repo puede ser público o privado en GitHub. Público da gratis CodeQL, secret scanning con push protection, protección de ramas y minutos ilimitados de Actions; privado protege el código de un futuro SaaS. La visibilidad se puede cambiar después, pero **lo ya publicado no se recupera**: clones, forks públicos e índices quedan, y la licencia sigue aplicando a esas versiones.

## Opciones consideradas

| Opción                      | A favor                                                                                                        | En contra                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Privado desde el inicio     | Código del SaaS protegido                                                                                      | Herramientas de seguridad y protección de ramas de pago; 2000 min/mes de Actions |
| Público con MIT             | Máxima adopción                                                                                                | Cualquiera puede montar un SaaS competidor con el código                         |
| Público sin licencia        | Nadie puede reutilizarlo legalmente                                                                            | Transmite poca confianza; ambiguo para quien quiera contribuir                   |
| **Público con FSL-1.1-MIT** | Código visible y usable salvo para competir; cada versión pasa a MIT a los 2 años; usada por SaaS (ej. Sentry) | No es "open source" según OSI; protege solo las versiones bajo esa licencia      |

## Decisión

Repo **público** durante el desarrollo, con licencia **FSL-1.1-MIT** (`LICENSE.md`, texto oficial de fsl.software) desde el primer commit.

## Consecuencias

- Se aprovechan gratis CodeQL, secret scanning con push protection y protección de `main` ([ADR-009](009-linea-base-seguridad.md)).
- **gitleaks es obligatorio** igualmente (hook pre-commit y CI): la protección no depende de la visibilidad, y un secreto subido a un repo público se considera filtrado aunque se borre.
- Si se pasa a privado: se pierden estrellas/watchers y las herramientas gratuitas; se sustituyen con gitleaks + Semgrep CE (ya previsto en ADR-009). Lo publicado hasta entonces sigue bajo FSL.
- Si se quiere abrir solo una parte (ej. la CLI con MIT), se extrae a su propio repo ([ADR-001](001-estructura-repositorios.md)).
- El titular del copyright en `LICENSE.md` es la cuenta de GitHub del autor; puede cambiarse por el nombre legal antes del primer push.
