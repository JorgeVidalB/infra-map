# ADR-065: Entregar proyectos a clientes

- **Estado:** Aceptada
- **Fecha:** 2026-12-27

## Contexto

La fase 13 separa a cada cliente, prepara lo que se le entrega y guía el traspaso del código y de las cuentas. Los
workspaces ya aíslan los datos ([ADR-053](053-login-sesiones-roles.md)), pero solo se crean con un comando y no hay forma
de verlos juntos. Sin contratar servicios: publicar sigue en pausa.

## Opciones consideradas

| Tema                | Opción                                             | A favor                                   | En contra                                 |
| ------------------- | -------------------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| Qué es un cliente   | **Un workspace** (elegida)                         | Ya está aislado; traspasar es ceder dueño | GitHub se conecta en cada uno             |
| Qué es un cliente   | Una etiqueta en los proyectos de un solo workspace | Todo en una lista                         | Un cliente invitado vería a los demás     |
| Informe de entrega  | **Los datos del mapa y textos propios** (elegida)  | No inventa nada y no cuesta               | Lo que el mapa no ve, se escribe          |
| Informe de entrega  | Escrito por una IA                                 | Más a medida                              | Coste y privacidad, sin decidir           |
| PDF                 | **El navegador, al imprimir** (elegida)            | Sin dependencias                          | Un clic más                               |
| PDF                 | El servidor                                        | Siempre igual                             | Dependencia grande y más superficie       |
| Traspaso del código | **La persona en GitHub, con una guía** (elegida)   | Sin permisos nuevos                       | Pasos a mano                              |
| Traspaso del código | Infra Map con la API de GitHub                     | Un clic                                   | Exige administrar los repositorios ajenos |

## Decisión

Diseño C1–C11 aprobado por Jorge el 2026-12-27.

- **C1 Un cliente es un workspace.**
- **C2 Quién los crea:** solo personas con ese permiso. Lo tienen los dueños que ya había; a otras se lo da
  `admin allow-workspaces`. Un cliente que reciba el suyo no puede crear más.
- **C3 Todos los clientes:** la pantalla de inicio resume cada workspace: proyectos, urgentes y tareas abiertas.
- **C4 Proyectos que ya existen:** se conecta su repositorio en el workspace nuevo. No se mueven tareas ni mapas.
- **C5 Informe:** lo que sabe el mapa y unos pocos textos propios.
- **C6 Formato:** una página que el navegador guarda como PDF.
- **C7 Versiones:** cada entrega queda congelada, con su fecha y su commit.
- **C8 Problemas sin resolver:** se puede entregar y salen en el informe; con alguno urgente hay que escribir el motivo.
- **C9 Código:** lo transfiere la persona en GitHub, con una guía.
- **C10 Cuentas:** una lista creada con los servicios del mapa, que se puede completar. Nunca se guardan claves.
- **C11 Después:** el cliente queda como dueño y el equipo como editor, o sale. Necesita publicar (13.4).

### Detalles

- **Crear (13.1):** `POST /v1/me/workspaces`, fuera de `/v1/workspaces/:id` porque aún no hay workspace. Hasta 50 por
  dueño; ser miembro de otros no cuenta. El nombre se puede repetir y cambiar.
- **Permiso (13.1):** `app_user.can_create_workspaces`. La API lo lee, y ninguna ruta lo cambia.
- **Resumen (13.1):** `GET /v1/me/workspaces/summary` lee cada workspace desde su propio ámbito, sin una excepción en
  RLS. Un proyecto es urgente por lo mismo que lo pone arriba en su lista.

- **Qué se congela (13.2):** tabla `delivery`, con el resumen del mapa, los textos y el título de las tareas elegidas.
  Nunca su texto, que puede llevar notas del equipo, ni rutas del código, ni correos del equipo. De cada problema se
  guarda su regla; la explicación la pone la web, así que una ficha corregida también se corrige en entregas antiguas.
- **Lo revisado es lo que se guarda (13.2):** se manda el id del mapa que se vio, y si hay otro más nuevo se rechaza. Los
  datos los arma la API: el navegador no puede quitar un problema.
- **Borrar (13.2):** un dueño puede borrar una entrega, por si lleva algo que no debía. Su número no se repite, porque
  puede que ya se haya enviado. Hasta 20 por proyecto.
- **Pantalla (13.2):** el informe se ve debajo del formulario mientras se escribe, con el mismo componente que luego se
  imprime. Los textos salen de la última entrega, menos el motivo de lo urgente, que se escribe cada vez.
- **PDF (13.2):** lo hace el navegador, siempre en claro y con el nombre de la entrega. No se guarda ningún archivo.
- **Traspaso (13.3):** seis pasos fijos (antes, código, claves, accesos, protección e Infra Map) y una cuenta por servicio
  del último mapa, más las que se añadan. Tabla `handover_step`: solo tiene fila lo que alguien tocó, así que un servicio
  nuevo en el mapa sale solo en la lista. Hasta 100 cuentas con fila por proyecto.
- **Marcar (13.3):** pendiente, hecho o no aplica, con una nota corta, quién lo cerró y cuándo. Solo un dueño. Una nota o
  un nombre que parezcan una clave se rechazan. La API no comprueba nada en GitHub ni en las cuentas.

### Ajustes tras la prueba (2026-12-27)

- **Nombre:** el del informe lo escribe la persona, porque el del proyecto suele ser el del repositorio.
- **Lo técnico, aparte:** el informe dice para qué sirve cada parte, con la descripción del mapa si la hay. Tecnologías,
  publicación, comprobaciones y commit van a un anexo. Si falla una comprobación, también se dice arriba.
- **Bases de datos:** si el mapa no dibuja ninguna, salen las que usa el código, por una lista cerrada de nombres. También
  están en las cuentas del traspaso, menos SQLite.
- **Tareas:** una que no salió en la última entrega no vuelve marcada, y se dice al lado. Se reconoce por el título, que es lo
  único que guarda una entrega.
- **Papel:** la página se imprime sin margen y lo pone el informe, para que el navegador no escriba la fecha ni la dirección.

### Qué cambió desde otra entrega (2026-12-29)

Diseño E1–E8 aprobado por Jorge el 2026-12-29.

| Tema           | Opción                                      | A favor                                                  | En contra                                  |
| -------------- | ------------------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| Qué se compara | **Lo que dicen los informes** (elegida)     | Sirve con entregas ya guardadas, aunque se borre el mapa | No dice qué tablas o conexiones cambiaron  |
| Qué se compara | Los dos mapas ([ADR-066](066-historial.md)) | Más detalle                                              | Técnico, y el mapa anterior puede no estar |
| Contra cuál    | **La última, u otra, o ninguna** (elegida)  | Una versión de prueba no cuenta                          | Un campo más                               |
| Contra cuál    | Siempre la última                           | Más simple                                               | El cliente puede no haberla visto          |

- Dice las tareas terminadas; las partes, servicios y bases de datos que aparecen, se van o cambian de nombre; y los
  problemas nuevos, los que ya no aparecen y los que siguen en más o menos lugares. Nunca dice «arreglado».
- Lo calcula la API y se guarda con la entrega: no cambia aunque se borre la otra. No comparar no esconde los problemas,
  que siguen en su apartado.
- Una parte con el mismo nombre y tipo en otra carpeta no es nueva. Una lista recortada no se compara, y se avisa.
- Cada entrega guarda la versión del analizador. Si no es la misma, o no se sabe, el informe avisa.

## Consecuencias

- Una persona con muchos workspaces hace varias consultas por cada uno al abrir la pantalla de inicio. Con 50 basta.
- Volver a conectar un repositorio ya transferido no se puede probar en local: la app de desarrollo es privada y solo se
  instala en la cuenta de su dueño.
- Fuera de esta fase: límites de coste por proyecto (no hay nada de pago que limitar) y más plantillas.
