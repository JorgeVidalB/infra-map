# ADR-040: Catálogo de huellas y nodos de servicio

- **Estado:** Aceptada
- **Fecha:** 2026-12-17

## Contexto

Tarea 6A.3 del [ADR-036](036-cobertura-multilenguaje.md) (M3). En la prueba con un repo privado
real, AWS, el servicio de mensajería y el Postgres administrado no aparecían como nodos: el
analizador solo reconocía tecnologías por los manifiestos de JS, Python y Go, y sus servicios se
quedaban como texto dentro del contenedor. `stack-analyser` ya trae unos 160 prefijos de
variables de entorno (`STRIPE_`, `WHATSAPP_`…) y 166 reglas de Terraform, pero no se usaban. No
trae los prefijos de las nubes grandes (`AWS_`), Neon solo por sus paquetes, ni Java ni C#.

## Opciones consideradas

| Tema                  | Opción                                                                                          | A favor                                                            | En contra                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------- |
| H1 alcance            | **Variables, Terraform, hosts y nodos de servicio ahora; manifiestos de otros lenguajes luego** | Arregla los fallos del repo de prueba; PRs pequeños                | Tres PRs (6A.3, 6A.3b, 6A.3c)                                  |
| H1 alcance            | Todo junto                                                                                      | Una entrega                                                        | Java y C# piden leer XML (decisión aparte)                     |
| H4 host del proveedor | **Sufijos de una lista cerrada en plantillas, YAML y literales; solo sale la clave**            | Detecta Neon por `DATABASE_URL`                                    | Lee el valor de una plantilla (nunca lo guarda)                |
| H4 host del proveedor | Solo nombres de variables y el proveedor de Terraform                                           | Nunca toca un valor                                                | Pierde el Postgres administrado si solo está en `DATABASE_URL` |
| H6 forma en el mapa   | **Un nodo del nivel 1 por servicio remoto, con una arista `depends`**                           | Es el nivel 1 del C4; el contrato no cambia                        | Cambian las instantáneas; hace falta un tope                   |
| H6 forma en el mapa   | Solo en la lista `tech` del contenedor                                                          | Cambio mínimo                                                      | No se ve en el mapa, que era el fallo                          |
| H10 dónde             | **Lente nueva `footprints`**                                                                    | Ve los contenedores ya ensamblados y sabe de quién es cada archivo | Otra pasada de lectura por el código                           |

## Decisión

Se eligen las opciones en negrita.

- **H2 — Nombres de variables** (solo el nombre, `^[A-Z][A-Z0-9_]{1,63}$`): de plantillas
  (`.env.example`, `.env.sample`, `.env.template`, `.env.dist`, `.env.defaults`, `example.env`), de
  las claves de `environment:` en docker-compose y del código (`process.env.X`,
  `import.meta.env.X`, `os.getenv("X")`, `os.environ["X"]`, `os.Getenv("X")`), con el AST. Un
  `.env` con valores reales nunca se abre. Se saltan las carpetas ocultas, de tests y de ejemplos.
- **H3 — Nombre → tecnología:** prefijos de `stack-analyser` más `footprints-extra.ts` (`AWS_`,
  `AZURE_`, `GCP_`, `NEON_`, `VERCEL_`…). Un prefijo necesita al menos 4 caracteres; uno sin `_`
  final (`MISTRAL`) solo cuenta si el nombre sigue con `_`. Antes se quita el prefijo del framework
  (`VITE_`, `NEXT_PUBLIC_`, `REACT_APP_`…). `DATABASE_URL` sola no decide nada.
- **H4 — Hosts:** sufijos de `HOST_SUFFIXES` (`.neon.tech`, `.supabase.co`, `.mongodb.net`,
  `.rds.amazonaws.com`…), con una etiqueta delante y nada que siga el host detrás. En plantillas y
  YAML se mira el texto; en el código, solo los literales de cadena (un comentario no cuenta). Solo
  sale la clave del proveedor: ni el host ni el resto del valor llegan al grafo ni a los avisos.
- **H5 — Terraform:** `resource "<tipo>"` y los proveedores (`source = "…"`, también dentro de
  `aws = { … }`, y `provider "<nombre>"`, que Terraform busca en `hashicorp/`). Ecosistemas
  `terraform` y `terraform.resource` en `TechCatalog`, con tablas propias para Neon, Cognito y
  Rekognition. La cobertura de Terraform sigue en `manifest-only`.
- **H6 — Nodos de servicio:** cada servicio remoto detectado (por cualquier fuente, también por
  las dependencias de npm, PyPI y Go) es un nodo del nivel 1: `cloud:<slug>` para nubes, con el
  mismo id que los destinos de despliegue ([ADR-031](031-lentes-datos-despliegue.md), E4), y
  `external:<clave>` para el resto. Cada contenedor que lo usa tiene una arista `depends` "Usa".
  Tope de 30 nodos; al pasarlo, aviso y grafo parcial. El contrato no cambia (0.5.0).
- **H7 — Qué es un servicio:** las categorías `ai`, `auth`, `cloud`, `communication`, `db`,
  `hosting`, `monitoring`, `notification`, `payment`, `queue`, `saas` y `storage`, salvo los
  motores que se instalan en casa (`LOCAL_ENGINES`: Postgres, Redis, MongoDB, Kafka,
  OpenTelemetry…), que siguen como tecnología del contenedor. Un subservicio (`aws.s3`,
  `gcp.vertex`) cuelga de su nube como tecnología, sin nodo propio.
- **H8 — Por qué:** un hallazgo `ok` en el contenedor por cada tecnología, con la primera huella,
  su archivo y su línea ("AWS: variable de entorno `AWS_REGION`", "AWS S3: recurso de Terraform
  `aws_s3_bucket`"). Va en la lente de despliegue si es una nube y en la de comunicación si no. El
  mensaje solo lleva nombres del catálogo y nombres con formato estricto.
- **H9 — Seguridad:** todo se lee por `RepoReader` con los límites de código; como mucho 500
  nombres por archivo; el código solo se parsea si nombra `env` o un host conocido.
  `stack-analyser.ts` sigue siendo el único archivo que importa el paquete.
- **H10 — Lente `footprints`** en `DEFAULT_LENSES`, con prioridad 1: no crea contenedores. Los
  manifiestos de otros lenguajes (6A.3b y 6A.3c) serán detectores, porque sí los crean.
- **H11 — Pruebas:** fixtures sintéticos (WhatsApp por `os.Getenv`, Neon por el host de una
  plantilla, AWS por variables, dependencias y Terraform, `.env` real sin leer, tope de nodos).

## Consecuencias

- **Repos reales:** salen Sentry, SendGrid, Vercel Postgres, Cloud Storage, AWS y Azure, todos
  servicios que esos repos usan. Este repo no gana nodos (no usa servicios por variables).
- **Duplicados posibles:** un servicio por su huella (`external:stripe`) y por su URL en el código
  (`external:api.stripe.com`) son dos nodos. Unirlos queda para más adelante.
- **Lectura:** es otra pasada por el código. Comparte el presupuesto global de bytes del lector;
  en un repo enorme, las lentes que corren después pueden quedarse sin presupuesto (se avisa).
- **Siguiente:** 6A.3b (PHP, Ruby y Rust con el catálogo actual) y 6A.3c (Java y C#, con tablas
  propias y una decisión sobre cómo leer XML).

## Nota (2026-12-17): correcciones del catálogo (6A.3a)

La prueba con un repo privado mostró que `stack-analyser` toma cualquier paquete npm de Amplify
(`aws-amplify`, `@aws-amplify/*`) por **Amplify Hosting**. Se añade `CATALOG_CORRECTIONS` en
`footprints-extra.ts`: en un ecosistema y con una dependencia dada, una clave del catálogo se
cambia por otra. Esos paquetes pasan a `aws.amplify` ("AWS Amplify (librería)", subservicio de
AWS); el hosting solo sale por Terraform (`aws_amplify_*`). Un test comprueba que las claves
propias no existen en el catálogo y que cada corrección parte de una clave real.
