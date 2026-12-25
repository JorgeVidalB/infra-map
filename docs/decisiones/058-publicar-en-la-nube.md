# ADR-058: Código para publicar en la nube

- **Estado:** Aceptada (P1 y P2 implementadas; sin activar la nube)
- **Fecha:** 2026-12-25

## Contexto

El producto funciona en local ([ADR-053](053-login-sesiones-roles.md) a
[ADR-057](057-actualizar-solo.md)). Para publicarlo en la nube elegida ([ADR-052](052-nube-definitiva.md))
faltan la entrada única a la API, el lanzador de análisis, un reloj que no dependa de la API encendida
y poder borrar una cuenta. El nombre elegido es **Mapavivo**, con el dominio `mapavivo.com`.

## Opciones consideradas

| Tema      | Opción                                              | A favor                                 | En contra                                             |
| --------- | --------------------------------------------------- | --------------------------------------- | ----------------------------------------------------- |
| Entrada   | **Worker con una clave secreta** (elegida)          | Sin coste fijo; la clave se puede rotar | La dirección de Cloud Run existe, aunque responda 404 |
| Entrada   | Balanceador de Google                               | Cierra la red                           | Coste fijo mensual                                    |
| Identidad | **Token de Google comprobado con `jose`** (elegida) | Sin secretos en el lanzamiento          | Una dependencia nueva                                 |
| Identidad | Comprobarlo con código propio                       | Sin dependencias                        | Código delicado que mantener                          |
| Esperas   | **Cloud Tasks** (elegida)                           | Despierta a la API justo cuando toca    | Otra pieza de Google                                  |
| Esperas   | API siempre encendida                               | Nada que cambiar                        | Unos 14 USD al mes                                    |
| Repaso    | **Cada 6 horas con Cloud Scheduler** (elegida)      | Deja dormir a Neon                      | Un aviso perdido tarda hasta 6 horas                  |
| Repaso    | Cada 5 minutos, como en local                       | Más rápido                              | Neon siempre despierta: agota la capa gratuita        |
| Nombre    | **Solo lo que ve el cliente** (elegida)             | No rompe configuraciones                | El repositorio y la CLI conservan `infra-map`         |

## Decisión

Diseño P1–P9 aprobado por Jorge el 2026-12-25. Programarlo no activa ni contrata nada.

- **P1 Direcciones:** `app.mapavivo.com` en producción y `dev.mapavivo.com` en `dev`. Las llaves de
  acceso quedan separadas por entorno.
- **P2 Única entrada:** el Worker de la web reenvía `/api` con una clave; la API responde 404 a lo que
  no la lleve.
- **P3 Análisis:** un contenedor por análisis, con su propia imagen y sin acceso a la base ni a claves.
- **P4 Identidad del análisis:** el token OIDC de su cuenta de servicio, comprobado con `jose`.
- **P5 Esperas y reintentos:** Cloud Tasks.
- **P6 Avisos perdidos:** un repaso cada 6 horas con Cloud Scheduler.
- **P7 Borrar cuenta:** cada persona la suya; si es la única dueña de un workspace, antes lo cede o lo
  borra.
- **P8 Borrar workspace:** solo un dueño, escribiendo su nombre y con una sesión de menos de 10
  minutos. Es definitivo.
- **P9 Nombre:** Mapavivo en lo que ve el cliente; el repositorio, la CLI y `.infra-map.yaml` no cambian.

### Detalles de P2

- **Worker** (`apps/edge`): sin dependencias. Solo reenvía `/api/v1/`, menos `/v1/jobs`, y solo en
  `PUBLIC_HOST`: en `workers.dev` y en los previews no hay API. Sin configurar, la web es solo el visor.
- **`API_ORIGIN` y `API_GATEWAY_KEY`** son secretos del Worker: un deploy no los borra.
- **API:** `GATEWAY_KEYS` admite dos claves a la vez, para cambiarlas sin cortes. Con un `WEB_ORIGIN` de
  https es obligatoria: sin ella la API no arranca. `/health` y `/ready` quedan fuera, para la sonda y
  la comprobación del deploy.
- **IP del visitante:** la manda el Worker, a partir de la que pone Cloudflare, y la API solo la usa si
  la clave es válida. El límite de peticiones cuenta por ella.
- El módulo de entrada del Worker solo puede exportar su handler; con otra cosa, Cloudflare no lo
  arranca. Un test lo comprueba.

## Consecuencias

- El Worker deja de ser solo de assets ([ADR-026](026-deploy-visor.md)). El job de deploy lo empaqueta con
  wrangler; sigue sin instalar dependencias del monorepo.
- La subida con `infra-map push` usa `https://app.mapavivo.com/api`.
- Hasta comprar el dominio y activar la nube, lo publicado no cambia.
