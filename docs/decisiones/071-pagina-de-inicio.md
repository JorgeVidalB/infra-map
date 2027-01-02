# ADR-071: Página de inicio

- **Estado:** Aceptada
- **Fecha:** 2027-01-01

## Contexto

Al entrar se veía «Abre un graph.json», que no dice qué es Infra Map ni qué hacer. Jorge pidió una página de inicio fácil de
entender, como excepción a las funciones congeladas, y aprobó la propuesta visual con sus dos pantallas el 2027-01-01.

## Opciones consideradas

| Tema    | Opción                                        | A favor                              | En contra                                          |
| ------- | --------------------------------------------- | ------------------------------------ | -------------------------------------------------- |
| Alcance | **Inicio y bienvenida** (elegida)             | Nadie vuelve a ver la pantalla vieja | Dos pantallas                                      |
| Alcance | Solo Inicio, con sesión                       | Menos trabajo                        | Sin sesión sigue saliendo «Abre un graph.json»     |
| Datos   | **Los que ya da la API** (elegida)            | Sin API ni migración nuevas          | Cinco peticiones por cada cliente con algo urgente |
| Datos   | Una ruta nueva con lo urgente de cada cliente | Una sola petición                    | Otra ruta que mantener                             |

## Decisión

- **Con sesión (I1),** `/` es Inicio: los proyectos urgentes de todos los clientes y por qué, los clientes y «Empezar algo».
  Usa las mismas reglas que la lista de proyectos (`urgency`).
- **Sin sesión (I2),** `/` es una bienvenida: qué hace Infra Map, entrar y un ejemplo. Sin API no ofrece entrar.
- **Abrir un graph.json (I3)** sigue en las dos, en segundo plano, y se lee solo en el navegador.
- **«Clientes» (I4):** en los textos de la web, un workspace es un cliente. En el código, la API y las rutas no cambia.
- **Cabecera (I5):** sin la versión del contrato y con un enlace a Inicio.
- **Solo web (I6):** sin API, migración, contrato ni dependencias nuevas.

## Consecuencias

- Si falla una petición no se dice que no haya nada urgente: se dice cuántos proyectos faltan y se enlaza a su cliente.
- Sin nada urgente, Inicio recuerda que puede faltar algo por revisar ([ADR-067](067-falso-verde.md)).
- **Nota (2027-01-02):** Inicio pasa a ser el dashboard ([ADR-072](072-dashboard-y-formato-comun.md)), y el menú cambia
  de forma ([ADR-074](074-marco-de-las-pantallas.md)).
- Conectar y crear solo salen a un dueño y si la API lo permite; con varios clientes, antes se elige en cuál.
- **Nota (2027-01-01): menú lateral.** A petición de Jorge, las opciones de la cabecera pasan a un menú a la izquierda en todas las
  pantallas con sesión (M1). Dentro de un proyecto añade Entregas y Revisiones; las pestañas siguen arriba (M2). En el mapa sale
  encogido a iconos, porque ya tiene su columna; se puede ampliar o encoger y cada sitio lo recuerda en el navegador (M3). En
  pantallas estrechas se abre con un botón (M4). Sin sesión sigue la cabecera (M5). Se descartó dejarlo siempre completo: quitaba
  unos 150 px al mapa.
