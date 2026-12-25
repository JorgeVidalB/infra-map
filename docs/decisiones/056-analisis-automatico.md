# ADR-056: Análisis automático y borrar proyectos

- **Estado:** Aceptada; hecho el borrado (J1 y J2), falta el análisis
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

## Consecuencias

- Un proyecto borrado solo se recupera volviendo a analizar el repositorio, sin su historial.
- Los límites de J6 se ajustan al medir análisis reales.
