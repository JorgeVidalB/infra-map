# ADR-051: GitHub App de solo lectura

- **Estado:** Aceptada (sin implementar; tarea 7.3)
- **Fecha:** 2026-12-24

## Contexto

Para analizar repos de clientes hace falta leerlos y saber cuándo cambian. Más adelante, la fase 11
abrirá PRs en ellos ([ADR-037](037-generacion-edicion-codigo.md)), lo que exige escribir.

## Opciones consideradas

| Opción                                              | A favor                                    | En contra                                                    |
| --------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| **App de lectura ahora; app de escritura en la 11** | Mínimo permiso; el cliente elige los repos | Dos instalaciones para quien quiera editar                   |
| Una app que luego pide más permisos                 | Una instalación                            | Cada cliente aprueba el cambio; una sola clave lee y escribe |
| Una app con escritura desde el inicio               | Nada que cambiar después                   | Pide a todos un permiso que hoy no se usa                    |
| Tokens personales                                   | Sin app                                    | Permisos amplios y ligados a una persona                     |

## Decisión

Aprobada por Jorge el 2026-12-24:

- **G1 Permisos:** `contents: read` y `metadata: read`. `actions: read` se añade en la 7.6, y cada
  instalación tendrá que aprobarlo.
- **G2 Eventos:** instalación y `push`. Solo se analiza la rama por defecto.
- **G3 Tokens:** uno por análisis, limitado a un repositorio y a lectura. Caduca en 1 hora y nunca se
  guarda ni se registra en los logs.
- **G4 Clave privada** en Secret Manager; solo la lee la API. Una app por entorno.
- **G5 Webhook:** firma HMAC comprobada sobre los bytes recibidos y en tiempo constante, límite de
  tamaño, `X-GitHub-Delivery` para no procesar dos veces el mismo y respuesta en menos de 10
  segundos. El análisis va a la cola ([ADR-050](050-cola-worker.md)).
- **G6 Avisos perdidos:** GitHub no reenvía los fallidos; el repaso programado los recupera.
- **G7 Unir una instalación a un workspace:** el id que llega en la URL no es de fiar. Se comprueba
  con GitHub que la persona tiene acceso a esa instalación.
- **G8 Baja:** al desinstalar la app o quitar un repo, dejan de lanzarse análisis. Los grafos ya
  guardados se conservan hasta que el workspace los borre.

## Consecuencias

- Si se filtrara la clave de esta app, nadie podría modificar código, aunque sí leer los repos
  conectados: hay que poder rotarla sin parar el servicio.
- La fase 11 necesita su propio ADR para la app de escritura.
- Crear la app en GitHub pide permiso y se hace con un prompt para el Claude con navegador.
