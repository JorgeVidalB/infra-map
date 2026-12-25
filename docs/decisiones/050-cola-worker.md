# ADR-050: Cola en Postgres y un contenedor por análisis

- **Estado:** Aceptada; en local desde la 7.4 ([ADR-056](056-analisis-automatico.md)), sin Cloud Run todavía
- **Fecha:** 2026-12-24

## Contexto

El análisis automático corre en el servidor sobre código privado de varios clientes. El repo
analizado es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)): un fallo del analizador
no debe dar acceso a otro cliente. Sin trabajo, el coste debe ser cero.

## Opciones consideradas

Precios del 2026-12-24.

| Opción                                 | A favor                                                             | En contra                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Tabla en Postgres + Cloud Run Jobs** | Contenedor nuevo por análisis; estado transaccional en nuestra base | Mínimo de 1 minuto facturado; reintentos y límites propios                                          |
| Cloud Tasks + servicio worker          | Reintentos y límites hechos; primer millón de operaciones gratis    | Una misma instancia atiende a varios clientes                                                       |
| pg-boss                                | Madura; mismo Postgres                                              | Su consulta continua deja Neon siempre despierta (unas 180 CU-hora al mes; la capa gratuita da 100) |
| BullMQ + Redis                         | La más conocida                                                     | Otro servicio que proteger, desde 10 USD al mes                                                     |

## Decisión

Aprobada por Jorge el 2026-12-24:

- **Q1 Tabla de trabajos** en Postgres, con `workspace_id` y estado. Es la única fuente de verdad.
- **Q2 Un Cloud Run Job por análisis:** el contenedor hace un solo trabajo y se destruye con el
  código.
- **Q3 Límites:** un análisis a la vez por proyecto y un máximo por workspace y en total. Varios push
  seguidos se reducen al último commit.
- **Q4 Mínimo privilegio:** el worker no tiene acceso a la base ni a la clave de la GitHub App. Se
  identifica ante la API con el token OIDC de su cuenta de servicio, reclama su trabajo una sola vez
  y recibe un token de GitHub de solo lectura para un repositorio.
- **Q5 Datos del lanzamiento:** al job solo se le pasa el id del trabajo, nunca un secreto, porque
  los argumentos quedan visibles en la consola de la nube.
- **Q6 Resultado:** sube solo el `graph.json`, con la misma validación que `infra-map push`.
- **Q7 Fallos:** plazo máximo por análisis y hasta tres intentos. Un repaso programado relanza los
  trabajos perdidos, con un intervalo que deje dormir a Neon.
- **Q8 Adaptador:** el lanzamiento va tras una interfaz, con una versión local para desarrollo y
  tests.

## Consecuencias

- El arranque de cada contenedor añade unos segundos.
- La cola propia es poco código, pero hay que probar la concurrencia contra Postgres real.
- Mudarse de nube cambia el lanzador y la verificación de identidad del worker (Q4 y Q8).
- La duración real del análisis se mide en la 7.4 para ajustar CPU, memoria y plazo.
