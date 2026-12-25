# ADR-052: Nube definitiva: Cloud Run, Neon y Cloudflare

- **Estado:** Aceptada (la infraestructura sigue en pausa hasta tener clientes)
- **Fecha:** 2026-12-24

## Contexto

El [ADR-006](006-nube-hosting.md) dejó para la fase 7 elegir entre AWS y un PaaS. El
[ADR-035](035-deploy-api.md) ya tiene escritos el código, la imagen y el workflow para Cloud Run y
Neon. No se gasta en nube hasta tener clientes.

## Opciones consideradas

Precios del 2026-12-24.

| Opción                            | Sin clientes                                        | A favor                                          | En contra                                                              |
| --------------------------------- | --------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------- |
| **Cloud Run + Neon + Cloudflare** | 0 USD al mes                                        | Ya programado; escala a cero; datos en Fráncfort | Tres proveedores; exige cuenta de facturación                          |
| AWS (ECS con Fargate)             | Unos 25 USD al mes sin la base (tarifa de Virginia) | Catálogo amplio; lo piden algunas empresas       | Coste fijo; rehacer el deploy; App Runner ya no admite clientes nuevos |
| Todo en Cloudflare (Containers)   | 5 USD al mes                                        | Un proveedor menos                               | Rehacer el deploy; más atado a su plataforma                           |

## Decisión

Aprobada por Jorge el 2026-12-24:

- **N1** Se confirman Cloud Run y Neon en Fráncfort, y Cloudflare para la web.
- **N2 Dominio propio antes de publicar el login.** `workers.dev` y `run.app` están en la Public
  Suffix List: para el navegador son sitios distintos y la cookie de sesión sería de terceros.
- **N3 Mismo origen:** un Worker pequeño sirve la web y reenvía `/api` a Cloud Run. La conexión
  directa de dominios de Cloud Run no existe en `europe-west3` y Google no la recomienda para
  producción. (2026-12-25: hecho, [ADR-058](058-publicar-en-la-nube.md).) La API debe rechazar lo que no llegue por el Worker, salvo el tráfico interno.
- **N4** El login y la cola se programan y prueban en local. Contratar el dominio, la facturación,
  Neon o WorkOS en producción pide permiso, uno por uno.

## Coste estimado

USD al mes, sin impuestos:

| Etapa                                    | Total | Desglose                                |
| ---------------------------------------- | ----- | --------------------------------------- |
| Local                                    | 0     | —                                       |
| Piloto, 500 análisis al mes              | 1     | Dominio                                 |
| Unos 50 clientes, 10.000 análisis al mes | 65    | Análisis 27, API 14, Neon 23, dominio 1 |

Supuestos: 2 minutos por análisis con 1 vCPU y 2 GiB; en la última fila, una instancia de la API
siempre lista y Neon encendida todo el mes con 10 GB.

## Consecuencias

- El Worker de la web deja de ser solo de assets cuando se implemente N3
  ([ADR-026](026-deploy-visor.md)). Con el mismo origen, CORS y `VITE_API_ORIGIN`
  ([ADR-034](034-web-lee-api.md)) dejan de hacer falta para la web.
- `TRUST_PROXY_HOPS` y el límite por IP se revisan: habrá un salto más.
- Se pagan más de 100.000 peticiones al día en Cloudflare (desde 5 USD al mes).
- Mudarse a AWS cambia el deploy y el lanzador de análisis, no el producto.
