# ADR-006: Nube y hosting

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

Mientras se valida la idea (fases 4–6) el costo debe ser cero o casi cero y sin operación. Lo que se elija no debe impedir crecer ni mudarse a AWS en la fase 7.

## Opciones consideradas

| Opción                                            | A favor                                                              | En contra                                                                         |
| ------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Web en Cloudflare Pages**                       | Gratis, CDN global, deploy por push, previews por PR                 | —                                                                                 |
| Web en Vercel / Netlify                           | Mismo modelo                                                         | Límites del plan gratis más estrictos para uso comercial                          |
| **API en contenedor (Fly.io / Railway / Render)** | Docker estándar, barato, portable a AWS (ECS/App Runner) sin cambios | Pocos dólares al mes cuando hay tráfico                                           |
| API serverless (Lambda / Workers)                 | Escala a cero                                                        | Workers no corre todo Node; Lambda complica conexiones a Postgres y tareas largas |
| **Postgres en Neon**                              | Plan gratis, escala a cero, ramas por PR                             | Arranque en frío en el plan gratis                                                |
| Postgres en Supabase                              | Plan gratis, incluye auth                                            | Acopla a su plataforma si se usan sus extras                                      |
| AWS desde el inicio                               | Conocido; destino probable                                           | Costo y configuración antes de validar la idea                                    |

## Decisión

- Fase 4: **Cloudflare Pages** para la web.
  - _Nota 2026-12-14:_ se usa **Cloudflare Workers con assets estáticos**, que Cloudflare recomienda ahora para proyectos nuevos en lugar de Pages. Mismo modelo y mismo coste ([ADR-026](026-deploy-visor.md)).
- Fase 6 (provisional): **API como imagen Docker** en un PaaS de contenedores + **Neon** para Postgres.
- Fase 7: decidir AWS vs PaaS con datos reales de uso.
  - _Nota 2026-12-24:_ decidido en el [ADR-052](052-nube-definitiva.md): se mantienen Cloud Run, Neon y Cloudflare.

## Consecuencias

- Todo se empaqueta en Docker y se configura con variables de entorno (12-factor): mudarse a AWS es cambiar el destino del deploy, no el código.
- El PaaS concreto de la API se elige en la fase 6.
