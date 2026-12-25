# ADR-056: Análisis automático y borrar proyectos

- **Estado:** Aceptada; hechos el borrado y el análisis en la API, faltan la web y la nube
- **Fecha:** 2026-12-25
- **Concreta:** el [ADR-050](050-cola-worker.md) y G3 del [ADR-051](051-github-app.md)

## Contexto

Al conectar un repositorio, su mapa debe aparecer solo, sin terminal. Además, un proyecto creado por
error no se podía quitar desde la web.

## Opciones consideradas

| Tema                | Opción                                                    | A favor                                  | En contra                                          |
| ------------------- | --------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------- |
| Borrar              | **Definitivo, escribiendo el nombre** (elegida)           | Simple; no guarda lo que se quiso borrar | Se pierde el historial de mapas                    |
| Borrar              | Papelera de 30 días                                       | Se puede recuperar                       | Conserva 30 días datos que el cliente quiso borrar |
| Bajar el código     | **`tar.gz` de la API de GitHub, lector propio** (elegida) | Sin `git`, sin hooks y sin dependencias  | Un lector que mantener                             |
| Bajar el código     | `git clone`                                               | Conocido                                 | Ejecuta `git` sobre datos no confiables            |
| Bajar el código     | `tar.gz` con una librería                                 | Menos código nuestro                     | Una dependencia más con acceso al código           |
| Lanzador de la nube | **Al activar Google Cloud** (elegida)                     | Solo se escribe lo que se puede probar   | Publicar la 7.4 necesita ese paso                  |
| Lanzador de la nube | Ahora                                                     | Queda escrito                            | Hoy no se podría probar                            |

## Decisión

Diseño J1–J9 aprobado por Jorge el 2026-12-25.

- **J1 Borrar** es definitivo: se lleva los análisis y la conexión con GitHub. La web pide escribir el
  nombre. En GitHub no se toca nada, y el repositorio queda libre para conectarlo otra vez.
- **J2 Quién borra:** solo un dueño, con su sesión.
- **J3 Quién pide un análisis:** dueños y editores.
- **J4 Nube:** el lanzador de Cloud Run se escribe al activar Google Cloud.
- **J5 Proceso aparte** por análisis, sin acceso a la base ni a la clave de la app. El permiso de
  GitHub es de lectura y para un repositorio, y se anula al terminar la descarga. El código va a una
  carpeta temporal que se borra.
- **J6 Límites iniciales:** uno a la vez por proyecto, 2 por workspace y 4 en total; 10 minutos;
  descarga de 200 MB comprimidos; 3 intentos. Si el commit no ha cambiado, no se repite.
- **J7 Cola:** tabla `analysis_job` con RLS. El motivo de un fallo es un código fijo, nunca texto
  libre.
- **J8 Descarga:** solo se extraen archivos normales; los enlaces se ignoran y las rutas que salen de
  la carpeta se rechazan, con límite de tamaño y de cantidad.
- **J9 Identidad:** el proceso recibe el id del trabajo y una clave de un solo uso, por un canal que
  no sale en la lista de procesos. En la nube la sustituye la identidad de Google (ADR-050, Q4).

### Detalles

- **Reparto:** la API mira la cola al pedir un análisis, al terminar uno y cada 10 segundos mientras
  quede alguno. Sin trabajos no consulta la base, para que Neon pueda dormir.
- **Una fila por proyecto:** la cola es también el estado que ve la web. Cuelga del repositorio
  conectado: desconectar o borrar el proyecto cancela el trabajo, y su mapa se rechaza.
- **Reintentos:** solo si falla GitHub o el proceso se cae o se pierde. Un repositorio sin acceso,
  vacío, demasiado grande o que agota el tiempo es definitivo hasta que alguien lo pida otra vez.
- **Proceso local:** sin variables de entorno y con el modelo de permisos de Node, que solo le deja
  leer su programa y su carpeta. Ese modelo no limita la red: en la nube lo hará el contenedor.
- **"No ha cambiado"** es el mismo commit y la misma versión del contrato que el último mapa.
- La clave privada se lee de un archivo (`GITHUB_APP_PRIVATE_KEY_FILE`); en la nube lo montará Secret
  Manager.
- El programa vive en `apps/analyzer/src/worker`. `infra-map analyze` sigue sin usar la red.

## Consecuencias

- Un proyecto borrado solo se recupera volviendo a analizar el repositorio, sin su historial.
- Los límites de J6 se ajustan al medir análisis reales.
