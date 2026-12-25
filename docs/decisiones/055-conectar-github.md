# ADR-055: Conectar repositorios de GitHub

- **Estado:** Aceptada e implementada; probada con GitHub real el 2026-12-24
- **Fecha:** 2026-12-24
- **Concreta:** G1, G2 y G7 del [ADR-051](051-github-app.md)

## Contexto

Un cliente debe poder conectar sus repositorios sin usar la terminal. Falta concretar cómo se sabe
qué puede conectar cada persona, qué se guarda y cuándo entran los avisos de GitHub.

## Opciones consideradas

| Tema                      | Opción                                              | A favor                                      | En contra                                      |
| ------------------------- | --------------------------------------------------- | -------------------------------------------- | ---------------------------------------------- |
| Qué puede conectar        | **Consultar una vez y anular el permiso** (elegida) | No custodiamos claves de clientes            | Para añadir otro repositorio se repite el paso |
| Qué puede conectar        | Guardar su permiso cifrado                          | Lista siempre al día                         | Una filtración daría acceso a sus repositorios |
| Avisos de GitHub          | **Todos en la 7.5** (elegida)                       | Sin entrada pública que hoy nadie usa        | Una desinstalación se detecta al analizar      |
| Avisos de GitHub          | Los de instalación, ahora                           | La baja se ve al momento                     | En local GitHub no llega sin un túnel          |
| Repositorios por proyecto | **Uno** (elegida)                                   | Encaja con "el último análisis del proyecto" | Un sistema repartido son varios proyectos      |
| Repositorios por proyecto | Varios                                              | Un solo mapa del sistema                     | Antes hay que saber unir grafos                |

## Decisión

Diseño H1–H9 aprobado por Jorge el 2026-12-24.

- **H1 Consulta única:** la persona confirma en GitHub quién es, la API pide los repositorios que ve
  y anula el permiso. Se guarda una hora la lista (ids, nombres y si es privado), nunca una clave.
- **H2 Avisos:** instalación y `push`, los dos en la 7.5. Mientras, si alguien quita el acceso,
  GitHub deja de darlo y se detecta al analizar (7.4).
- **H3 Un repositorio por proyecto,** y una vez por workspace. Se crea un proyecto con su nombre o se
  elige uno sin repositorio.
- **H4 Quién:** solo un dueño, con su sesión. Todos los miembros ven lo conectado.
- **H5 Vuelta de GitHub:** el `installation_id` de la URL se puede falsificar y no se lee. `state` y
  el verificador de PKCE van en una cookie `HttpOnly` de una hora. Al volver se comprueba otra vez
  que la persona sea dueña del workspace.
- **H6 Claves:** solo el secreto de cliente. La clave privada, que permite leer código, entra en la
  7.4. Sin `GITHUB_APP_*`, la API funciona igual y la web no ofrece conectar.
- **H7 Datos:** `github_repository` y `github_offer`, con RLS. Se guarda el id de GitHub, que no
  cambia al renombrar.
- **H8 Desconectar** conserva el proyecto y sus análisis. El permiso en GitHub se retira allí.
- **H9 Sin dependencias nuevas:** `src/github/client.ts` es el único sitio que habla con GitHub.

### Detalles

- La lista es de una persona en un workspace: otro dueño no puede conectar con ella. Se borra al
  salir del workspace. Una lista caducada ya no sirve, y su fila se borra la próxima vez que alguien
  se conecte con GitHub.
- Como mucho 1000 repositorios y 100 instalaciones por persona; las suspendidas no cuentan.
- Si la persona no ve ninguna instalación, la primera vez se la lleva a instalar la app. En una
  organización puede quedar pendiente de que la apruebe su dueño.
- Las vueltas (`/v1/github/callback` y `/setup`) responden siempre con una redirección a una
  dirección fija de la web. El registro no guarda la query, que lleva el código.
- El formato de los tokens no se comprueba: GitHub lo cambió en 2026 y pide tratarlos como texto
  opaco.

## Ajustes de la app en GitHub

Una por entorno; crearla pide permiso. GitHub llama ahora "Redirect URI" a la Callback URL y exige
crear una clave privada antes de instalar la app; hasta la 7.4 no se usa.

| Ajuste                                    | Valor                                                  |
| ----------------------------------------- | ------------------------------------------------------ |
| Callback URL                              | `<web>/api/v1/github/callback`                         |
| Setup URL, con "Redirect on update"       | `<web>/api/v1/github/setup`                            |
| Request user authorization during install | No: con ella no hay Setup URL                          |
| Expire user authorization tokens          | Sí                                                     |
| Webhook                                   | Desactivado hasta la 7.5                               |
| Permisos                                  | `contents: read` y `metadata: read`; ninguno de cuenta |
| Dónde se instala                          | Desarrollo: solo esta cuenta. Producción: cualquiera   |

## Consecuencias

- Quien ya no tenga acceso en GitHub conserva los mapas de lo que conectó: son del workspace.
- La misma persona puede conectar un repositorio en dos workspaces; se analizará en los dos.
- Si GitHub no confirma que anuló el permiso, queda en el registro y caduca solo a las 8 horas.
- **Nota (2026-12-25):** en la prueba, GitHub pidió autorizar dos veces: al empezar y al volver de
  elegir repositorios. Lo más probable es que olvide la autorización al anular su clave; GitHub no lo
  documenta. Por eso el botón principal lleva primero a elegir, y se autoriza una vez, al volver. Quien
  ya eligió usa el otro botón, porque GitHub solo devuelve a la web si se guarda algún cambio.
