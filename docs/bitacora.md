# Infra Map — Bitácora

> Registro cronológico de lo que se hizo en cada sesión. La entrada más reciente va arriba.
> Formato: fecha · fase/tarea · qué se hizo · decisiones (enlace al ADR) · pendientes.

---

## 2027-01-02 · Títulos fijos y tablas de cinco filas

- Jorge pidió que el título de cada pantalla no se pierda al bajar y que las tablas enseñen cinco filas como mucho, con scroll dentro
  (notas en [ADR-074](decisiones/074-marco-de-las-pantallas.md)). Solo web; los informes para el cliente no cambian.
- También: al entrar se va al dashboard, no a Clientes, y el menú se encoge con un efecto suave.
- «Clientes» (PR #165) y los proyectos de cada cliente son ahora tablas, con el formato de la del dashboard.
- Jorge vio amontonada la de proyectos (PR #166): ahora es una línea por proyecto, con el detalle y las acciones tras una flecha.
- El marco de las pantallas (PR #163) y los títulos fijos (PR #164) ya están en `develop`.
- **Pendiente:** probarlo en el Mac y rehacer las capturas de la guía de revisión manual.

## 2027-01-02 · Marco de las pantallas

- Jorge pidió ordenar el dashboard: barra arriba con el logo, el tema, la cuenta y salir; el menú en una tarjeta, con los accesos
  rápidos; y el contenido de todas las pantallas en otra ([ADR-074](decisiones/074-marco-de-las-pantallas.md)). Solo web.
- La letra nueva ya está en `develop` (PR #162).
- **Pendiente:** probarlo en el Mac. Después, rehacer las capturas de la guía de revisión manual.

## 2027-01-02 · Letra de la web

- Jorge pidió el tipo y los tamaños de letra de Cloki: Public Sans, alojada en la web ([ADR-073](decisiones/073-letra-de-la-web.md)).
  Los informes para el cliente cambian de letra, no de tamaño. Solo web, sin dependencias.
- El dashboard y el formato común ya están en `develop` (PR #161).
- **Pendiente:** probarlo en el Mac.

## 2027-01-02 · Dashboard y formato común

- Otra excepción de Jorge: Inicio pasa a ser un dashboard, y todas las pantallas llevan el título arriba a la izquierda, los mismos
  márgenes y el mismo ancho ([ADR-072](decisiones/072-dashboard-y-formato-comun.md)). Solo web.
- El botón de modo claro u oscuro y el menú lateral ya los revisó Jorge: se ven bien.
- **Pendiente:** probarlo en el Mac. La guía de revisión manual tiene capturas de las pantallas de antes.

## 2027-01-01 · Menú lateral

- Otra excepción de Jorge: con sesión, las opciones de la cabecera van en un menú a la izquierda, encogido en el mapa y con un botón
  en pantallas estrechas (nota en [ADR-071](decisiones/071-pagina-de-inicio.md)). Solo web.
- El aviso del dibujo de la bienvenida dice «Ejemplo de aviso» (PR #157).
- **Pendiente:** probarlo en el Mac.

## 2027-01-01 · Página de inicio

- Excepción de Jorge a las funciones congeladas: con sesión, lo primero es Inicio, con lo urgente de todos los clientes; sin ella, una
  bienvenida que explica qué es Infra Map ([ADR-071](decisiones/071-pagina-de-inicio.md)). «Mis workspaces» pasa a «Clientes».
- Solo web: sin migración ni cambios en la API. La congelación sigue para lo demás.
- **Pendiente:** probarlo en el Mac.

## 2027-01-01 · Botón de modo claro u oscuro

- Excepción de Jorge a las funciones congeladas: un botón en la cabecera de todas las pantallas cambia entre claro y oscuro
  (nota en [ADR-022](decisiones/022-visor-lienzo-worker.md)). Sin elegir nada, sigue mandando el sistema. En papel, siempre claro.
- La congelación sigue para lo demás.
- **Pendiente:** probarlo en el Mac.

## 2026-12-31 · Prueba superada antes de la demo

- Jorge repitió la prueba en el Mac con todo lo de `develop` hasta el PR #150: superada, sin fallos nuevos.
- **Sin comprobar en pantalla:** el texto de una revisión sin hallazgos y los saltos de página del PDF.
- **Funciones congeladas:** solo se corrigen errores que salgan con proyectos reales.
- **Siguiente:** revisar la plataforma fiscal de Jorge.

## 2026-12-31 · Último ajuste antes de la demo y funciones congeladas

- La entrega tiene una sola lista, con cada problema una vez y totales que coinciden, y no saca los avisos descartados en la última
  revisión ([ADR-070](decisiones/070-reglas-y-revision-en-la-entrega.md)).
- En «Qué cambió», los avisos descartados van aparte, en «Avisos descartados al revisar».
- La lista de proyectos avisa si hay reglas nuevas. La entrega dice «Postgres», no «db». Riesgo alto empieza en «Ahora».
- **Funciones congeladas (Jorge):** desde aquí solo se corrigen errores que salgan con proyectos reales.
- **Pendiente:** repetir la prueba en el Mac. Sin migraciones nuevas.

## 2026-12-31 · Fallos corregidos antes de la demo

- «Analizar de nuevo» repite el análisis si cambió el analizador, y el mapa guarda qué reglas se aplicaron
  ([ADR-070](decisiones/070-reglas-y-revision-en-la-entrega.md)). Contrato 0.7.0 y migración `0021`.
- La entrega cuenta los hallazgos de la última revisión cerrada, y Postgres ya no sale como base nueva si ya estaba.
- El Resumen separa frontend, backend, base de datos y nube. Una revisión sin hallazgos dice qué se revisó, y el mapa no dice
  «Se entendió todo» si hay SQL.
- Los proyectos guardados sin avisos salen en gris hasta que se analicen otra vez.
- **Pendiente:** aplicar la `0021` antes de arrancar la API y repetir la prueba en el Mac con el proyecto «Tienda de prueba».

## 2026-12-31 · Pantalla Resumen

- Cada proyecto se abre en «Resumen»: estado, tres primeros problemas, qué es, tareas, cambios, revisión y entregas, con un
  enlace a cada pantalla ([ADR-069](decisiones/069-pantalla-resumen.md)). Solo web: sin migración ni cambios en la API.
- La dirección del informe de un proyecto es ahora `?pantalla=informe`.
- Con esto están programados los tres puntos previos a la consultoría.
- **Pendiente:** probar en el Mac el resumen y el informe de revisión.

## 2026-12-30 · Falso verde (c): claves de otro archivo y de Spring

- La clave se sigue por los `import` en JavaScript, TypeScript, Python y Go, también dentro de un objeto; y se buscan claves de
  jjwt antiguo y de `application.properties` y `application.yml` ([ADR-067](decisiones/067-falso-verde.md)).
- Ya no sale el aviso falso de bakerydemo. En los seis repositorios de prueba no hay avisos nuevos.
- Lo que no se sigue está en el roadmap (6B.3) y en «Qué no se revisó».
- **Siguiente:** pantalla Resumen, con su diseño.

## 2026-12-30 · Informe de revisión con hallazgos manuales

- Pantalla «Revisiones» en cada proyecto: junta los avisos del mapa con los hallazgos de la persona, cada uno con riesgo,
  evidencia, esfuerzo y prioridad ([ADR-068](decisiones/068-informe-revision.md)). El borrador se guarda solo; cerrado, no cambia.
- En el PDF, «Qué no se revisó» ya no se parte entre páginas, tampoco en el informe de entrega.
- Migración `0020`: hay que aplicarla antes de arrancar la API.
- **Pendiente:** probarlo en el Mac. **Siguiente:** pantalla Resumen, con su diseño.

## 2026-12-30 · Falso verde (b): claves escritas en el código

- El analizador sigue la clave de JWT hasta su constante en el mismo archivo, también en Go, y avisa de claves de reserva y de
  sesión de Django, Flask y Express ([ADR-067](decisiones/067-falso-verde.md)). `golang-gin-realworld-example-app` sale en rojo.
- Dos avisos nuevos en los seis repositorios de prueba: uno real (gin) y uno falso (bakerydemo).
- El título dice «Encontramos N problemas», y las dos listas del informe están al día.
- **Siguiente:** (c) claves importadas de otro archivo y ajustes de Django que otro archivo reemplaza.

## 2026-12-29 · Falso verde (a): qué significa un informe sin avisos

- Jorge congela las funciones nuevas para empezar la consultoría. Orden: falso verde, plantilla de informe de revisión y
  pantalla Resumen. Las dependencias se revisan por ahora con OSV-Scanner.
- Sin avisos, el informe dice «Sin avisos con las reglas actuales», qué busca y qué no. Es gris si falta código de la
  aplicación por analizar ([ADR-067](decisiones/067-falso-verde.md)).
- Una entrega nueva guarda sus textos y ya no cambian.
- **Siguiente:** (b) claves en Go y en constantes, y (c) claves importadas de otro archivo.

## 2026-12-29 · Fase 13 · Qué cambió en el informe de entrega

- El informe dice qué cambió desde la entrega anterior, o desde otra que se elija: tareas terminadas, partes, servicios, bases
  de datos y problemas ([ADR-065](decisiones/065-entregar-a-clientes.md)). Se guarda con la entrega.
- **Pendiente:** probarlo en el Mac.

## 2026-12-29 · Fase 8 · Ajustes tras probarla en el Mac

- Jorge probó la fase con GitHub real: los siete pasos salieron bien. Se cambian textos que confundían: qué piezas solo
  cambiaron de nombre, mapas sin resumen, versiones distintas del analizador y el enlace a GitHub.
- El aviso de un mapa anterior dice su fecha, y una propuesta aceptada ya no promete un mapa que ya está.
- La ficha de una pieza no enseña «Cambios recientes» si el mapa no trae esos datos.
- La lista dice «1 pieza cambió»; que fue solo el nombre se ve al comparar, porque la API guarda cuentas sin ese detalle.

## 2026-12-27 · Fase 8 · Tarea 8.2: comparar dos mapas

- «Ver qué cambió» compara un mapa con el anterior, o dos cualesquiera: piezas, conexiones y avisos, con la luz de antes y de
  después y un enlace al código en GitHub ([ADR-066](decisiones/066-historial.md)). Lo calcula un worker aparte.
- Avisa si alguno de los dos quedó incompleto o si se hicieron con versiones distintas del analizador.
- **Pendiente:** probar la fase 8 en el Mac. Después se decide si el informe de entrega dice qué cambió.

## 2026-12-27 · Fase 8 · Tarea 8.1: historial, la web

- Pestaña «Cambios» en cada proyecto: sus mapas, con su luz y qué cambió en cada uno; los que no cambiaron nada se esconden
  ([ADR-066](decisiones/066-historial.md)). Un mapa anterior se abre solo para mirar, con `?version=` en la URL.
- **Pendiente:** comparar dos mapas (8.2) y probar la fase en el Mac.

## 2026-12-27 · Fase 8 · Tarea 8.1: historial, la API

- Cada mapa guarda qué cambió respecto al anterior y con qué versión del analizador se hizo
  ([ADR-066](decisiones/066-historial.md)). La lista de mapas de un proyecto ya lo dice.
- Con 200 mapas, antes de borrar el más antiguo se borran los que no cambiaron nada.
- **Pendiente:** la pestaña «Cambios» (8.1) y comparar dos mapas (8.2).

## 2026-12-27 · Fase 13 · Ajustes tras probarla en el Mac

- Jorge probó la fase y el PDF. El informe tiene nombre propio, frases para quien no programa y un anexo técnico; una tarea
  quitada no vuelve sola; el PDF sale sin la fecha ni la dirección del navegador
  ([ADR-065](decisiones/065-entregar-a-clientes.md)).
- El aviso de una nota rechazada sale a su lado, las cuentas incluyen la base de datos y la lista de proyectos dice cuáles
  son urgentes.
- **Pendiente:** probar en el Mac una entrega con problemas urgentes. La 13.4 (que entre el cliente) espera a publicar.

## 2026-12-27 · Fase 13 · Tarea 13.3: traspaso guiado, la web

- «Traspaso al cliente», debajo de las entregas: qué hacer en cada paso, con la guía de GitHub, y las cuentas que tienen que
  quedar a nombre del cliente ([ADR-065](decisiones/065-entregar-a-clientes.md)). Un dueño marca; los demás leen.
- Avisa de que un cliente invitado al workspace vería las tareas enteras.
- **Pendiente:** probar la fase 13 en el Mac con GitHub real. Volver a conectar un repositorio transferido solo se puede
  probar al publicar, y la 13.4 (que entre el cliente) espera a eso.

## 2026-12-27 · Fase 13 · Tarea 13.3: traspaso guiado, la API

- `GET …/handover` da los pasos y las cuentas que hay que pasar al cliente, sacadas de los servicios del mapa
  ([ADR-065](decisiones/065-entregar-a-clientes.md)). Un dueño los marca y añade otras cuentas; nunca se guardan claves.
- Migración 0018 (tabla `handover_step`). Ninguna dependencia nueva.
- **Siguiente:** la web de la 13.3.

## 2026-12-27 · Fase 13 · Tarea 13.2: informe de entrega, la web

- «Entregas» en cada proyecto: preparar el informe viendo cómo queda, guardarlo, leerlo e imprimirlo o guardarlo en PDF
  ([ADR-065](decisiones/065-entregar-a-clientes.md)). Solo un dueño prepara y borra.
- El papel sale siempre en claro. Ninguna dependencia nueva.
- **Siguiente:** la 13.3 (traspaso guiado).

## 2026-12-27 · Fase 13 · Tarea 13.2: informe de entrega, la API

- `GET …/deliveries/preview` resume el último mapa y `POST …/deliveries` guarda una entrega, que ya no cambia
  ([ADR-065](decisiones/065-entregar-a-clientes.md)). La prepara un dueño; la leen todos los miembros.
- No se guarda si hay un mapa más nuevo que el revisado, ni con problemas urgentes sin decir el motivo.
- Migración 0017 (tabla `delivery` y una columna en `project`). Ninguna dependencia nueva.
- **Siguiente:** la web de la 13.2.

## 2026-12-27 · Fase 13 · Tarea 13.1: un workspace por cliente, la web

- «Mis workspaces» dice cuántos proyectos, urgentes y tareas abiertas tiene cada cliente, con lo urgente primero
  ([ADR-065](decisiones/065-entregar-a-clientes.md)). Quien tiene permiso crea otro ahí mismo.
- El nombre se cambia en «Equipo», solo un dueño.
- **Siguiente:** la 13.2 (informe de entrega).

## 2026-12-27 · Fase 13 · Tarea 13.1: un workspace por cliente, la API

- Diseño C1–C11 aprobado ([ADR-065](decisiones/065-entregar-a-clientes.md)): un workspace por cliente, informe de entrega
  y traspaso guiado, sin contratar nada.
- `POST /v1/me/workspaces` crea uno, `PATCH /v1/workspaces/:id` le cambia el nombre y `GET /v1/me/workspaces/summary` dice
  cómo va cada uno. Crear exige un permiso que da `admin allow-workspaces`.
- Migración 0016 (una columna en `app_user`): lo activa para quien ya es dueño de alguno. Ninguna dependencia nueva.
- **Siguiente:** la web de la 13.1.

## 2026-12-27 · Fase 12 · Ajustes tras probarla con GitHub real

- Al quitar el cambio de una tarea, la tarea vuelve a pendiente; antes seguía «Por comprobar» sin nada que comprobar.
- El encargo añade la prioridad, el repositorio, la carpeta de cada pieza y el cambio enlazado.
- Los textos distinguen corregir el mapa de cambiar el producto, y dicen qué le pasa a la tarea al enlazar o quitar.
- La lista de proyectos enseña el informe en cuanto termina el análisis, no confunde el recuento de tareas y pone arriba
  los proyectos cuyo mapa no se puede actualizar, por falta de permiso o porque falló el análisis.
- **Pendiente:** probar con GitHub real crear una tarea desde un problema y el orden de la lista.

## 2026-12-26 · Fase 12 · Tarea 12.3: salud de los proyectos, la web

- La lista de proyectos dice, con palabras, qué pasa con el informe de cada uno y cuántas tareas tiene sin cerrar, con
  un enlace a ellas ([ADR-064](decisiones/064-tareas.md)). Las comprobaciones de GitHub ya salían.
- Primero va lo urgente: un problema urgente, una comprobación que falla o una tarea de prioridad alta. Sin una nota.
- **Siguiente:** probar la fase 12 en local con GitHub real. La 12.4 (que escriba el cliente) espera a publicar.

## 2026-12-26 · Fase 12 · Tarea 12.3: salud de los proyectos, la API

- `GET …/health`: la luz del informe del último mapa de cada proyecto y sus tareas sin cerrar, urgentes y por comprobar
  ([ADR-064](decisiones/064-tareas.md)). Las comprobaciones de GitHub ya las da `…/checks`.
- Qué es un problema, su nivel y el semáforo pasan de la web a `graph-schema/src/problems.ts`, que comparten las dos.
- Migración 0015 (tres columnas en `analysis_run`). Los mapas de antes no tienen luz hasta el siguiente análisis.
- **Siguiente:** la web de la 12.3.

## 2026-12-26 · Fase 12 · Tarea 12.2: de la tarea al cambio, la web

- «Cómo resolverla» en cada tarea sin cerrar ([ADR-064](decisiones/064-tareas.md)): hacer el cambio en el mapa, ver su
  problema en el informe, enlazar un PR por su número o copiar el encargo para quien programa.
- Mientras se prepara el cambio, un aviso dice para qué tarea es. Al proponerlo queda enlazado y la tarea enseña cómo va.
- El encargo cita aparte lo que escribió el cliente y añade las piezas y, si lo hay, el problema del informe.
- **Siguiente:** la 12.3 (salud en la lista de proyectos) y probar la fase en local con GitHub real.

## 2026-12-26 · Fase 12 · Tarea 12.2: de la tarea al cambio, la API

- Cada tarea puede tener el PR que la resuelve ([ADR-064](decisiones/064-tareas.md)): al proponer un cambio del mapa o
  una pieza se manda `taskId`; el arreglo de un aviso se enlaza solo, y uno ajeno, con `PUT …/tasks/:taskId/pull`.
- `POST …/tasks/refresh` mira los cambios abiertos en GitHub; al aceptarse uno, su tarea pasa a «por comprobar».
- Migración 0014 (cuatro columnas en `project_task`). Ni permisos ni dependencias nuevas.
- **Siguiente:** la web de la 12.2.

## 2026-12-26 · Fase 12 · Tarea 12.1: tareas, la web

- Pestaña «Tareas» en cada proyecto: apuntar un pedido con sus piezas, cambiar su estado, editarlo y borrarlo
  ([ADR-064](decisiones/064-tareas.md)). Los lectores solo miran.
- Un problema del informe se convierte en tarea con un clic. Cuando deja de salir, la tarea lo dice y no se cierra sola.
- En el mapa, cada pieza cuenta sus tareas sin cerrar, también las de dentro, y su ficha las enseña.
- Lo que se está escribiendo no se pierde al ir al mapa a elegir una pieza.
- **Siguiente:** probarla en local y la 12.2 (de la tarea al cambio).

## 2026-12-26 · Fase 12 · Tarea 12.1: tareas, la API

- Diseño T1–T10 aprobado ([ADR-064](decisiones/064-tareas.md)): pedidos del cliente y problemas del informe pasan a
  tareas ligadas al mapa, sin IA ni Issues de GitHub. La fase 12 cubre también la 9.
- `GET` y `POST …/projects/:id/tasks`, `PATCH` y `DELETE …/tasks/:taskId`, solo para personas. Migración 0013
  (`project_task`). Ninguna dependencia nueva.
- **Siguiente:** la web de la 12.1.

## 2026-12-26 · Fase 10 · Tarea 10.1: prueba con GitHub real y ajustes

- Probado con GitHub real, sin errores: una web y una API en Go, 20 archivos en unos 5 segundos y el mapa poco después
  ([ADR-063](decisiones/063-crear-desde-cero.md)). Sin probar: la API en Python y arrancar las piezas.
- Al abrir un proyecto que aún se analiza ya no parpadea un error: antes se pregunta si hay un análisis en marcha.
- Con el repositorio elegido queda un solo botón principal. Si ya tenía archivos, solo se ofrece lo que sirve.
- La tarjeta de una pieza enseña su framework («React») y no el entorno («NodeJS»): `graph/lead-tech.ts`.
- El hallazgo de un Dockerfile dice que una imagen fuera del catálogo no es un problema, y reconoce las `distroless`.
- El README del proyecto nuevo explica dónde se escriben las órdenes.

## 2026-12-26 · Fase 10 · Tarea 10.1: crear desde cero, la web

- «Crear un proyecto desde cero», para dueños: nombre y piezas, los archivos que tendrá y cuatro pasos guiados hasta
  abrir su mapa ([ADR-063](decisiones/063-crear-desde-cero.md)).
- El paso sale de lo que dice la API. Lo elegido se guarda en la pestaña (`sessionStorage`), porque hay que salir a
  GitHub; no lleva ningún secreto y se comprueba al leerlo.
- PR #121 (la API) fusionado en `develop`.
- **Siguiente:** probarlo con GitHub real, con la plantilla de React y la de Go.

## 2026-12-26 · Fase 10 · Tarea 10.1: crear desde cero, la API

- Diseño N1–N9 aprobado ([ADR-063](decisiones/063-crear-desde-cero.md)): la persona crea el repositorio vacío e
  Infra Map lo llena con las plantillas de la 11.3.
- `POST …/projects/:id/start` escribe los primeros archivos y pide el mapa; `POST …/start/preview` los enseña antes.
  Solo un dueño, y solo si el repositorio está vacío.
- Un test del analizador comprueba que el proyecto nace con sus dos piezas y sin problemas en el informe.
- Al final no hace falta migración: que el repositorio está vacío ya lo dice su análisis. Ninguna dependencia nueva.
- **Pendiente:** probar con GitHub real que nuestras apps pueden trabajar en un repositorio vacío.
- **Siguiente:** la web de la 10.1.

## 2026-12-26 · Fase 11 · Tarea 11.3: prueba con GitHub real y ajustes

- Probado con GitHub real, sin errores: una API en Python, 9 archivos nuevos; el mapa la enseñó unos 3 minutos después
  de aceptar el PR ([ADR-062](decisiones/062-anadir-piezas.md)). Las otras dos plantillas solo se probaron en la CI.
- El estado «Operando» de una pieza pasa a «Sin avisos»: sale de leer el código, no de mirar si está en marcha.
- «Añadir pieza» se ve también en el informe, y se explica por qué sale primero la API del lenguaje del proyecto.
- El PR de una pieza cuenta qué añade con la frase de la web; la lista de archivos va plegada.
- Las plantillas pasan a la licencia MIT-0: las piezas son código del cliente. El resto del repo sigue bajo la FSL.

## 2026-12-26 · Fase 11 · Tarea 11.3: añadir piezas desde la web

- Sobre el mapa, «Añadir pieza»: plantilla, nombre y carpeta; después los archivos que se crearán y qué falta, y al
  proponerla se sigue el PR y sus comprobaciones ([ADR-062](decisiones/062-anadir-piezas.md)).
- `graph/new-piece.ts` sugiere, en el worker, la carpeta con más piezas y la API del lenguaje del proyecto.
- Probado con la API simulada en Chromium: temas claro y oscuro, 800 px y la CSP de producción.
- **Pendiente:** probarlo con GitHub real, en el repositorio de prueba.

## 2026-12-26 · Fase 11 · Tarea 11.3: añadir piezas desde la API

- `POST …/pieces/preview` comprueba en GitHub si la pieza cabe y qué archivos tendría; `POST …/pieces` abre el PR con
  un solo commit, y `GET /pieces` cuenta cómo va ([ADR-062](decisiones/062-anadir-piezas.md)).
- Solo crea archivos de `packages/templates`, en una carpeta que no existe ni con otras mayúsculas. La plantilla web se
  rechaza si el proyecto agrupa sus piezas de JavaScript (`pnpm-workspace.yaml` o `workspaces`).
- `commitFiles`, en `github/pulls.ts`, es ahora común con los arreglos de avisos.
- Migración `0012_piezas_nuevas`. Ninguna dependencia nueva.
- **Siguiente:** la web de la 11.3 y, después, probarlo con GitHub real.

## 2026-12-26 · Fase 11 · Tarea 11.3: plantillas de piezas

- Diseño P1–P9 aprobado ([ADR-062](decisiones/062-anadir-piezas.md)): una pieza nueva es una carpeta nueva que
  llega por PR, sin tocar archivos que ya existen.
- `packages/templates`: web (React + Vite), API en Go (Gin) y API en Python (FastAPI). Solo cambia el nombre.
- El workflow `Plantillas` crea una pieza de cada una, pasa sus tests, construye y arranca las imágenes y las
  escanea. Un test del analizador comprueba que salen en el mapa y sin problemas en el informe.
- Dependabot propone versiones nuevas una vez al mes; después hay que ejecutar `generate`.
- **Siguiente:** la API de la 11.3 y, después, la web.

## 2026-12-26 · Fase 11 · Tarea 11.2: arreglar avisos desde la web

- PR #110 fusionado en `develop`, con la CI en verde.
- Los problemas del informe que se pueden arreglar tienen «Proponer arreglo»: enseña los archivos, qué cambia y qué
  probar, y después sigue el PR y sus comprobaciones ([ADR-061](decisiones/061-arreglar-avisos.md)).
- Todos tienen «Copiar para quien programa», también sin GitHub y en los archivos abiertos a mano.
- Probado con la API simulada en Chromium: temas claro y oscuro, 800 px y la CSP de producción.
- Probado con GitHub real en un repositorio privado: el aviso salió a los 5 minutos y el PR se abrió en 6 segundos,
  con un archivo y una línea. Al aceptarlo, el mapa nuevo llegó en 3 minutos y medio, ya sin el problema.
- Ajustes tras la prueba: cada botón «Actualizar» dice qué actualiza, «Copiado» se quita solo y el informe explica
  que proponer un arreglo no exige saber programar.
- Con el arreglo aceptado ya no se ofrece «Proponer otra vez» hasta que haya un mapa posterior.
- **Siguiente:** 11.3, añadir piezas con plantillas (proponer antes su diseño).

## 2026-12-26 · Fase 11 · Tarea 11.2: arreglar avisos desde la API

- PR #108 fusionado en `develop`.
- `POST …/fixes` prepara el arreglo en el proceso aislado de los análisis y abre un PR con un solo commit
  ([ADR-061](decisiones/061-arreglar-avisos.md)). El proceso recibe solo los archivos: ningún permiso de GitHub.
- La API aplica únicamente cambios de una lista cerrada (`packages/override/src/patches.ts`), y nunca en rutas que
  empiezan por punto.
- `github/pulls.ts` reúne lo común con la 11.1: permiso, rama nueva, PR y su estado.
- Migración `0011_arreglos_de_avisos`. Ninguna dependencia nueva.
- **Pendiente:** probarlo con GitHub real.
- **Siguiente:** la web de la 11.2.

## 2026-12-26 · Fase 11 · Tarea 11.2: calcular los arreglos

- Diseño A1–A9 aprobado ([ADR-061](decisiones/061-arreglar-avisos.md)): cuatro avisos se arreglan con un PR; los
  demás tendrán instrucciones para copiar. Sin pedir a GitHub permiso para cambiar workflows.
- `fixes.ts`, en la lente de seguridad, cambia el valor que dio el aviso y vuelve a analizar el archivo. Aún no
  lo usa nadie: falta la API.
- En los cinco repos reales de las fixtures no aparece ninguno de esos cuatro avisos.
- **Siguiente:** la API de la 11.2 y, después, la web.

## 2026-12-26 · Fase 11 · Tarea 11.1: probada con GitHub real, y ajustes

- PR #100, #105 y #106 fusionados en `develop`. App de desarrollo `infra-map-cambios-dev-jvb` creada.
- Prueba completa en un repositorio privado: activar, corregir un nombre, PR, aceptarlo y ver el mapa nuevo
  a los 6 minutos. Sin errores.
- Ajustes: se explica la pantalla que autoriza la app; el PR nombra las piezas con el nombre de antes y el
  nuevo; el aviso de propuesta aceptada se quita al abrir el mapa nuevo.
- La CI de `develop` fallaba desde el PR #100: el test de anidamiento pasaba de 5 segundos. Detrás había un
  problema real, y `parseYaml` limita ahora los niveles y las claves antes de interpretar el archivo.
- **Siguiente:** 11.2, arreglar avisos desde el informe (proponer antes su diseño).

## 2026-12-25 · Fase 11 · Tarea 11.1: corregir el mapa desde la web

- La ficha de cada pieza tiene «Editar»: nombre, descripción u ocultarla. Los cambios se juntan, se ve el
  antes y el después, y salen en una sola propuesta ([ADR-060](decisiones/060-editar-desde-el-mapa.md)).
- El mapa cuenta cómo va el PR y sus comprobaciones. Un dueño lo activa en «Repositorios de GitHub».
- Probado con la API simulada en Chromium: temas claro y oscuro, 800 px y la CSP de producción.
- **Pendiente:** crear la app de desarrollo y probarlo con GitHub real.
- **Siguiente:** 11.2, arreglar avisos desde el informe.

## 2026-12-25 · Fase 11 · Tarea 11.1: proponer cambios desde la API

- La API abre un PR que solo cambia `.infra-map.yaml`, con una segunda GitHub App, y guarda quién lo propuso y
  cómo está ([ADR-060](decisiones/060-editar-desde-el-mapa.md)).
- Solo se activa donde el dueño que lo pide puede escribir. Si el archivo cambió después del mapa, avisa.
- Migración `0010_propuestas_de_cambios`. La API usa `yaml`, que ya estaba en el monorepo.
- **Pendiente:** crear la app de desarrollo y probarlo con GitHub real.
- **Siguiente:** la web de la 11.1.

## 2026-12-25 · Fase 11 · Tarea 11.1: cambiar `.infra-map.yaml` sin perder nada

- PR #98 y #99 (tarea 7.6) fusionados en `develop`.
- Diseño F1–F8 aprobado ([ADR-060](decisiones/060-editar-desde-el-mapa.md)): corregir el mapa desde la web,
  siempre por PR y con una segunda GitHub App.
- Paquete nuevo `packages/override`: la lectura del archivo sale del analizador y se añade cambiarlo en su
  sitio, sin tocar comentarios ni formato. Ninguna biblioteca nueva.
- **Siguiente:** la API de la 11.1 (segunda app, propuesta y su estado) y, después, la web.

## 2026-12-25 · Versión v0.5.0

- v0.5.0 publicada el 2026-12-25 (PR #97, `main` en `f13f810`, hasta el PR #91); clics comprobados en
  producción.
- Los PR #92 y siguientes van en la próxima versión.

## 2026-12-25 · Fase 7 · Tarea 7.6: el estado en la web

- La lista de proyectos y la parte de arriba del mapa dicen si las comprobaciones de GitHub pasaron, qué
  falló, con su enlace, y cuándo se miró ([ADR-059](decisiones/059-estado-en-vivo.md)). «Actualizar» lo
  pregunta al momento.
- Si falta aprobar el permiso nuevo en GitHub, lo explica; un dueño ve dónde hacerlo.
- Probado con la API simulada en Chromium: temas claro y oscuro, 800 px y la CSP de producción.
- **Pendiente:** añadir `actions: read` a la app de desarrollo y probarlo con GitHub real.
- **Siguiente:** diseño de la edición por PR (fase 11).

## 2026-12-25 · Fase 7 · Tarea 7.6: comprobaciones de GitHub en la API

- Jorge no contrata servicios por ahora: la publicación queda en pausa y se sigue con la 7.6.
- Diseño E1–E6 aprobado ([ADR-059](decisiones/059-estado-en-vivo.md)). La API lee el último resultado de
  GitHub Actions de cada proyecto con el repaso o al pedirlo, y lo guarda aparte del mapa.
- Migración `0009_comprobaciones_github`. Ninguna dependencia nueva.
- **Pendiente:** añadir `actions: read` a la app de desarrollo y probarlo con GitHub real.
- **Siguiente:** la web de la 7.6 y, después, el diseño de la edición por PR (fase 11).

## 2026-12-25 · Fase 7 · Tarea 7.9: borrar la cuenta y el workspace

- Cada persona puede borrar su cuenta desde «Mi cuenta», y un dueño, su workspace desde «Equipo»
  ([ADR-058](decisiones/058-publicar-en-la-nube.md), P7 y P8). Es definitivo y pide escribir el correo o el nombre.
- El único dueño de un workspace tiene que cederlo o borrarlo antes de irse.
- Sin migraciones ni dependencias nuevas.
- **Siguiente:** el nombre Mapavivo en la web, cuando el dominio esté comprado.

## 2026-12-25 · Fase 7 · Tarea 7.9: esperas, reintentos y repaso en la nube

- En Cloud Run la API no usa temporizadores: Cloud Tasks la despierta justo cuando toca y Cloud Scheduler
  repasa los repositorios cada 6 horas ([ADR-058](decisiones/058-publicar-en-la-nube.md), P5 y P6). En local no
  cambia nada.
- PR #92 (única entrada a la API) fusionado en `develop`.
- Probado con Google y GitHub simulados. Sin dependencias ni migraciones nuevas.
- **Pendiente:** probarlo con Google real en `dev`.
- **Siguiente:** borrar la cuenta y el workspace.

## 2026-12-25 · Fase 7 · Tarea 7.9: análisis en Cloud Run Jobs

- La API puede lanzar cada análisis en su propio contenedor de Cloud Run
  ([ADR-058](decisiones/058-publicar-en-la-nube.md), P3 y P4). El contenedor demuestra quién es con la
  identidad de Google y recibe a cambio la clave de su trabajo.
- Imagen propia del análisis, construida y escaneada en cada PR. Dependencia nueva, aprobada: `jose`.
- Probado con Google simulado, y el proceso construido analizó este repo con los permisos de Node.
- **Pendiente:** probarlo con Google real en el entorno `dev`, cuando se active.
- **Siguiente:** esperas, reintentos y repaso con Cloud Tasks y Cloud Scheduler.

## 2026-12-25 · Fase 7 · Tarea 7.9: única entrada a la API

- Jorge eligió el nombre **Mapavivo** y el dominio `mapavivo.com` (aún sin comprar) y aprobó el diseño
  P1–P9 ([ADR-058](decisiones/058-publicar-en-la-nube.md)).
- `apps/edge`: el Worker que sirve la web y reenvía `/api`. La API publicada solo atiende a quien trae su
  clave (`GATEWAY_KEYS`), y cuenta el límite de peticiones por la IP real del visitante.
- Probado con `wrangler dev` delante de la API local: login, redirecciones de error y dominios ajenos.
- Nada activado ni contratado; lo publicado no cambia. Ninguna dependencia nueva.
- **Siguiente:** análisis en Cloud Run Jobs.

## 2026-12-25 · Fase 7 · Tarea 7.5: la web se pone al día sola (cierra la 7.5)

- PR #85 (la API busca código nuevo, `d115523`) y PR #86 (avisos de GitHub y permiso retirado,
  `f310a6a`) fusionados en `develop`.
- Con un mapa abierto, avisa si hay uno más nuevo y no lo cambia sin permiso. La lista dice cuándo se
  analizarán los cambios y deja adelantarlo.
- Si en GitHub quitaron el permiso, lo explica y un dueño lo vuelve a conectar a su mismo proyecto.
- `GET /jobs` añade `startsAt`. Sin migración ni dependencias nuevas.
- PR #87 (web) fusionado en `develop` (`1b8227b`).
- Probado en el Mac con GitHub real: al arrancar, la API encontró el código nuevo de
  `JorgeVidalB/infra-map` y lo analizó sola en unos 4 s, sin errores.
- Con la API ya en marcha, el código del PR #88 se analizó solo en menos de 2 minutos.
- «Conectar GitHub» explica la pantalla de autorización de GitHub y la frase «Act on your behalf», que
  desconcertaba en la prueba.
- Probado con GitHub real: un repositorio privado (mapa en unos 3 s) y uno vacío (dice que no tiene
  código). Tras subirle código se analiza solo; esto último, solo con tests.
- Corregido lo que encontró la prueba: los nodos del mapa no respondían al ratón (React Flow se lo
  quitaba; los tests no lo veían porque lanzan el clic directamente), «1 relaciones», el instante de
  «Todavía no se ha analizado» al conectar y qué hacer con un repositorio vacío.
- PR #89 (esos arreglos, `d004636`) y PR #90 (elegir repositorios antes de autorizar, `9aa1f87`)
  fusionados en `develop`.
- **Prueba final de Jorge con GitHub real:** los clics funcionan; el aviso de mapa nuevo salió unos 2
  minutos después de cambiar el código y conserva la vista; GitHub pidió autorizar una sola vez; al
  quitar el permiso de un repositorio, la web lo explica.
- Corregido tras ella: una lista ya abierta también se entera del permiso retirado, y sus textos valen
  para un proyecto sin mapa.
- **Sin probar con GitHub real:** volver a conectar un repositorio al que quitaron el permiso.
- Producción (`v0.4.0`) aún tiene el fallo de los clics: se corrige con la próxima versión.
- **Siguiente:** publicar para clientes (dominio y Google Cloud) o la 7.6.

## 2026-12-25 · Fase 7 · Tarea 7.5: avisos de GitHub y permiso retirado

- La API recibe los avisos firmados de GitHub y pregunta al momento por los repositorios afectados
  ([ADR-057](decisiones/057-actualizar-solo.md)). La ruta no existe sin su clave.
- Si en GitHub quitan el repositorio, se conserva el mapa y un dueño lo puede volver a conectar a su
  mismo proyecto; si suspenden la app, se reanuda sola.
- Migración `0008_permiso_retirado`. Ninguna dependencia nueva.
- **Pendiente:** los avisos reales se prueban al publicar; en local GitHub no llega.
- **Siguiente:** la web de la 7.5.

## 2026-12-25 · Fase 7 · Tarea 7.5: la API busca código nuevo

- PR #84 fusionado en `develop` (`6683626`): la 7.4 queda cerrada.
- Diseño de la 7.5 aprobado, K1–K8 ([ADR-057](decisiones/057-actualizar-solo.md)).
- La API pregunta a GitHub cada 5 minutos por el último commit de cada repositorio conectado y analiza
  los que cambiaron, con un descanso de 5 minutos por proyecto. Con 200 mapas, el nuevo sustituye al
  más antiguo.
- Migración `0007_actualizar_solo`. Ninguna dependencia nueva.
- **Pendiente:** probar con GitHub real, al terminar la 7.5: subir código, un repositorio privado y
  un análisis que falle.
- **Siguiente:** los avisos de GitHub y el permiso retirado; después, la web.

## 2026-12-25 · Fase 7 · Tarea 7.4: la web del análisis (cierra la 7.4)

- PR #82 (borrar proyectos, `83278c3`) y PR #83 (análisis en la API, `39cf1aa`) fusionados en
  `develop`.
- La lista de proyectos y la de repositorios muestran el estado de cada análisis y se ponen al día
  solas. Botones "Analizar ahora", "Analizar de nuevo" y "Reintentar" para dueños y editores.
- Un proyecto sin mapa se abre solo cuando termina su primer análisis. Un workspace vacío invita a
  conectar un repositorio.
- **Probado por Jorge con GitHub real** en su Mac, con la clave de la app de desarrollo: este repo se
  analizó en unos 6 segundos y el mapa se puso al día solo (21 nodos, 15 aristas y 26 hallazgos).
- Tras esa prueba, el botón de analizar va junto a su estado, lejos de "Borrar".
- **Pendiente:** probar con GitHub real un repositorio privado y uno que falle.
- **Siguiente:** 7.5, analizar de nuevo con cada push.

## 2026-12-25 · Fase 7 · Tarea 7.4: análisis en segundo plano en la API

- Conectar un repositorio deja pedido su análisis. La API lanza un proceso aparte que descarga el
  código, lo analiza y sube el mapa ([ADR-056](decisiones/056-analisis-automatico.md), J3 y J5–J9).
- Migración `0006_analisis_en_segundo_plano`. Ninguna dependencia nueva.
- Probado con un GitHub simulado, con PGlite y con Postgres 16. El proceso construido analizó la
  descarga real de este repo con los permisos de Node: mismos archivos que `git archive`.
- **Siguiente:** los estados y los botones en la web.

## 2026-12-25 · Fase 7 · Tarea 7.4: borrar proyectos

- 7.3 probada con GitHub real: Jorge instaló la app de desarrollo y conectó un repositorio en su Mac.
- Diseño de la 7.4 aprobado, J1–J9 ([ADR-056](decisiones/056-analisis-automatico.md)).
- Un dueño puede borrar un proyecto escribiendo su nombre. Es definitivo y se lleva sus análisis y su
  conexión; GitHub no se toca. Sin migración ni dependencias nuevas.
- **Siguiente:** la cola y el análisis en la API; después, los estados en la web.

## 2026-12-24 · Fase 7 · Tarea 7.3: la web para conectar GitHub (cierra la 7.3)

- Pantalla `/w/<id>/repositorios`: todos ven lo conectado; un dueño va a GitHub, elige, conecta y
  desconecta. Sin GitHub configurado en la API, no se ofrece.
- La web solo sale hacia direcciones de `https://github.com` que da la API.
- Probado en Chromium con la API y Postgres reales, la CSP de producción y un GitHub simulado, en
  claro, oscuro, 1000 y 390 px.
- **Pendiente:** crear la app de desarrollo en GitHub y probar con ella.
- **Siguiente:** 7.4, analizar en segundo plano.

## 2026-12-24 · Fase 7 · Tarea 7.3: conectar GitHub en la API

- PR #78 (web del login) fusionado en `develop` (`ff1976d`): la 7.2 queda cerrada.
- Un dueño puede conectar repositorios de GitHub a sus proyectos. El permiso de la persona se usa una
  vez y se anula; no se guarda ninguna clave ([ADR-055](decisiones/055-conectar-github.md)).
- Migración `0005_repositorios_github`. Ninguna dependencia nueva.
- Probado con un GitHub simulado, con PGlite y con Postgres 16.
- **Pendiente:** crear la app de desarrollo en GitHub y probar con ella.
- **Siguiente:** la web de la 7.3; después, la 7.4 (analizar en segundo plano).

## 2026-12-24 · Fase 7 · Un workspace vacío explica qué hacer

- PR #78 (la web del login) fusionado en `develop` (`ff1976d`). Jorge lo probó en su Mac y entró.
- Al entrar no vio ningún mapa, porque su workspace estaba vacío. La pantalla lo explica ahora en
  palabras sencillas, con un botón a un mapa de ejemplo y la guía para quien programa.
- **Pendiente:** que se pueda conectar un repo desde la web, sin comandos (7.3).

## 2026-12-24 · Fase 7 · Tarea 7.2: la web del login (cierra la 7.2)

- PR #77 (llaves de acceso en la API) fusionado en `develop` (`3274a18`).
- Pantallas de entrar, invitación, recuperación, cuenta, workspaces y equipo. La web usa `/api` en su
  mismo origen con la cookie; desaparecen el formulario del token, el worker de la API, CORS y
  `VITE_API_ORIGIN` ([ADR-053](decisiones/053-login-sesiones-roles.md), L8 y L9).
- Sale la dependencia `@fastify/cors`; no entra ninguna.
- Probado con la API y Postgres reales en Chromium, con la CSP de producción, en claro, oscuro, 800 y
  390 px, y un dispositivo virtual.
- El visor publicado no cambia: sin API detrás, no ofrece entrar.
- **Pendiente:** probar con un móvil y un lector de huellas reales; para publicar el login, el Worker
  que reenvía `/api` (ADR-052, N3) y el dominio; tag `v0.4.0` en `main`.
- **Siguiente:** 7.3, GitHub App para conectar repos.

## 2026-12-24 · Fase 7 · Tarea 7.2: login propio con llaves de acceso

- PR #76 (miembros, invitaciones y tokens) fusionado en `develop` (`96a4c0b`).
- **Cambio de rumbo:** Jorge no quiere depender de terceros. Sale WorkOS y entran las llaves de
  acceso, sin contraseñas ([ADR-054](decisiones/054-llaves-de-acceso.md)).
- La API permite darse de alta con la invitación, entrar, gestionar llaves y códigos, y recuperar el
  acceso (`admin recover`). Migración `0004_llaves_de_acceso`.
- Dependencia nueva: `@simplewebauthn/server` 14.2.1.
- Tests de la API: 231 en verde con PGlite y con Postgres 16. Probado además el servidor compilado
  con Chromium y su dispositivo virtual: alta, entrada, pérdida de la llave y recuperación.
- **Pendiente:** elegir el dominio antes de registrar clientes; tag `v0.4.0` en `main`.
- **Siguiente:** la web: entrar, workspaces, miembros, llaves e invitaciones.

## 2026-12-24 · Fase 7 · Tarea 7.2, PR 3 de 4: miembros, invitaciones y tokens

- PR #75 (login y sesiones) fusionado en `develop` (`e455dca`).
- El dueño gestiona desde la API miembros, invitaciones y tokens; siempre queda un dueño. La
  invitación es un enlace de un solo uso, de 7 días y ligado a un correo
  ([ADR-053](decisiones/053-login-sesiones-roles.md)).
- `admin invite` da el primer dueño a un workspace.
- Tests de la API: 209 en verde con PGlite y con Postgres 16.
- **Pendiente:** probar con WorkOS de verdad (hace falta su cuenta de pruebas); tag `v0.4.0` en
  `main`.
- **Siguiente:** la web: entrar, workspaces, miembros e invitaciones.

## 2026-12-24 · Fase 7 · Tarea 7.2, PR 2 de 4: login y sesiones

- PR #74 (tablas y RLS) fusionado en `develop` (`d1fe327`).
- `/v1/auth`: entrar con WorkOS (`state`, PKCE y clave), vuelta, sesión en curso, salir y cerrar todas.
  Las rutas de workspace aceptan también la sesión, según el rol
  ([ADR-053](decisiones/053-login-sesiones-roles.md)).
- Dependencia nueva: `@fastify/cookie` 11.1.6.
- Tests de la API: 184 en verde con PGlite y con Postgres 16, con un proveedor simulado.
- **Pendiente:** probar con WorkOS de verdad (hace falta su cuenta de pruebas); tag `v0.4.0` en
  `main`.
- **Siguiente:** miembros, invitaciones y tokens.

## 2026-12-24 · Fase 7 · Tarea 7.2, PR 1 de 4: tablas y RLS

- PR #73 (7.1) fusionado en `develop` (`75d47f9`).
- **Diseño L1–L10 aprobado**, con registro solo con invitación
  ([ADR-053](decisiones/053-login-sesiones-roles.md)).
- Migración `0003_personas_y_rls`: cuentas, sesiones, miembros e invitaciones; `owner_id` pasa a ser
  un rol; RLS en las diez tablas. Las consultas pasan por `withScope`, y la API no arranca con un rol
  que se salte RLS.
- Los tests de la API usan ahora el rol `infra_map_app`. 148 en verde con PGlite y con Postgres 16;
  la migración se probó sobre una base anterior con datos.
- Corregido: `db:migrate` apuntaba a un archivo que no existe.
- **Pendiente:** cuenta de WorkOS (entorno de pruebas) para el PR 2; tag `v0.4.0` en `main`.
- **Siguiente:** login con WorkOS y sesiones.

## 2026-12-24 · Fase 7 · Tarea 7.1: autenticación, cola, GitHub App y nube

- PR #72 (6B.2) fusionado en `develop` (`448f24b`).
- **Jorge aprobó las cuatro recomendaciones:** WorkOS AuthKit con sesión propia
  ([ADR-049](decisiones/049-autenticacion.md)), cola en Postgres y un contenedor por análisis
  ([ADR-050](decisiones/050-cola-worker.md)), GitHub App de solo lectura
  ([ADR-051](decisiones/051-github-app.md)) y Cloud Run, Neon y Cloudflare
  ([ADR-052](decisiones/052-nube-definitiva.md)). Solo documentación; no se contrató nada.
- Hace falta un dominio propio antes de publicar el login: `workers.dev` y `run.app` son sitios
  distintos para el navegador.
- **Pendiente:** el uso de un LLM sigue sin decidir (su propio ADR); tag `v0.4.0` en `main`.
- **Siguiente:** diseño de la 7.2 (login, sesiones, roles y RLS), en local.

## 2026-12-24 · Fase 6B · Tarea 6B.2: falsos positivos de "posible secreto"

- PR #70 (6B.1) fusionado en `develop` (`a6d464d`).
- **Diseño S1–S6 aprobado** ([ADR-048](decisiones/048-falsos-positivos-secretos.md)): bajan a
  `info` las contraseñas de relleno, los hosts locales y las claves de proveedor cuyo texto descarta
  que sean reales (cambia R2 del ADR-041).
- Este repo y los 5 reales: de 5 avisos de "posible secreto" (todos falsos) a 0.
- **Pendiente:** fusionar el PR de esta tarea en `develop`; tag `v0.4.0` en `main`.
- **Siguiente:** los ADRs de la 7.1.

## 2026-12-24 · Mantenimiento · Alerta de `npm-check-updates`

- Alerta moderada de Dependabot (GHSA-xm8c-hvjf-c5q9): la gramática de Kotlin arrastraba
  `npm-check-updates` 17 sin usarla. Un override la quita del árbol
  ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md), nota). `pnpm audit` queda sin avisos.
- La actualización de seguridad de Dependabot fallaba porque la gramática fija el rango ^17.
- **Pendiente:** lo mismo que en la entrada siguiente.

## 2026-12-24 · Fase 6B · Tarea 6B.1: informe con semáforo

- PR #69 (`develop → main`, cierre de la 6A) fusionado.
- **Diseño F1–F8 aprobado** ([ADR-047](decisiones/047-informe-semaforo.md)): pestaña "Informe", que
  se abre primero, con el semáforo, los problemas agrupados por regla, cómo se arregla cada uno y
  quién lo hace. Se calcula en el worker con un catálogo fijo; sin cambio de contrato, sin
  dependencias nuevas y sin IA.
- `@infra-map/graph-schema/alert-rules`: una regla que avisa y no tiene ficha no compila.
- Repos reales: 1 en rojo, 1 en amarillo y 3 en verde con mejoras. Comprobado en Chromium con la CSP
  de producción, claro y oscuro, a 390, 800 y 1280 px.
- **Pendiente:** tag `v0.4.0` en `main`; falsos positivos de "posible secreto" en el código del
  propio detector (3 en el ejemplo de este repo), que el informe hereda.
- **Siguiente:** afinar esos falsos positivos o los ADRs de la 7.1.

## 2026-12-21 · Fase 6A · Tarea 6A.6: Kotlin (cierra la 6A)

- PR #67 (Rust) fusionado en `develop` (`e550f2d`).
- Kotlin: `@tree-sitter-grammars/tree-sitter-kotlin` 1.1.0 (MIT, sin scripts; el paquete
  `tree-sitter-kotlin` no trae `.wasm`). Comparte con Java las reglas de JVM (java.net, Spring,
  OkHttp, Retrofit, java-jwt) y suma Ktor; `$nombre` en cadenas cuenta como parte calculada
  ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)). Cobertura: `.kt` pasa a `analyzed`;
  `.kts` queda como "Kotlin (Gradle)", que lee el detector de manifiestos.
- Tests del analizador: 533 (+4). Repos reales idénticos.
- **Fase 6A completa en `develop`.** Pendiente: PR `develop → main` con merge commit y tag
  (necesita permiso de Jorge); modelos de ORM de los lenguajes nuevos (JPA, EF Core, Eloquent,
  ActiveRecord, Diesel) como tarea aparte de la lente de datos.
- **Siguiente:** cierre de la 6A (`develop → main`) o 6B.1 (semáforo por proyecto).

## 2026-12-21 · Fase 6A · Tarea 6A.6: Rust

- PR #66 (Ruby) fusionado en `develop` (`e40b35e`).
- Rust: `tree-sitter-rust` 0.24.0 (MIT, sin scripts). `use` y crates globales; huellas
  (`env::var`, `env!`, dotenvy, hosts), comunicación (reqwest, ureq) y seguridad (clave de
  jsonwebtoken escrita, `danger_accept_invalid_*`)
  ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)). Cobertura: `.rs` pasa a `analyzed`.
- Tests del analizador: 529 (+4). Repos reales idénticos.
- **Siguiente:** 6A.6 Kotlin (`@tree-sitter-grammars/tree-sitter-kotlin` 1.1.0), la última.

## 2026-12-21 · Fase 6A · Tarea 6A.6: Ruby

- PR #65 (PHP) fusionado en `develop` (`e6650aa`), con la carga perezosa de gramáticas.
- Ruby: `tree-sitter-ruby` 0.23.1 (MIT, sin scripts). Constantes globales sin imports; huellas
  (`ENV[]`, `ENV.fetch`, hosts), comunicación (URI, HTTParty, rest-client, Faraday) y seguridad
  (JWT con clave escrita o sin verificar, `VERIFY_NONE`, `verify: false`)
  ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)). Cobertura: `.rb` pasa a `analyzed`.
- Tests del analizador: 525 (+4). Repos reales idénticos.
- **Siguiente:** 6A.6 Rust (`tree-sitter-rust` 0.24.0).

## 2026-12-21 · Fase 6A · Tarea 6A.6: PHP

- PR #64 (C#) fusionado en `develop` (`6f0f264`).
- PHP: `tree-sitter-php` 0.24.2 (MIT, sin scripts). Huellas (`getenv`, `env`, `$_ENV`, `$_SERVER`,
  hosts), comunicación (cURL, Guzzle, Laravel HTTP) y seguridad (`JWT::encode` con clave escrita,
  cURL y Guzzle sin verificar TLS) ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)).
  Cobertura: `.php` pasa a `analyzed`.
- Tests del analizador: 521 (+4). Repos reales idénticos.
- **Siguiente:** 6A.6 Ruby (`tree-sitter-ruby` 0.23.1).

## 2026-12-21 · Fase 6A · Tarea 6A.6: C#

- PR #63 (Java y registro de lenguajes) fusionado en `develop` (`e955c1e`).
- C#: `tree-sitter-c-sharp` 0.25.0 (MIT, sin scripts). Huellas (`Environment.GetEnvironmentVariable`,
  hosts), comunicación (Uri, HttpClient, RestSharp, Refit) y, con la consulta nueva `patterns`,
  clave de JWT en `SymmetricSecurityKey` y TLS sin verificar
  ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)). Cobertura: `.cs` pasa a `analyzed`.
- Tests del analizador: 517 (+4). Repos reales idénticos.
- **Siguiente:** 6A.6 PHP (`tree-sitter-php` 0.24.2).

## 2026-12-21 · Fase 6A · Tarea 6A.6: gramáticas por lenguaje (Java)

- **Diseño L1–L7 aprobado** ([ADR-046](decisiones/046-gramaticas-por-lenguaje.md)): un PR por
  lenguaje (Java → C# → PHP → Ruby → Rust → Kotlin) sobre un registro único
  (`code/languages.ts`) con gramática, extensiones, familia, tests y cabeceras de generado; las
  lentes declaran sus consultas como `Record<Family, …>`.
- Java: `tree-sitter-java` 0.23.5 (MIT, sin scripts). Huellas (`System.getenv`, hosts),
  comunicación (java.net, RestTemplate, WebClient/RestClient, OkHttp, Retrofit) y clave de JWT de
  java-jwt. Cobertura: `.java` pasa a `analyzed`.
- Arreglo: el generador de fixtures de repos reales copia ya los manifiestos del detector
  genérico; `example-voting-app` gana el stack .NET de su worker en la instantánea.
- Tests del analizador: 513 (+5). Ejemplo web: solo cambia el recuento de archivos.
- **Siguiente:** 6A.6 C# (`tree-sitter-c-sharp` 0.25.0).

## 2026-12-21 · Fase 6A · Tarea 6A.3c: Java, Kotlin y C#

- **Diseño C1–C8 aprobado** ([ADR-045](decisiones/045-manifiestos-java-csharp.md)): `pom.xml`,
  `build.gradle(.kts)` y `.csproj` sobre el detector genérico, que ahora admite varios manifiestos
  por prioridad y extensiones. Lector XML propio sin DTD ni entidades (sin XXE), Gradle leído sin
  ejecutar, ecosistemas `maven` y `nuget` con tablas propias (Spring Boot, Quarkus, Ktor, ASP.NET
  Core, Hibernate, EF Core…) y sus ORM y autenticación.
- Cobertura: esos manifiestos ya se leen y `.java`, `.kt`, `.kts` y `.cs` pasan a `manifest-only`.
- Tests del analizador: 508 (+25). Repos reales idénticos; ejemplo web: solo cambia el recuento
  de archivos TypeScript.
- **Siguiente:** 6A.6 (gramáticas de tree-sitter por lenguaje, una por PR; la última de la 6A) o
  6B.1 (semáforo por proyecto).

## 2026-12-21 · Fase 6A · Tarea 6A.3b: PHP, Ruby y Rust

- **Diseño B1–B6 aprobado** ([ADR-044](decisiones/044-manifiestos-php-ruby-rust.md)): detector
  genérico de manifiestos (`ManifestSpec` + lector por lenguaje) para `composer.json`, `Gemfile` y
  `Cargo.toml`, sin dependencias nuevas ni ejecutar nada; tipo `DependencyEcosystem` que obliga a
  completar las tablas de ORM y autenticación; `manifest-extra.ts` (Rails, Symfony, Axum…).
- Cobertura: esos manifiestos ya se leen y `.php`, `.rb` y `.rs` pasan a `manifest-only`.
- Tests del analizador: 483 (+26). Repos reales idénticos; ejemplo web: solo cambia el recuento
  de archivos TypeScript.
- **Siguiente:** 6A.3c (Java y C#), reutilizando el detector genérico.

## 2026-12-21 · Flujo de ramas: ajustes de GitHub

- PR #59 fusionado (`342dd11`) y rama `develop` creada desde `main`.
- Ajustes aplicados por el Claude con navegador (detalle en la nota del
  [ADR-043](decisiones/043-rama-develop.md)): «Proteger main» con objetivo explícito y sin
  historial lineal, «Proteger develop» nuevo (solo squash), rama por defecto `develop`, merge
  commits permitidos y el Environment `dev` acepta `develop`.
- Primer deploy de `develop` rechazado por el Environment; relanzado tras el ajuste.
- **Pendiente:** condición de WIF en GCP cuando se retome (en pausa, sin facturación).

## 2026-12-21 · Flujo de ramas: `develop` con entorno de pruebas

- [ADR-043](decisiones/043-rama-develop.md): `develop` → `dev`, `main` solo al cerrar fase o
  subfase (merge commit) y tag `v*` → producción. CI, CodeQL y Dependabot apuntan a `develop`.
- **Pendiente:** crear `develop` desde `main` y los ajustes de GitHub (ruleset, rama por defecto,
  merge commit en `main`, Environment `dev` y condición OIDC de GCP) con el Claude con navegador.

## 2026-12-18 · Fase 6A · Tarea 6A.4: migraciones `.sql`

- **Diseño S1–S7 aprobado** ([ADR-042](decisiones/042-migraciones-sql.md)): un `.sql` es migración
  por su carpeta o su nombre; lector propio por sentencias (sin dependencias) que aplica la parte
  Up en orden y da tablas `sql`, relaciones `fk` y RLS; si el contenedor ya tiene tablas de un ORM,
  solo se cuenta. La cobertura llama a esos archivos "SQL (migraciones)" (`manifest-only`).
- Comprobado sobre Cloki en local: 21 tablas, 40 relaciones, 17 con RLS, 28 migraciones con
  reversión; cobertura "todo entendido".
- Tests del analizador: 457 (+8). Repos reales idénticos; ejemplo web: las migraciones de
  `apps/api` ya no son un hueco.
- **Siguiente:** 6A.3b (PHP, Ruby, Rust) o 6A.3c (Java, C#).

## 2026-12-18 · Entorno local: `pnpm dev`

- `pnpm dev` levanta solo la web: la API exige `DATABASE_URL` y el `dev` del analizador es la
  CLI sin argumentos, y su error cortaba la web. Guía de arranque local corregida.
- Comprobados en local y en producción (`v0.3.0`) por Jorge.
- **Siguiente:** 6A.4 migraciones `.sql` en la lente de datos (proponer diseño antes).

## 2026-12-18 · Documentación: rumbo del proyecto

- Revisión del rumbo: `CLAUDE.md`, roadmap y ADR-037 ya recogían crear, editar y visualizar SaaS.
- Mobile se anota como objetivo futuro (sin aplicarse todavía) en `CLAUDE.md`, el roadmap y una
  nota del ADR-037.
- README al día (fase 6A, contrato 0.6.0, `apps/api`) y nota de alcance vigente en
  `analisis-inicial.md`.

## 2026-12-18 · Fase 6A · Tarea 6A.5: menos ruido

- PR #52 (6A.3a y regla de tokens en `CLAUDE.md`) fusionado como `5ff3c8e`.
- **Diseño R1–R6 aprobado** ([ADR-041](decisiones/041-menos-ruido.md)): severidad `info`
  (contrato 0.6.0) en gris y fuera de las alertas; secretos genéricos en plantillas, compose y
  workflows, y URLs con contraseña de relleno, bajan a `info`; las formas de proveedor siguen en
  `error`; en el código, "posible secreto en el código"; un `.env` que git ignora no se abre.
- `.gitignore` leído con `RepoReader` (subconjunto; en la duda, no ignorado).
- Repos reales: 10 hallazgos `warn` pasan a `info`. Tests: analizador 449 (+5), contrato 39 (+1).
- **Pendiente:** comparar con Cloki en local; 6A.4 (`.sql`), 6A.3b y 6A.3c.

## 2026-12-17 · Fase 6A · Tarea 6A.3a: arreglos tras la prueba con Cloki

- Desde hoy Jorge da las instrucciones por voz en el chat con navegador, que también hace el
  código y los PRs (el contexto vive en `CONTEXTO.local.md`).
- **Prueba con Cloki tras la 6A.3** (repo privado, solo en local): el back en Go, AWS, WhatsApp y
  Neon ya salen. Quedaban un falso positivo de Amplify Hosting y Cloud Run sin nombrar.
- **Correcciones del catálogo** ([ADR-040](decisiones/040-catalogo-huellas.md), nota): los
  paquetes npm de Amplify son "AWS Amplify (librería)" dentro de AWS; el hosting solo por
  Terraform.
- **Servicio por destino** ([ADR-031](decisiones/031-lentes-datos-despliegue.md), nota): Cloud
  Run, App Engine, Cloud Functions, Cloudflare Pages y Workers, ECS, Lambda, CloudFormation y S3,
  por acción, comando o entrada `with:`; van como tecnología de la nube y en el hallazgo.
- Comprobado sobre Cloki en local: AWS con Amplify (librería), Cognito, Rekognition y S3;
  Google Cloud con Cloud Run, Secret Manager y Cloud Tasks; Cloudflare con Pages.
- Tests del analizador: 444 (+5).
- **Pendiente:** 6A.3b (PHP, Ruby, Rust), 6A.3c (Java, C#), 6A.4 (`.sql`), 6A.5 (ruido).

## 2026-12-17 · Fase 6A · Tarea 6A.3: catálogo de huellas

- **PR #50 (soporte de Go)** fusionado con squash (`2bd98ba`).
- Diseño H1–H11 aprobado el 2026-12-17 ([ADR-040](decisiones/040-catalogo-huellas.md)); la 6A.3 se parte en tres: esta (variables, hosts, Terraform y nodos de servicio), 6A.3b (PHP, Ruby y Rust) y 6A.3c (Java y C#).
- **Lente `footprints`:**
  - nombres de variables de plantillas `.env.example`, de `environment:` en compose y del código (`process.env`, `import.meta.env`, `os.getenv`, `os.environ`, `os.Getenv`); un `.env` con valores nunca se lee;
  - hosts de proveedores conocidos (`.neon.tech`, `.supabase.co`…) en plantillas, YAML y literales de código; solo sale la clave del proveedor;
  - recursos y proveedores de Terraform;
  - dependencias de npm, PyPI y Go.
- **Nodos de servicio:** cada servicio remoto es un nodo del nivel 1 (`cloud:<slug>`, el mismo que el destino de despliegue, o `external:<clave>`), con una arista `depends` "Usa" y un hallazgo con el archivo y la línea de su primera huella. Los subservicios (S3, Cognito…) cuelgan de su nube; los motores que se instalan en casa (Postgres, Redis…) siguen como tecnología. Tope de 30 nodos.
- **Catálogo:** ecosistemas `terraform` y `terraform.resource`, `fromEnvNames` y la tabla `footprints-extra.ts` (prefijos de nubes, Neon por Terraform, Cognito y Rekognition, prefijos de framework como `VITE_`).
- **Cambios respecto al diseño:**
  - H7: un motor como Postgres, Redis o Kafka no tiene nodo aunque no esté en compose (`LOCAL_ENGINES`): por su cliente no se sabe si es remoto, y saldría junto al proveedor real (Neon);
  - `hosting` también cuenta como nube;
  - en el código, los hosts solo se buscan en literales de cadena: un comentario de este mismo repo daba un falso positivo.
- **Prueba con un repo sintético con la forma del repo privado:** AWS (con S3, Cognito y Rekognition), NeonDB, WhatsApp y Stripe salen como nodos; ni el valor de `DATABASE_URL` ni el host llegan al grafo.
- **Repos reales:** salen Sentry, SendGrid, Vercel Postgres, Cloud Storage, AWS y Azure; fixtures idénticas al repo completo. Este repo no gana nodos.
- `pnpm check` en verde: 438 tests en el analizador, 38 en el contrato, 218 en la web y 106 en la API. Sin comprobación en navegador: el visor no cambia (los nodos `cloud` y `external` del nivel 1 ya existían).
- **Estado al cerrar:** 6A.3 en la rama `feat/huellas`; contrato 0.5.0 sin cambios; producción en `v0.3.0`; siguiente ADR, 041.
- **Pendiente:**
  - PR de esta rama;
  - Jorge vuelve a analizar el repo privado en local (ahora con huellas) y se anota en `CONTEXTO.local.md`;
  - 6A.3b y 6A.3c, 6A.4 migraciones `.sql`, 6A.5 menos ruido;
  - unir un servicio por huella y por URL (`external:stripe` y `external:api.stripe.com`);
  - lo pendiente de entradas anteriores.

---

## 2026-12-17 · Fase 6A · Tarea 6A.2: soporte de Go

- **PR #49 (cobertura honesta)** fusionado con squash (`1294b48`).
- Diseño G1–G9 aprobado el 2026-12-17 ([ADR-039](decisiones/039-soporte-go.md)), con la dependencia `tree-sitter-go` 0.25.0 (script de instalación denegado).
- **Detector `go`:** parser propio de `go.mod` (module, go y require, sin las indirectas), contenedor por módulo, nombre del módulo y versión solo de la propia tecnología.
- **Catálogo:** ecosistema `golang` en `TechCatalog` (unas 170 reglas de `stack-analyser`) y `go-extra.ts` con Gin, Echo, Fiber, chi, gRPC y drivers; Gin, Echo, Fiber, chi y gRPC deciden `backend`.
- **Lentes:**
  - comunicación: `net/http` (Get, Post, Head, PostForm, NewRequest y NewRequestWithContext) con alias de import y URL base de resty;
  - seguridad: `InsecureSkipVerify: true` y librerías de auth de Go;
  - datos: GORM, ent, sqlx y Bun como ORM (pgx no: es un driver);
  - se saltan `_test.go`, `testdata/` y los archivos con la cabecera `Code generated … DO NOT EDIT.`
- **Cobertura:** Go pasa a `analyzed`; `go.mod` y `go.work` dejan de ser manifiestos sin leer.
- **Prueba con un repo sintético con la forma del repo privado:** el back sale como backend con Gin, AWS S3, Rekognition, Cognito y Postgres; la API de WhatsApp como nodo externo `graph.facebook.com`; solo quedan como huecos SQL y Astro.
- `pnpm check` en verde: 423 tests en el analizador, 38 en el contrato, 218 en la web y 106 en la API. Instantáneas de los repos reales sin cambios; ejemplo de la web regenerado (3 archivos TypeScript más).
- **Estado al cerrar:** 6A.1 en `main`; 6A.2 en la rama `feat/go`; contrato 0.5.0; producción en `v0.3.0`; siguiente ADR, 040.
- **Pendiente:**
  - PR de esta rama;
  - Jorge vuelve a analizar el repo privado en local y se anota el resultado en `CONTEXTO.local.md`;
  - 6A.3 catálogo de huellas (WhatsApp, Neon, AWS por variables de entorno y Terraform), 6A.4 migraciones `.sql`, 6A.5 menos ruido;
  - lo pendiente de entradas anteriores.

---

## 2026-12-17 · Fase 6A · Tarea 6A.1: cobertura honesta

- **PR #48 (nuevo alcance)** fusionado con squash (`1911ed1`); traspaso del Claude con navegador aplicado y borrado.
- Diseño K1–K8 aprobado el 2026-12-17 ([ADR-038](decisiones/038-cobertura-honesta.md)); el [ADR-036](decisiones/036-cobertura-multilenguaje.md) pasa a Aceptada.
- **Contrato 0.5.0:** campo opcional `coverage` con `complete`, `languages` (nombre, archivos y estado) y `gaps` (ruta, motivo, lenguaje, archivos y contenedor). `validateGraph` comprueba repos, nodos y lenguajes repetidos.
- **Analizador** (`src/core/report/`):
  - tabla propia de unas 45 extensiones; JS, TS y Python `analyzed`, Terraform `manifest-only` y el resto `unsupported` (SQL hasta la 6A.4);
  - huecos por contenedor o carpeta de primer nivel; manifiestos sin leer (`go.mod`, `pom.xml`, `Cargo.toml`…); archivos saltados o fuera de un límite, que `Diagnostics` guarda aparte;
  - sin tests, ejemplos, documentación ni carpetas ocultas; rutas con forma de secreto descartadas;
  - la CLI imprime un resumen de la cobertura por stderr.
- **Web:** el worker calcula la cobertura al cargar; aviso "N partes sin analizar" en la cabecera, sección "Cobertura" en la barra lateral y "Sin analizar" en el panel del nodo.
- **Repos reales:** la comparación de fidelidad ignora `coverage` (la fixture reducida no guarda todos los archivos); instantáneas y ejemplos regenerados.
- La carpeta del módulo no puede llamarse `coverage/`: la ignoran `.gitignore` y `RepoReader`.
- **Comprobado en Chrome headless** contra `vite preview` (CSP de producción) con el ejemplo de este repo: aviso, barra lateral y panel en los temas claro y oscuro y a 800 px; consola sin mensajes ni violaciones de CSP. Este repo muestra dos huecos: las migraciones SQL de `apps/api/` y un JavaScript suelto en la raíz.
- `pnpm check` en verde: 409 tests en el analizador, 38 en el contrato, 218 en la web y 106 en la API. Bundle principal: 592 KB. El test del ejemplo de la web superó una vez su plazo de 5 s con todas las suites a la vez (ya anotado como sensible a la carga); pasó al repetirlo.
- **Estado al cerrar:** 6A.1 hecha en la rama `feat/coverage`; contrato 0.5.0; producción en `v0.3.0`; siguiente ADR, 039.
- **Pendiente:**
  - PR de esta rama;
  - 6A.2 Go (diseño G1–G9 aprobado, con `tree-sitter-go` 0.25.0); después, volver a analizar el repo privado en local;
  - lo pendiente de entradas anteriores (infraestructura de la 6.5 en pausa, check obligatorio "API contra Postgres", partir el bundle, `foreignKey()` compuestas de Drizzle, tests sensibles a la carga).

---

## 2026-12-17 · Nuevo alcance: pausa de la 6.5, análisis confiable y estrategia

- **PR #47 (código de la 6.5)** fusionado con squash (`41915f6`); CI y CodeQL de `main` en verde.
- **GCP en pausa:** la configuración se detuvo en el primer paso sin crear nada (ni proyectos, APIs, cuentas de servicio, secretos, WIF, Cloud Run ni presupuesto): la cuenta de Google no tiene cuenta de facturación. Neon no se configuró. Decisiones de Jorge:
  - no pagar ni activar facturación hasta terminar el desarrollo y tener clientes;
  - la infraestructura de la 6.5 queda en pausa; `API_DEPLOY` sigue en `false` y no se crean variables ni secretos de GCP en GitHub;
  - si se usa la prueba gratuita, la cuenta queda en USD y el presupuesto de 5 € (E12) pasa a USD (nota en el [ADR-035](decisiones/035-deploy-api.md));
  - se mantiene la forma de trabajar: VS Code para código, git y documentación; el Claude con navegador para consolas web y pruebas en local, con traspasos en `.tools/prompts/`.
- **Nuevo alcance:** Infra Map pasa a ser la herramienta para crear, editar, mantener y entregar muchos productos SaaS de clientes: analizar (hecho), crear desde cero, editar desde el visor, convertir fallas y pedidos en cambios, y entregar. Fases nuevas en el [roadmap](roadmap.md): 6A análisis confiable y 6B reporte simple; después, 11 editar, 12 fallas y pedidos, 13 fábrica y entrega, y 10 crear desde cero al final ([ADR-037](decisiones/037-generacion-edicion-codigo.md), en Propuesta).
- **Prueba con un repo privado real** (Go, React, Astro y Terraform; servicios de AWS, de mensajería y Postgres administrado), analizado solo en local: 9 nodos, 6 aristas y 32 hallazgos.
  - **Bien:** apps y estructura, Postgres, destinos de nube, contenedores como root, acciones sin fijar por SHA, workflows sin `permissions` y la librería de auth de la web.
  - **Mal:** el back en Go sale vacío y sin aviso; AWS no aparece como nodo; el servicio de mensajería no aparece (la lente de comunicación solo lee JS y Python); el Postgres administrado no aparece; 57 migraciones `.sql` sin hallazgos; ruido de "posible secreto" en ejemplos, compose local y un workflow de tests, y aviso por un `.env` no versionado.
  - Su código no se copia al repo: para tests, fixtures sintéticos (regla nueva en `CLAUDE.md`).
- **Cambio de enfoque del analizador** ([ADR-036](decisiones/036-cobertura-multilenguaje.md), en Propuesta): cobertura honesta, un motor para muchos lenguajes, catálogo de huellas, menos ruido e IA de respaldo como decisión diferida. Licencias de herramientas parecidas comprobadas (M6).
- **Estrategia acordada:**
  1. seguir con Infra Map; el diferenciador es el flujo de una consultora (analizar, editar por PR, mantener y entregar muchos proyectos), que no une ninguna herramienta parecida;
  2. primer usuario: Jorge y su consultora con proyectos reales; cada fallo real es la siguiente tarea;
  3. orden: análisis confiable → reporte en lenguaje simple (semáforo) → editar por PR → crear desde cero;
  4. primero se vende el servicio (auditorías y mantenimiento), no la herramienta; sin gasto en nube hasta tener clientes;
  5. las herramientas para expertos se suman poco a poco, sin complicar la vista simple.
- **`CLAUDE.md`:** objetivo y estrategia, sin facturación sin permiso, traspasos del Claude con navegador, sin código de repos privados y `CONTEXTO.local.md`.
- **Estado al cerrar:** fases 0–6.4 hechas; 6.5 con el código en `main` y la infraestructura en pausa; contrato 0.4.0; producción en `v0.3.0`; siguiente ADR, 038.
- **Pendiente:**
  - PR de esta rama (`docs/nuevo-alcance`) y borrar el traspaso del 2026-12-17;
  - 6A.1 cobertura honesta + 6A.2 Go, empezando por su diseño; después, volver a analizar el repo privado en local;
  - lo pendiente de entradas anteriores (check obligatorio "API contra Postgres", partir el bundle, `foreignKey()` compuestas de Drizzle).

**Prompt de traspaso:** "Lee `CLAUDE.md` y sigue 'Empieza así'. Estamos en la fase 6A: propón el diseño de la 6A.1 (cobertura honesta, contrato 0.5.0) y la 6A.2 (Go) según el ADR-036 y espera mi aprobación."

---

## 2026-12-17 · Fase 6 · Tarea 6.5 (código): deploy de la API

- **PR #46 (la web lee de la API)** fusionado con squash (`021108d`); CI y CodeQL de `main` en verde.
- Diseño E1–E14 aprobado el 2026-12-17 con **Google Cloud Run** en E1 ([ADR-035](decisiones/035-deploy-api.md), [guía](guias/deploy-api.md)).
- **API:** `/ready` (consulta la base con un plazo de 5 s, 503 sin detalles, con límite de lectura); `TRUST_PROXY_HOPS`; migración `0002_permisos_app` con los permisos de `infra_map_app` (sin DDL).
- **Imagen:** `apps/api/Dockerfile` multietapa: `pnpm deploy --prod` y distroless `nodejs24` sin privilegios, las dos bases fijadas por digest.
- **CI:**
  - job `Imagen de la API`: construye y escanea con Trivy en cada PR;
  - job `Deploy de la API`: OIDC, sube la imagen, migraciones en un job de Cloud Run, servicio por digest y `/ready`;
  - la web se compila con el origen de la API de su entorno y se publica después de la API;
  - todo desactivado hasta `API_DEPLOY=true`.
- **Cambios respecto a lo aprobado** (en el ADR-035): un proyecto de GCP por entorno, la imagen se construye en cada PR, conexión directa a Neon (sin pooler), roles creados con SQL, el servicio público lo crea la configuración inicial y la sonda de arranque es la TCP.
- Comprobado en local: `pnpm deploy --prod` en una copia limpia y el bundle arranca y responde `/health`. Docker no estaba arrancado: la imagen se prueba en la CI.
- `pnpm check` en verde: 392 tests en el analizador, 34 en el contrato, 212 en la web y 106 en la API.
- **Estado al cerrar:** código de la 6.5 en la rama `feat/api-deploy`; la API aún no está desplegada; contrato 0.4.0; producción en `v0.3.0`; siguiente ADR, 036.
- **Pendiente:**
  - PR de esta rama;
  - infraestructura con el Claude con navegador: GCP (dos proyectos) y Neon con los secretos;
  - variables de GitHub (`API_DEPLOY`, orígenes, `GCP_PROJECT`, `GCP_WIF_PROVIDER`, `CORS_ORIGINS`) y primer deploy a `dev`; después, release `v0.4.0`;
  - aplicar el check obligatorio "API contra Postgres";
  - partir el bundle (589 KB); claves compuestas de `foreignKey()` de Drizzle; lo pendiente de entradas anteriores.

---

## 2026-12-17 · Fase 6 · Tarea 6.4: la web lee de la API

- **PR #45 (`infra-map push`)** fusionado con squash (`d9b519a`) tras dos errores 500 de GitHub al fusionar; CI y CodeQL de `main` en verde. Preparado el prompt para hacer obligatorio el check "API contra Postgres" (pendiente de aplicar).
- Diseño D1–D12 aprobado el 2026-12-17, con la opción **a** en D1: token de lectura pegado en la web, solo en memoria ([ADR-034](decisiones/034-web-lee-api.md)).
- **API:** CORS con `CORS_ORIGINS` (orígenes exactos, validados al arrancar; solo `GET`, sin credenciales, expone `ETag`).
- **Web:**
  - TanStack Router con rutas `/`, `/w/$workspaceId` y `/w/$workspaceId/p/$projectId`; dentro del visor, la History API de siempre;
  - worker de la API con el token en memoria; el grafo pasa al worker del grafo por un `MessagePort`, sin tocar el hilo principal;
  - peticiones sin redirecciones, cookies ni caché, con plazo y límite de bytes; errores con mensajes fijos; un 401 borra el token; `ETag` para no repetir descargas;
  - `VITE_API_ORIGIN` (validado en el build) se añade a `connect-src`; sin él, la CSP no cambia;
  - Cloudflare sirve la SPA en rutas sin archivo.
- **Cambios respecto a lo aprobado** (en el ADR-034): dos workers en vez de uno, el router solo elige la pantalla, el `ETag` ahorra la descarga pero no la validación, y el host del origen se valida carácter a carácter.
- **Comprobado en Chrome headless** contra `vite preview` (CSP de producción con el origen de la API) y la API local sobre PGlite: portada, token, lista (un nombre con HTML se pinta como texto), grafo, entrar en un nodo y "atrás", recarga (pide el token otra vez) y ruta inexistente. Consola sin mensajes ni violaciones de CSP, temas claro y oscuro, 800 px; el token no aparece en el DOM ni en el almacenamiento. Un `VITE_API_ORIGIN` inválido hace fallar el build.
- `pnpm check` en verde: 392 tests en el analizador, 34 en el contrato, 212 en la web y 92 en la API. Bundle principal: 589 KB (antes 507). Ejemplo de la web regenerado (TanStack Router).
- **Estado al cerrar:** 6.0–6.4 hechas (la 6.4 en la rama `feat/web-api`); contrato 0.4.0; producción en `v0.3.0`; siguiente ADR, 035.
- **Pendiente:**
  - PR de esta rama;
  - aplicar el check obligatorio "API contra Postgres" (prompt para el Claude con navegador);
  - 6.5 deploy de la API con Neon (elegir PaaS); entonces se fijan `VITE_API_ORIGIN` y `CORS_ORIGINS` de `dev` y producción;
  - el bundle principal crece: partirlo pasa a ser más útil;
  - analizador: claves compuestas de `foreignKey()` de Drizzle;
  - lo pendiente de entradas anteriores (layout de vistas grandes, opcionales, tests sensibles a la carga).

---

## 2026-12-17 · Fase 6 · Tarea 6.3: `infra-map push`

- **PR #44 (endpoints y tokens)** fusionado con squash (`807657e`): checks en verde (incluido `api-postgres`: 78 tests contra Postgres 17), `CLEAN` y sin alertas de CodeQL. CI y CodeQL de `main` en verde.
- Diseño C1–C10 aprobado el 2026-12-17 (nota de B11 en el [ADR-033](decisiones/033-api-endpoints-tokens.md)).
- **`infra-map push <archivo|->`** (`src/core/push/`):
  - token solo desde `INFRA_MAP_TOKEN`; URL, workspace y proyecto por opción o entorno, validados con formatos estrictos;
  - https salvo localhost, sin redirecciones, plazo de 30 s y respuesta de 64 KiB como máximo;
  - valida el grafo antes de subirlo; solo muestra el id, el código de error y el número de `issues`;
  - salida 0/1/2/3 (429 cuenta como reintentable, 3).
- `validate` comparte la lectura con límite y también acepta `-`.
- **Tests:** 39 nuevos (destino, subida contra un servidor `node:http` local y CLI de extremo a extremo). Comprobado a mano contra la API real con PGlite: 201, 200 duplicado y 404 con un proyecto ajeno.
- **CI:** el `beforeAll` de `v1.test.ts` (PGlite y migraciones) pasó de 10 s en la CI al correr a la vez que el analizador; `hookTimeout` de la API sube a 30 s.
- `pnpm check` en verde: 392 tests en el analizador, 34 en el contrato, 134 en la web y 78 en la API. El ejemplo de la web no cambia.
- **Estado al cerrar:** 6.0–6.3 hechas (la 6.3 en la rama `feat/cli-push`); contrato 0.4.0; producción en `v0.3.0`; siguiente ADR, 034.
- **Pendiente:**
  - PR de esta rama;
  - decidir si `api-postgres` pasa a ser un check obligatorio de `main` (ajuste en GitHub con un Claude con navegador, con permiso);
  - 6.4 la web lee de la API (TanStack Router) y 6.5 deploy con Neon (elegir PaaS);
  - analizador: claves compuestas de `foreignKey()` de Drizzle;
  - lo pendiente de entradas anteriores (layout de vistas grandes, opcionales, tests sensibles a la carga).

---

## 2026-12-17 · Fase 6 · Tarea 6.2: endpoints y tokens por workspace

- **PR #43 (API base y modelo de datos)** fusionado con squash (`220b4a6`): checks en verde, `CLEAN` y sin alertas de CodeQL en `/head` ni en `/merge`. CI de `main` y deploy de `dev` en verde.
- Diseño B1–B13 aprobado el 2026-12-17 ([ADR-033](decisiones/033-api-endpoints-tokens.md)).
- **Tokens** `im_…` por workspace (tabla `api_token`, migración `0001_tokens`): solo su SHA-256 en la base, caducidad obligatoria, revocación y permisos `read`/`write`. Se crean con `admin bootstrap | token | revoke`.
- **Rutas** `/v1/workspaces/:workspaceId/…`:
  - crear, listar y leer proyectos;
  - subir un `graph.json`, validado con el contrato, deduplicado por SHA-256 y con los repositorios de `analysis.sources`;
  - listar análisis y leer el último grafo o uno concreto, con `ETag`.
- **Seguridad:**
  - un recurso de otro workspace responde 404;
  - la autenticación va antes de leer el cuerpo;
  - cuotas de 50 proyectos y 200 análisis, con bloqueo `FOR UPDATE`;
  - límite de 60 escrituras y 600 lecturas por minuto y por IP;
  - errores como código estable (`invalid_graph` con `issues`).
- **OpenAPI** generado en `docs/api/openapi.json` (test de que está al día) y [guía de la API](guias/api.md).
- **CI:** job `api-postgres` con `postgres:17-alpine` fijado por digest y los mismos tests que con PGlite.
- **Cambios respecto a lo aprobado** (en el ADR-033): límite por IP y no por token; la lista de análisis usa `?limit=` sin cursor; `admin` también tiene `token` y `revoke`; repositorios de hasta 200 caracteres; `no-async-endpoint-handlers` desactivada en `apps/api`.
- Comprobado a mano el build:
  - `/health` responde;
  - sin base, la API responde `internal_server_error` sin citar la URL;
  - los errores del comando `admin` no citan valores.

  Docker no estaba arrancado: los tests contra Postgres real corren solo en la CI.

- `pnpm check` en verde: 353 tests en el analizador, 34 en el contrato, 134 en la web y 78 en la API. Ejemplo de la web regenerado (tabla `api_token` y arista `api → graph-schema`).
- **Estado al cerrar:** 6.0–6.2 hechas (la 6.2 en la rama `feat/api-endpoints`); contrato 0.4.0 sin cambios; producción en `v0.3.0`; el siguiente ADR es el 034.
- **Pendiente:**
  - PR de esta rama; tras fusionarlo, decidir si `api-postgres` pasa a ser un check obligatorio de `main` (ajuste en GitHub, con permiso);
  - 6.3 `infra-map push` (B11), 6.4 la web lee de la API y 6.5 deploy con Neon (elegir PaaS);
  - analizador: claves compuestas de `foreignKey()` de Drizzle;
  - lo pendiente de entradas anteriores (layout de vistas grandes, opcionales, tests sensibles a la carga).

---

## 2026-12-16 · Fase 6 · Tareas 6.0 y 6.1: API base y modelo de datos

- Diseño A1–A14 aprobado el 2026-12-16 ([ADR-032](decisiones/032-api-base-modelo-datos.md)).
- **`apps/api`** (Fastify 5, tsdown):
  - `GET /health` responde `{"status":"ok"}` sin consultar la base;
  - configuración (`HOST`, `PORT`, `LOG_LEVEL`) validada al arrancar, con errores que no citan valores;
  - cuerpo de 1 MiB como máximo, timeouts, `trustProxy` desactivado, cabeceras sensibles ocultas en los logs;
  - los errores solo devuelven un código por estado (`not_found`, `bad_request`, `payload_too_large`, `internal_server_error`).
- **Modelo de datos** (Drizzle y `pg`, migración `0000_inicial`):
  - `app_user`, `workspace` (con `owner_id`), `project`, `repository` y `analysis_run` (grafo en JSONB, versión, tamaño y SHA-256 con `CHECK`);
  - `repository` y `analysis_run` apuntan al proyecto con `(workspace_id, project_id)`: no pueden colgar de otro workspace;
  - `node`, `edge` y `finding` se derivarán cuando haga falta; RLS llegará con la autenticación;
  - `db:migrate` es un comando aparte; la API nunca migra al arrancar.
- **Tests:** 35 en la API (configuración, app con `inject` y esquema con PGlite sobre las migraciones reales).
- **Cambios respecto a lo aprobado** (en el ADR-032): `esbuild`, que llega con drizzle-kit, queda bloqueado en `allowBuilds`, y un override `esbuild@<=0.24.2` → `^0.25.0` corrige un aviso moderado de su servidor de desarrollo (drizzle-kit no lo usa).
- **Ejemplo de la web** regenerado: el análisis de este repo ya incluye `apps/api` (Fastify, Drizzle, Postgres) y sus cinco tablas. La lente de datos no detecta las claves compuestas de `foreignKey()` de Drizzle.
- Comprobado a mano: `dist/server.mjs` responde `/health` y 404, y cierra limpio con `SIGTERM`; `PORT=abc` y una `DATABASE_URL` sin servidor fallan sin citar valores.
- `pnpm check` en verde: 353 tests en el analizador, 34 en el contrato, 134 en la web y 35 en la API. Dos tests fallaron una vez con la carga de `pnpm check` y pasaron aislados y en las dos pasadas siguientes: el del timeout de `infra-map-yaml` y el del ejemplo de la web (`web-example.test.ts`); a vigilar.
- **Estado al cerrar:** 6.0 y 6.1 hechas en la rama `feat/api-base`; contrato 0.4.0 sin cambios; producción en `v0.3.0`; el siguiente ADR es el 033.
- **Pendiente:**
  - PR de esta rama;
  - 6.2: ADR-033 de endpoints (identidad de quien llama sin decidir la autenticación definitiva, límite de los grafos, OpenAPI, Postgres como servicio en la CI);
  - analizador: claves compuestas de `foreignKey()` de Drizzle en la lente de datos;
  - lo pendiente de la entrada anterior (layout de vistas grandes, opcionales, test de 100 ms).

---

## 2026-12-16 · Release `v0.3.0` en producción

- Pasos R1–R7 aprobados el 2026-12-16: `v0.3.0` (versión menor por las lentes de datos y despliegue; los `package.json` siguen en `0.0.0`).
- **Antes del tag**, `dev` comprobado con `curl` y Chrome headless por CDP:
  - CSP de producción y `X-Robots-Tag: noindex`;
  - Nova Store y el ejemplo de infra-map con "Todo" y las cuatro lentes, en claro, en oscuro y a 800 px; `?lente=` se conserva; la lente de despliegue resalta la arista `Deploy` a Cloudflare;
  - sin errores ni violaciones de CSP (solo el 404 del favicon).
- **Tag `v0.3.0`** sobre `9c5b38b`. CI del tag en verde; deploy de producción aprobado a mano en el Environment `production`, en verde a la primera.
- **Producción** comprobada igual que `dev`: mismo bundle (`index-CdbEtfHm.js`), con la CSP y sin `noindex`. Como en la `v0.2.0`, la primera pasada midió dos vistas antes de acabar el layout (0 nodos); con 10 s de espera, todas correctas.
- **Release** `v0.3.0` en GitHub con `--generate-notes` (PRs #39–#41).
- **Estado al cerrar:** fases 0–5 completas; contrato 0.4.0; producción en `v0.3.0`; el siguiente ADR es el 032.
- **Pendiente:**
  - fase 6 (API y base de datos): empezar por su ADR (032); autenticación, cola, GitHub App y LLM siguen diferidas;
  - vigilar el layout de vistas grandes (saleor: 100 tablas y 195 aristas en una vista);
  - opcional: filtrar valores de ejemplo en URLs con credenciales; seguir constantes y variables de entorno en la lente de comunicación; script de Chrome que entre por niveles y espere al layout en lugar de un plazo fijo;
  - favicon, quitar los source maps del deploy y partir el bundle (507 KB);
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-16 · PR #41 (lente de datos) fusionado

- **PR #41** fusionado con squash (`9c5b38b`): checks en verde, estado `CLEAN` y sin alertas de CodeQL en `/head` ni en `/merge`. CI de `main` y deploy de `dev` en verde.
- **Estado al cerrar:** fases 0–5 completas en `main`; contrato 0.4.0; producción en `v0.2.0`; el siguiente ADR es el 032.
- **Pendiente:** publicar `v0.3.0` (cuatro lentes y selector); después, la fase 6 empezando por su ADR (032).

---

## 2026-12-16 · Fase 5 · Tarea 5.5 (2/2): lente de datos y cierre de la fase 5

- **PR #40 (despliegue)** fusionado con squash (`851486a`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`. `dev` se redesplegó en verde.
- **Analizador** (`lens/data/`, con el AST y sin dependencias nuevas), [ADR-031](decisiones/031-lentes-datos-despliegue.md) E6–E7:
  - ORM desde las dependencias (Django ORM, SQLAlchemy, SQLModel, Drizzle, Prisma, TypeORM…);
  - migraciones contadas por ruta (Django, Alembic, Prisma y Drizzle) y un aviso por contenedor con las que usan `RunSQL`;
  - tablas: modelos de Django (en `models.py` o `models/`, con herencia y bases conocidas de librerías), SQLAlchemy y SQLModel (`__tablename__`, `table=True`) y `pgTable` de Drizzle, como nodos `table` dentro del contenedor (como mucho 150);
  - aristas `fk` desde `ForeignKey`, `OneToOneField`, `ManyToManyField`, `ParentalKey`, `foreign_key=`, `relationship` y `.references()`, solo sin ambigüedad (como mucho 1000);
  - aviso por una app de Django con modelos y sin `migrations/`; Prisma (`schema.prisma`) solo se cuenta.
- `scanCode` acepta `shouldParse`: la lente solo parsea lo que puede declarar modelos (nunca las 1400 migraciones de saleor).
- **Cambios respecto a lo aprobado** (en el ADR-031): migraciones solo contadas; modelos de Django solo en el módulo `models` (la herencia por nombre convertía en modelos los tipos de GraphQL de saleor) y con bases de librerías (bakerydemo pasa de 6 a 23 modelos); `RunSQL` agrupado; un hallazgo `ok` por tabla para que no se atenúe; sin aristas a sí mismo.
- **Fixtures:** migraciones como `presence`, `schema.prisma` entero y el Python de modelos como esqueleto (`modelSkeleton`): saleor queda en 397 KiB en lugar de más de 900. Las cinco, idénticas al repo completo. Nota en el [ADR-018](decisiones/018-fixtures-repos-reales.md).
- **Repos reales:** Drizzle en create-t3-turbo (5 tablas), SQLModel y Alembic en full-stack-fastapi-template, 23 modelos de Wagtail y Django en bakerydemo y 100 modelos con 195 relaciones en saleor.
- **Comprobación:** bakerydemo generado por la CLI en Chrome headless (`vite preview` con la CSP de producción), lente de datos en claro, oscuro y 800 px, sin errores ni violaciones de CSP; la arista `depends_on` hacia la base de datos se resalta. El script no consiguió entrar al nivel 3 con clics simulados (React Flow no los recibe), así que la vista de las tablas se comprobó con el servicio del worker: 23 tablas, 9 aristas `fk` y la ficha de cada modelo.
- `pnpm check` en verde: 353 tests en el analizador, 34 en el contrato y 134 en la web. Bundle principal: 507 KB.
- **Estado al cerrar:** fases 0–5 completas (la tabla del roadmap estaba desfasada en la 4 y la 5); contrato 0.4.0 sin cambios; producción en `v0.2.0`; el siguiente ADR es el 032.
- **Pendiente:**
  - PR de la lente de datos (este) y, tras fusionarlo, publicar `v0.3.0` con las cuatro lentes;
  - vigilar el layout de vistas grandes (saleor: 100 tablas en una vista);
  - fase 6 (API y base de datos): empezar por su ADR;
  - opcional: filtrar valores de ejemplo en URLs con credenciales; seguir constantes y variables de entorno en la lente de comunicación; script de Chrome que entre por niveles (los clics simulados no llegan a React Flow);
  - favicon, quitar los source maps del deploy y partir el bundle;
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-15 · Fase 5 · Tarea 5.5 (1/2): lente de despliegue

- Diseño de la 5.5 (E1–E9) aprobado el 2026-12-15 → [ADR-031](decisiones/031-lentes-datos-despliegue.md). Un ADR y dos PRs: este con la lente de despliegue y otro con la de datos (E1).
- **Analizador** (`lens/deployment/`, sin AST ni dependencias nuevas):
  - Dockerfiles: imagen base con el nombre del catálogo y etapas; avisos por `latest`, root, `ADD` con URL y `curl | sh` (E2);
  - workflows de GitHub Actions: jobs y disparadores; avisos por `pull_request_target`, falta de `permissions` y acciones de terceros sin fijar por SHA (E3);
  - destinos de un catálogo cerrado (acciones, comandos y archivos de plataforma): nodo `cloud:<slug>` en el nivel 1 y arista `deploy` desde la app de la carpeta de trabajo o el sistema (E4);
  - IaC contada: Terraform con sus proveedores, Helm, Kustomize, Kubernetes, Pulumi y Serverless (E5).
- El ensamblador deja en el nivel 1 los `cloud` sin padre (notas en los ADR-012, ADR-019 y ADR-028). `scan.ts` exporta `containers` y `ownerOf`.
- **Cambios respecto a lo aprobado** (en el ADR-031):
  - `pull_request_target` es `error` solo si hace checkout; sin checkout, `warn`. En full-stack-fastapi-template salían 4 `error` en workflows que solo etiquetan;
  - los archivos de plataforma (`wrangler.toml`, `fly.toml`, `heroku.yml`…) también cuentan como destino;
  - publicar una imagen es un hallazgo, sin nodo.
- **Fixtures:** los Dockerfiles, workflows y `.tf` se guardan enteros y los archivos que cuentan por su ruta, siempre (nota en el ADR-018). Regeneradas e idénticas al repo completo.
- **Repos reales:** Heroku en bakerydemo, Dockerfiles como root en example-voting-app, `curl | sh` y acciones sin fijar en full-stack-fastapi-template; saleor, con todo fijado, sin avisos. Este repo: dos workflows sin avisos y `cloud:cloudflare`.
- **Chrome** (headless, `vite preview` con la CSP de producción): bakerydemo generado por la CLI y el ejemplo de infra-map con la lente de despliegue, en claro, en oscuro y a 800 px; arista `Deploy` al nodo de nube en el nivel 1. Sin errores ni violaciones de CSP (solo el 404 del favicon).
- `pnpm check` en verde: 348 tests en el analizador, 34 en el contrato y 134 en la web. Bundle principal: 507 KB.
- Roadmap: la 7.9 recoge lo que queda fuera (recursos de Terraform, GitLab CI, CircleCI, `schema.prisma` y el estado de las migraciones).
- **Pendiente:**
  - PR de la lente de despliegue (este) y, después, el de la lente de datos (E6–E7);
  - opcional: filtrar valores de ejemplo en URLs con credenciales; seguir constantes y variables de entorno en la lente de comunicación;
  - favicon, quitar los source maps del deploy y partir el bundle;
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-15 · Release `v0.2.0` en producción

- Pasos R1–R7 aprobados el 2026-12-15: `v0.2.0` (versión menor por las funciones nuevas de la fase 5; los `package.json` siguen en `0.0.0`).
- **Antes del tag**, `dev` comprobado con `curl` y Chrome headless por CDP:
  - CSP de producción y `X-Robots-Tag: noindex`;
  - Nova Store con cada lente, en claro, en oscuro y a 800 px; el ejemplo de infra-map con las lentes sin datos; `?lente=` desconocido cae a "Todo"; el clic en una lente actualiza la URL;
  - sin errores ni violaciones de CSP (solo el 404 del favicon).
- **Tag `v0.2.0`** sobre `fe81580`. CI del tag en verde (check, auditoría y gitleaks); deploy de producción aprobado a mano en el Environment `production`, en verde a la primera.
- **Producción** (https://infra-map.jorge-vidalbermudez.workers.dev) comprobada igual que `dev`: sirve el mismo bundle (`index-kfLKP8ev.js`), con la CSP y sin `noindex`. La primera pasada dio 0 nodos en la lente de datos porque se midió antes de acabar el layout; con más espera, igual que en `dev`.
- **Release** `v0.2.0` en GitHub con `--generate-notes`.
- La guía de deploy usa ahora `vX.Y.Z` en el ejemplo de publicar una versión.
- **Estado al cerrar:** fases 0–4 completas y 5.1–5.4 cerradas; contrato 0.4.0; producción en `v0.2.0`; el siguiente ADR es el 031.
- **Pendiente:**
  - 5.5: lentes de datos y despliegue (migraciones, Dockerfiles, workflows de CI);
  - opcional: filtrar valores de ejemplo en URLs con credenciales (falso positivo del ejemplo de infra-map);
  - opcional: seguir constantes y variables de entorno en la lente de comunicación;
  - mejoras pequeñas del visor: favicon, quitar los source maps del deploy, partir el bundle (507 KB);
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-15 · Fase 5 · Tarea 5.4: selector de lentes en la web

- Diseño de la 5.4 (W1–W8) aprobado el 2026-12-15 → [ADR-030](decisiones/030-selector-lentes.md).
- **Worker:**
  - `indexGraph` resume cada lente por nodo (peor severidad y alertas, con descendientes); cada `ViewNode` lleva `lenses` (W1);
  - `GraphInfo.lenses`: lentes con hallazgos o con aristas que resaltan;
  - `node(nodeId, lens)` filtra la ficha antes de recortarla, también los recuentos y el estado; `parseRequest` rechaza una lente que no es del contrato (W5).
- **Hilo principal:** `graph/lenses.ts` (aristas por lente, `?lente=`, totales de la vista), sin hallazgos.
  - `toFlow` atenúa los nodos sin datos de la lente que no tocan una arista resaltada y deja tenues las demás aristas (W2);
  - el nodo muestra el estado y las alertas de la lente (W4);
  - selector en la cabecera con `aria-pressed`, alertas por lente y "–" en las lentes sin datos (W5–W6);
  - `?lente=` con `replaceState`; "atrás" mantiene la lente y corrige la URL (W3);
  - leyenda con "Relación de …" cuando hay una lente elegida.
- **Cambio respecto a lo aprobado:** con una lente, la pastilla del panel también da el estado de la lente; en Chrome seguía diciendo "Con falla" en comunicación. Recogido en W4 del ADR-030.
- **Chrome** (headless, CSP de producción): Nova Store con cada lente, en claro, en oscuro y a 800 px; el ejemplo de infra-map con las lentes sin datos; Tab llega al selector con contorno visible y Enter cambia la lente. Sin errores ni violaciones de CSP (el 404 del favicon sigue pendiente).
- `pnpm check` en verde: 331 tests en el analizador, 34 en el contrato y 134 en la web. Bundle principal: 507 KB.
- **PR #37 (5.4)** fusionado con squash (`1737c26`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`. El preview respondió con la CSP de producción y `noindex`.
- **Deploy de `dev`:** el primer intento falló en `wrangler deploy` con el código `10013` de Cloudflare ("unknown error", en `/workers/scripts/…/deployments`). Relanzar solo el job fallido lo publicó sin cambios; `dev` sirve el bundle nuevo. Si vuelve a pasar, relanzar el job (con permiso) antes de investigar.
- **Estado al cerrar:** fases 0–4 completas y 5.1–5.4 cerradas; contrato 0.4.0 (sin cambios); producción sigue en `v0.1.0`; el siguiente ADR es el 031.
- **Pendiente:**
  - publicar `v0.2.0` en producción con el visor nuevo, las dos lentes y el selector;
  - 5.5: lentes de datos y despliegue;
  - opcional: filtrar valores de ejemplo en URLs con credenciales (falso positivo del ejemplo de infra-map);
  - opcional: seguir constantes y variables de entorno para que la lente de comunicación encuentre URLs en repos reales;
  - mejoras pequeñas del visor: favicon, quitar los source maps del deploy, partir el bundle;
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-15 · Fase 5 · Tarea 5.3: lente de seguridad

- Diseño de la 5.3 (S1–S6) aprobado el 2026-12-15 → [ADR-029](decisiones/029-lente-seguridad.md). **S1:** las dependencias vulnerables pasan a la fase 7 (tarea 7.8, que antes necesita leer los lockfiles).
- **Analizador:**
  - `SECRET_SHAPES` con id, etiqueta y severidad; búsqueda línea a línea en el código y la configuración (`.env`, YAML, JSON, TOML, Dockerfile, workflows); el hallazgo nunca da el valor (S2);
  - 9 reglas de tokens con AST: almacenamiento web, cookies, JWT, TLS y cookies de Django (S3);
  - librerías de auth desde las dependencias que publican los detectores, con el catálogo y una lista propia (S4);
  - `scanCode` lee también texto; imports y literales en `lens/syntax.ts`, compartido con la lente de comunicación.
- **Cambios respecto a lo aprobado:**
  - las fixtures de repos reales vacían la línea de los secretos de severidad `error` en lugar de hacer fallar el script, porque bakerydemo tiene una clave de Google de demostración (nota en el [ADR-018](decisiones/018-fixtures-repos-reales.md));
  - un secreto dentro de un `.env` local es `warn`.
- **Repos reales:** `access_token` en `localStorage` y `.env` versionado en la plantilla de FastAPI, `jwt.decode` sin verificar en saleor, la clave de Google en bakerydemo y Better Auth en create-t3-turbo.
- **Falso positivo conocido:** el ejemplo de infra-map marca 3 `warn` por URLs de ejemplo en comentarios (`postgres://usuario:clave@db`).
- **Chrome** (headless, CSP de producción): hallazgos de seguridad en el panel y estado propagado, en claro, en oscuro y a 800 px; solo el 404 del favicon.
- `pnpm check` en verde: 331 tests en el analizador, 34 en el contrato y 114 en la web.
- **PR #35 (5.3)** fusionado con squash (`4e30ef2`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`. `dev` se redesplegó en verde.
- **Estado al cerrar:** fases 0–4 completas y 5.1–5.3 cerradas; contrato 0.4.0 (sin cambios); producción sigue en `v0.1.0`; el siguiente ADR es el 030.
- **Pendiente:**
  - 5.4: selector de lentes en la web;
  - opcional: filtrar valores de ejemplo en URLs con credenciales (el falso positivo de arriba);
  - opcional: seguir constantes y variables de entorno para que la lente de comunicación encuentre URLs en repos reales;
  - mejoras pequeñas del visor: favicon, quitar los source maps del deploy, partir el bundle;
  - publicar `v0.2.0` en producción con el visor nuevo y las dos lentes;
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms).

---

## 2026-12-15 · Fase 5 · Tarea 5.2: lente de comunicación

- **PR #32 (5.1)** fusionado con squash (`308217b`), con CI en verde y sin alertas de CodeQL.
- Diseño de la 5.2 (L1–L9) y dependencias aprobados el 2026-12-15 → [ADR-028](decisiones/028-lente-comunicacion.md).
- **Dependencias:** `web-tree-sitter` 0.27.3 y las gramáticas `tree-sitter-javascript` 0.25.0, `tree-sitter-typescript` 0.23.2 y `tree-sitter-python` 0.25.0, con sus scripts de instalación denegados en `allowBuilds`. Antes de escribir código se comprobó que 0.27.3 carga las cuatro gramáticas.
- **Contrato 0.4.0:** tipo de arista `http` para HTTP sin TLS.
- **Analizador:**
  - etapa de lentes tras los detectores, con los nodos ya ensamblados (L1); docker-compose publica sus servicios como alias de host;
  - adaptador de tree-sitter (`core/code/parser.ts`), con plazo por archivo y árboles liberados al terminar;
  - selección de archivos y límites propios (L3, L4); `readText` acepta un tope por lectura;
  - reglas como datos para `fetch`, axios (incluidas sus instancias), WebSocket, requests, httpx y aiohttp, resueltas por los imports del archivo (L5);
  - endpoints, URLs base y WebSockets como hallazgos `communication`; aristas a servicios de compose y a nodos `external:<host>` (L6).
- **Cambios respecto a lo aprobado:**
  - un `external` o un `actor` sin `parentId` va al nivel 1, junto al sistema (C4, como en el ejemplo del contrato). Antes, Stripe salía _dentro_ del sistema. También afecta al override (notas en los ADR-012 y ADR-019);
  - también se saltan las carpetas ocultas: en saleor, los 6 hallazgos venían de los casos de prueba de `.semgrep/`.
- **Repos reales:** la lente no encuentra nada en los 5, porque allí las URLs llegan por variables o configuración (`fetch(this.url)`, `import.meta.env.VITE_API_URL`) y las reglas solo leen literales. Los snapshots solo cambian en `schemaVersion`. Documentado como límite conocido en el ADR-028.
- **Web:** la arista `http` se pinta con el color de atención y la leyenda dice "HTTP sin TLS".
- **Chrome** (headless, CSP de producción), con un grafo de prueba generado por la CLI compilada: nivel 1 con el sistema y tres externos, nivel 2 con las aristas `http`, `https` y `websocket` y el panel con los hallazgos de comunicación. Sin errores ni violaciones de CSP, en claro, en oscuro y a 800 px.
- `pnpm check` en verde: 322 tests en el analizador, 34 en el contrato y 114 en la web.
- **PR #33 (5.2)** fusionado con squash (`878cc9f`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`. El preview del PR respondió con la CSP de producción y `noindex`; `dev` se redesplegó en verde.
- **Estado al cerrar:** fases 0–4 completas y 5.1–5.2 cerradas; contrato 0.4.0; producción sigue en `v0.1.0`; el siguiente ADR es el 029.
- **Pendiente:**
  - 5.3: lente de seguridad (incluye decidir la base de avisos de dependencias vulnerables);
  - opcional: seguir constantes y variables de entorno para que la lente encuentre URLs en repos reales;
  - mejoras pequeñas del visor: favicon, quitar los source maps del deploy, partir el bundle;
  - publicar `v0.2.0` en producción con el visor nuevo;
  - vigilar el test "corta por tiempo…" de `analyze.test.ts` (plazo de 100 ms): falló una vez bajo carga y no se ha podido reproducir.

---

## 2026-12-15 · Fase 5 · `CLAUDE.md` y tarea 5.1 (cómo se analiza el código)

- **PR #31:** `CLAUDE.md` en la raíz con las reglas y el contexto del proyecto, que Claude Code carga en cada sesión. El estado sigue en esta bitácora. Fusionado con squash (`976ee04`).
- El PR #29 (CodeQL 4.39.6), pendiente en la entrada anterior, ya estaba fusionado (`0228cbd`).
- **Tarea 5.1** (opciones C1–C5 aprobadas el 2026-12-15 → [ADR-027](decisiones/027-analisis-de-codigo.md)):
  - AST con `web-tree-sitter` y gramáticas en WASM: sin scripts de instalación ni binarios nativos, detrás de un adaptador propio (C1);
  - el LLM queda fuera del analizador hasta su ADR en la 7.1 (C2);
  - reglas como consultas de tree-sitter, una por `ruleId` (C3); JS, TS, TSX y Python (C4); la configuración (Dockerfiles, workflows, migraciones) se lee con su propio formato (C5);
  - presupuesto propio para el código, corte por archivo y URLs sin credenciales ni query string. Las dependencias vulnerables se deciden en la 5.3.
- Sin dependencias nuevas: entran con la 5.2.
- **Pendiente:**
  - 5.2: lente de comunicación, empezando por su diseño (dependencias exactas, límites, primeras reglas, fixtures);
  - mejoras pequeñas del visor: favicon, quitar los source maps del deploy, partir el bundle de 503 KB.

---

## 2026-12-14 · Mantenimiento · Dependabot y cierre de la sesión

- **Dependabot:**
  - #26 (`typebox` 1.4.9) y #27 (8 herramientas de desarrollo: `tsdown`, `jsdom`, `vite`, `@types/node`, `lefthook`, `oxfmt`, `oxlint`, `turbo`) rebasados y fusionados con squash, con CI en verde y sin alertas de CodeQL. `dev` se redesplegó en verde tras cada uno;
  - #24 y #25 cerrados: subían `init` y `analyze` de CodeQL por separado y CodeQL exige la misma versión en los dos. Los sustituye el PR #29, que los sube juntos a v4.39.6 y crea el grupo `codeql-action` en Dependabot;
  - #19 y #20 los había sustituido antes el propio Dependabot.
- **CI:** el job de deploy tiene nombre fijo (#29); al omitirse, GitHub mostraba la expresión sin evaluar.
- **Estado al cerrar:** fase 4 completa; visor en `dev` y en producción (`v0.1.0`); 296 tests en el analizador, 34 en el contrato y 114 en la web.
- **Pendiente:**
  - fusionar el PR #29 (CodeQL 4.39.6);
  - 5.1: ADR de cómo se analiza el código (AST, heurísticas, LLM). Es una decisión diferida: preparar opciones y que decida el usuario;
  - mejoras pequeñas del visor: favicon (único 404), quitar los source maps del deploy, partir el bundle de 503 KB.

---

## 2026-12-14 · Fase 4 · Tareas 4.5 (barra lateral) y 4.6 (deploy)

- **PR #18 (contrato 0.3.0)** y **PR #21 (4.4)** fusionados con squash (`627d784`, `8d0fa17`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`.
- Diseño de la 4.5 (B1–B7) aprobado el 2026-12-14 → [ADR-025](decisiones/025-visor-barra-lateral.md). Sin dependencias nuevas.
- **Web:**
  - columna izquierda con el proyecto abierto y sus nodos por tipo; la lista de proyectos queda para la fase 6 (B1);
  - repos de `analysis.sources` con `ref @ commit`, nodos ubicados y enlace por `safeUrl` (B2);
  - stack global agrupado por nombre y ordenado por uso, 24 visibles y "+N" (B3);
  - calculado en el worker al cargar, con tope de 500 tecnologías (B4).
- **Cambio respecto a lo aprobado (B5):** en pantallas estrechas se usa un botón con `aria-expanded` en lugar de un `<details>`, que no se puede abrir solo con CSS desde `lg`.
- **Chrome** (headless, CSP de producción): sin violaciones ni errores, en claro, en oscuro y a 800 px. El único 404 es el `favicon.ico` que pide Chrome por su cuenta.
- Bundle principal: de 500 a 503 KB (165 KB con gzip).
- `pnpm check` en verde: 296 tests en el analizador, 34 en el contrato y 114 en la web.
- **PR #22 (4.5)** fusionado con squash (`249a0c2`), con CI en verde y sin alertas de CodeQL.
- **Tarea 4.6** (diseño E1–E7 aprobado el 2026-12-14 → [ADR-026](decisiones/026-deploy-visor.md), [guía](guias/deploy.md)):
  - Cloudflare Workers con assets estáticos en lugar de Pages, que Cloudflare ya no recomienda para proyectos nuevos (nota en el [ADR-006](decisiones/006-nube-hosting.md));
  - job `deploy` en `ci.yml` tras la CI en verde: despliega el artefacto de `check` sin construir ni ejecutar código; previews solo para ramas de este repo, nunca forks ni Dependabot;
  - GitHub Environments creados: `dev` (solo `main`) y `production` (solo tags `v*`, con aprobación);
  - wrangler 4.173.1 con lockfile propio en `.github/deploy/`, sin scripts de instalación; Dependabot vigila la carpeta;
  - `noindex` fuera de producción, añadido al `_headers` en el deploy;
  - comprobado en local con `wrangler deploy --dry-run` y `wrangler dev`: CSP, cabeceras, `noindex` y 404.
- **Cambios respecto a lo aprobado:** los previews necesitan un Environment `preview` propio, porque `dev` solo acepta `main` (nota en el [ADR-020](decisiones/020-entornos-despliegue.md)); el `noindex` se añade en el deploy y no en el build.
- **PR #23 (4.6)** fusionado con squash (`7855044`). Environment `preview` creado; tokens de Cloudflare (uno por entorno, solo _Workers Scripts: Edit_, caducan el 14-jun-2027) y secretos configurados por el dueño de la cuenta.
- **Primer deploy de `dev`:** falló con `Invalid access token [code: 9109]` porque el token aún no era válido: su inicio (`not_before`) quedó un minuto después del deploy. Relanzado el job, en verde.
- **`dev` publicado** en https://infra-map-dev.jorge-vidalbermudez.workers.dev, comprobado con `curl` y Chrome headless:
  - CSP y resto de cabeceras de `_headers`, `X-Robots-Tag: noindex` y 404 en rutas desconocidas;
  - carga del ejemplo, barra lateral, panel, entrada al nivel 2 y enlace directo `?ejemplo=infra-map`, sin errores ni violaciones de CSP (solo el 404 de `favicon.ico`).
- **Release `v0.1.0`:** tag sobre `7855044`, deploy de producción aprobado a mano y publicado en https://infra-map.jorge-vidalbermudez.workers.dev. Comprobado igual que `dev`, sin `noindex`. Release en GitHub con `--generate-notes`.
- **Pendiente:**
  - primer preview real en el próximo PR que toque la web;
  - revisar los PR de Dependabot #19 y #20.

---

## 2026-12-11 · Fase 4 · Contrato 0.3.0 y tarea 4.4: panel de detalle

- **PR #17 (4.3)** fusionado con squash (`bdb88df`), con CI en verde y sin alertas de CodeQL en `/head` ni en `/merge`.
- **Contrato 0.3.0** (PR #18), aprobado el 2026-12-11:
  - el id `root` queda reservado para la vista raíz. `validateGraph` lo rechaza y el ensamblador lo descarta, también desde el `.infra-map.yaml`;
  - es un límite más estricto, y en `0.x` eso sube la versión menor (nota en el [ADR-011](decisiones/011-diseno-contrato-graph.md));
  - regenerados los ejemplos y las instantáneas de los repos reales: solo cambia `schemaVersion`.
- Diseño de la 4.4 (D1–D7) aprobado el 2026-12-11 → [ADR-024](decisiones/024-visor-panel-detalle.md). Sin dependencias nuevas.
- **Web:**
  - panel a la derecha con el nodo seleccionado o el de la vista (D1);
  - un clic en un nodo sin hijos o ref lo selecciona; todos los nodos son botones; al subir queda seleccionado el nodo del que se venía (D2);
  - ficha calculada en el worker (`node(id)`): hallazgos propios por lente, como mucho 200, y recuento de los internos (D3);
  - enlaces solo por `safeUrl`; la ubicación del código, como texto (D4);
  - `&nodo=<id>` en la URL con `replaceState`, validado y descartado si no está en la vista (D5).
- **Chrome** (headless, CSP de producción): sin violaciones ni errores, en claro, en oscuro y a 800 px. A 800 px la leyenda se montaba sobre el panel; corregido limitando la altura de la fila solo desde `lg`.
- Bundle principal: de 492 a 500 KB (165 KB con gzip).
- `pnpm check` en verde: 296 tests en el analizador, 34 en el contrato y 103 en la web.
- **Pendiente:**
  - fusionar el PR #18 y abrir el PR de la 4.4 (hecho el 2026-12-14);
  - 4.5: barra lateral (proyecto, repos, stack detectado) (hecho el 2026-12-14);
  - 4.6: deploy con los entornos del [ADR-020](decisiones/020-entornos-despliegue.md).

---

## 2026-12-11 · Fase 4 · Tarea 4.3: zoom por niveles

- **PR #16 (lienzo, 4.2)** fusionado con squash (`56892ad`), con CI en verde. CodeQL marcó `js/missing-origin-check` solo en `refs/pull/16/merge`, no en `/head`; se corrigió antes de fusionar. Desde entonces se consultan las dos refs.
- Diseño de la 4.3 (N1–N8) aprobado el 2026-12-11 → [ADR-023](decisiones/023-visor-zoom-niveles.md). Sin dependencias nuevas.
- **Web:**
  - se entra en cualquier nodo con hijos, del nivel 1 al 4; nunca en un ref (N1);
  - breadcrumb con la ruta que calcula el worker (`trail`); al subir, el foco vuelve al nodo del que se venía (N2);
  - Esc sube un nivel, salvo en un campo de texto o con un diálogo abierto (N3);
  - `?ejemplo=…&vista=…` con la History API; "atrás" navega, también con un archivo gracias a `history.state` (N4);
  - transición con Web Animations desde el nodo (230/300 ms), sin animación con `prefers-reduced-motion` (N5);
  - caché de vistas en el worker, vaciada al cargar otro grafo (N6); `fitView` en cada vista (N7); estado en `useState` (N8).
- **Seguridad (ADR-009):** la URL y `history.state` se validan. `ejemplo` solo si está en `EXAMPLES`; `vista` con `ID_PATTERN` y 200 caracteres como mucho, y si no existe, `root` con la URL corregida. El worker valida también el `viewId` de cada mensaje. Tests con parámetros hostiles (rutas, URLs, `__proto__`, HTML, `javascript:`, ids largos o inexistentes).
- **Contrato:** `ID_PATTERN` e `ID_MAX_LENGTH` pasan a `constants.ts`, sin cambio de versión.
- **Hallazgos al comprobarlo en Chrome** (headless, CSP de producción con `vite preview`):
  - sin violaciones de CSP ni errores, en claro y en oscuro; la animación corre;
  - `fitView` no dejaba margen desde la 4.2: en React Flow 13 un `padding` numérico son píxeles. Pasa a `"10%"` (nota en el [ADR-022](decisiones/022-visor-lienzo-worker.md));
  - una navegación en plena llegada dejaba la animación anterior corriendo; ahora se cancela.
- **TanStack Router pasa a la fase 6** (6.4), con nota en el [ADR-021](decisiones/021-visor-carga-ejemplos.md) y el [ADR-002](decisiones/002-frontend.md).
- Bundle principal: de 485 a 492 KB (162 KB con gzip).
- `pnpm check` en verde: 295 tests en el analizador, 33 en el contrato y 83 en la web.
- **Pendiente:**
  - PR de la 4.3;
  - contrato: reservar el id `root`, que choca con la vista raíz (cambio menor, por aprobar);
  - 4.4: panel de detalle, con los datos del nodo pedidos al worker.

---

## 2026-12-11 · Fase 4 · Tarea 4.2: lienzo con React Flow y ELK (niveles 1 y 2)

- Diseño aprobado (L0–L11) → [ADR-022](decisiones/022-visor-lienzo-worker.md).
- **PR #15 (dependencias)** fusionado con squash (`513b847`), con CI en verde y sin alertas de CodeQL:
  - `@xyflow/react` 13.1.0 (MIT) y `elkjs` `^0.12.2` (EPL-2.0; la 0.13.0 está deprecada);
  - ambos con provenance, sin scripts de instalación, `eval` ni `new Function`; `pnpm audit` limpio.
- **Web:**
  - el Web Worker es el dueño del grafo: lee, valida, indexa y calcula vistas con ELK. Al hilo principal solo llegan la cabecera y la vista;
  - vistas según `contrato-graph.md` (aristas implícitas, refs y estado agregado). Las de Nova Store coinciden con el mock;
  - `graph-view/` con React Flow; oxlint prohíbe `@xyflow/*` fuera de esa carpeta;
  - se entra en un nodo de nivel 1 y se sube con un botón; el resto de la navegación es de la 4.3;
  - tokens del mock en variables CSS, claro/oscuro según el sistema, fuentes del sistema;
  - `GraphSummary` eliminado; `summarize` solo con recuentos.
- **Cambio sobre lo aprobado (L7), documentado en el ADR-022:** las curvas bezier daban vueltas con las posiciones del contrato. Las aristas son rectas entre bordes, como el mock, y las parejas ida/vuelta van en paralelo.
- **Contrato:** constantes en `constants.ts` (`@infra-map/graph-schema/constants`), sin cambio de versión. Así el hilo principal no carga TypeBox (bundle de 542 a 484 KB).
- **Licencia de ELK:** `public/licenses/`, con un test que la compara con la del paquete.
- **CSP sin cambios.** `vite preview` sirve `_headers`. Comprobado en Chrome (headless, por CDP) con la CSP de producción: el worker carga, sin violaciones ni errores, en claro y en oscuro.
- **Medidas:** ELK coloca 500 nodos en ~90 ms y 1 000 en ~155 ms.
- **PR #16:** CodeQL marcó `js/missing-origin-check` en el worker. Corregido con comprobación de origen y validación de la forma del mensaje (nota en el ADR-022). La alerta estaba en `refs/pull/16/merge`, no en `/head`: hay que consultar las dos refs.
- `pnpm check` en verde: 295 tests en el analizador, 33 en el contrato y 48 en la web.
- **Pendiente:**
  - PR de la 4.2;
  - 4.3: zoom por niveles (clic, breadcrumb, "subir", Esc), con TanStack Router y nivel en la URL.

---

## 2026-12-11 · Fase 4 · Tarea 4.1: cargar y validar un `graph.json`

- PR #13 (cierre de la fase 3 y ADR-020) fusionado con squash (`2a64175`).
- Diseño de la 4.1 aprobado (W1–W5) → [ADR-021](decisiones/021-visor-carga-ejemplos.md):
  - carga + resumen provisional;
  - archivo o ejemplos, sin URL;
  - ejemplos: Nova Store + el grafo de este repo;
  - dependencias en la tarea que las usa;
  - validación en el hilo principal, midiendo.
- **Web:**
  - `GraphLoader`, `ValidationErrors` y `GraphSummary` (provisional);
  - los ejemplos se cargan bajo demanda;
  - una carga nueva descarta la anterior;
  - 14 tests, entre ellos uno con HTML inyectado en el grafo que comprueba que se pinta como texto.
- **Hallazgo (corregido en el contrato):** `parseGraphJson` devolvía el mensaje de `JSON.parse`, que cita un trozo del archivo. Ahora solo da la línea y la columna.
- **Repo:**
  - `.infra-map.yaml` en la raíz con nombres y descripciones; es el primer uso real del override;
  - script `web-example`, con un test que avisa si el ejemplo queda desfasado (solo compara la estructura).
- **W5 medido:**

  | Nodos  | Tamaño | Validación |
  | ------ | ------ | ---------- |
  | 1 000  | 0,5 MB | 40 ms      |
  | 10 000 | 4,6 MB | 274 ms     |
  | 50 000 | 23 MB  | 1,3 s      |

  En la 4.2, la validación pasa a un Web Worker junto con ELK.

- `pnpm check` en verde: 295 tests en el analizador, 33 en el contrato y 14 en la web.
- **Pendiente:**
  - PR de la 4.1;
  - 4.2: lienzo con React Flow + ELK. Primero, propuesta de diseño y PR de dependencias aparte.

---

## 2026-12-11 · Fase 3 · Tarea 3.8: revisión del hito y cierre de la fase 3

- PRs fusionados con squash, todos con CI en verde y sin alertas de CodeQL:
  - **#11** (3.6, `.infra-map.yaml`), `3c98fad`;
  - **#12** (P1–P3 de la 3.8), `a4f3e93`.
- **P1–P3 aprobados e implementados** (notas en [ADR-014](decisiones/014-detector-package-json.md), [ADR-016](decisiones/016-detector-docker-compose.md) y [ADR-017](decisiones/017-detector-python.md)):
  - **P1:** `isSafeName` en los nombres de npm, de PyPI y de los servicios de compose. Ampliado a compose porque su formato admitía un `ghp_…` que llegaba al id del nodo.
  - **P2–P3:** no se copia la versión de un cliente o driver de un servicio remoto (`SERVICE_TYPES`). Cambian 3 snapshots: Postgres en voting-app, Vercel Postgres en create-t3-turbo y Elasticsearch en bakerydemo.
- **P4 (commit y ref de `.git/`) pasa al backlog** como tarea 7.7, con el diseño aprobado. Motivos: en el SaaS llegarán de la API de GitHub, y no compensa añadir ahora una lectura de disco nueva ([ADR-012](decisiones/012-pipeline-analizador.md), nota).
- **Entornos:** el usuario eligió la opción C → [ADR-020](decisiones/020-entornos-despliegue.md):
  - preview por PR;
  - `dev` automático desde `main`;
  - producción por tag `v*` con aprobación manual;
  - se monta en la 4.6.

### Conclusiones del hito: ¿el grafo sirve?

**Sí, para el nivel 2 (contenedores y topología).** Se sigue con la fase 4 sin cambiar de enfoque.

| Repo                        | Nodos | Aristas | Valoración                                                               |
| --------------------------- | ----- | ------- | ------------------------------------------------------------------------ |
| create-t3-turbo             | 9     | 13      | Muy útil: apps, paquetes e imports internos; herramientas en el sistema  |
| example-voting-app          | 7     | 5       | Útil: topología de compose correcta; el worker .NET sale sin tecnologías |
| full-stack-fastapi-template | 8     | 4       | Útil: backend, frontend, BD y proxy; `playwright` fusionado con frontend |
| bakerydemo                  | 4     | 2       | Correcto pero pobre: un monolito Django es un solo nodo                  |
| saleor                      | 2     | 0       | Pobre: monolito sin compose; solo el stack                               |

**Huecos**, y qué fase los cubre:

- **Monolitos, nivel 3:** fase 5. Antes hay que tomar la decisión diferida de AST frente a heurísticas (5.1).
- **Relaciones que solo están en el código o en variables de entorno:** lente de comunicación (5.2).
- **Lenguajes sin detector (.NET, Go, Java) e imágenes fuera del catálogo (`mailpit`):** detectores nuevos cuando un repo real los pida.
- **Servicios externos (Stripe, S3…):** de momento, con `.infra-map.yaml`. Después, con la lente de comunicación.
- **Terraform y Dockerfiles sueltos:** lente de despliegue (5.5).

Fase 3 cerrada en el roadmap, con su retrospectiva.

- **Siguiente:** fase 4, el visor web. Empieza por la 4.1: cargar un `graph.json` y validarlo con el contrato, que es la primera pantalla útil.

---

## 2026-12-11 · Fase 3 · Tarea 3.6: `.infra-map.yaml`

- PR #10 (correcciones de la 3.8) fusionado con squash en `main` (`5a5003f`), con CI en verde y sin alertas de CodeQL.
- Diseño de la 3.6 aprobado (H1–H7) → [ADR-019](decisiones/019-override-infra-map-yaml.md); guía de uso en [guias/infra-map-yaml.md](guias/infra-map-yaml.md).
  - Solo `.infra-map.yaml` en la raíz, con `version: 1`. Permite corregir nodos con campos parciales, crear nodos (con `kind` y `name`), añadir aristas y ocultar nodos con sus descendientes.
  - Validación estricta entrada por entrada. Los avisos dicen la posición (`nodes[3]`) y nunca citan el contenido.
  - Filtro `looksLikeSecret` (`core/secrets.ts`), que se podrá reutilizar en la 3.8 para los nombres de npm y PyPI.
- Ensamblador ([ADR-012](decisiones/012-pipeline-analizador.md), nota):
  - `patches` y `hide`, solo de detectores no automáticos;
  - avisos de detector con el código `detector-warning`;
  - del sistema solo se toman `tech` y `description`.
- `fixtureKind` copia el `.infra-map.yaml` de la raíz. Fixtures regeneradas: los 5 repos siguen idénticos y sin cambios, porque ninguno tiene el archivo. `.tools/real/` se borró.
- Tests: 289 en el analizador (50 nuevos). La regresión de seguridad suma tres casos:
  - un override con secretos, ids con `../`, URLs peligrosas y controles de dirección;
  - cuatro archivos hostiles que se ignoran enteros: tag de código, bomba de alias, varios documentos y archivo enorme;
  - un `.infra-map.yaml` enlazado fuera de la raíz.
- **Pendiente:**
  - PR de la 3.6;
  - 3.8: revisión del hito.

---

## 2026-12-11 · Fase 3 · Correcciones de la 3.8 (hallazgos 1–4 de los repos reales)

- El usuario eligió hacer primero estas correcciones y dejar la 3.6 para después: así `.infra-map.yaml` solo tendrá que cubrir lo que las heurísticas no resuelven.
- Decisiones aprobadas (notas fechadas en los ADR):
  1. Se ignoran las variantes de compose de pruebas (`test`, `tests`, `testing`, `e2e`, `ci` en el sufijo) → [ADR-016](decisiones/016-detector-docker-compose.md).
  2. `build.dockerfile` en una subcarpeta del contexto: la app es la carpeta más cercana al `dockerfile` con un manifiesto; si no hay, el contexto. Solo consulta el índice → [ADR-016](decisiones/016-detector-docker-compose.md).
  3. La raíz de un workspace de uv sin `[project]` aporta sus tecnologías al sistema (D1) → [ADR-017](decisiones/017-detector-python.md).
  4. Ruido en monorepos:
     - los paquetes de configuración (por uso en desarrollo o por convención de carpeta o nombre, y nunca si alguien los usa en ejecución) no son contenedores → [ADR-015](decisiones/015-detector-monorepo.md);
     - los linters y el lenguaje que un miembro solo usa en desarrollo van al sistema → [ADR-014](decisiones/014-detector-package-json.md).
- `fixtureKind` usa ahora los mismos predicados que los detectores (`isComposeFile`, `isRequirementsFile`). Las fixtures se regeneraron: los 5 repos siguen siendo idénticos al completo. Solo cambió la del voting-app, que ya no guarda el compose de pruebas. `.tools/real/` se borró al terminar.
- **Resultado** (snapshots actualizados con `vitest run -u`):

  | Repo                        | Antes      | Ahora   | Cambio                                                                             |
  | --------------------------- | ---------- | ------- | ---------------------------------------------------------------------------------- |
  | create-t3-turbo             | 14 nodos   | 9 nodos | Sin los 5 de `tooling/`; ESLint, Prettier y TypeScript solo en el sistema          |
  | example-voting-app          | 10 nodos   | 7 nodos | Sin `sut` ni el `db` y `redis` duplicados del compose de pruebas; 5 aristas, no 14 |
  | full-stack-fastapi-template | 9 nodos    | 8 nodos | Sin `app:.`: el `backend` del compose es `app:backend`; Python y uv al sistema     |
  | bakerydemo, saleor          | sin cambio | —       | —                                                                                  |

- Limitación nueva: el servicio `playwright` de full-stack-fastapi-template (`dockerfile: frontend/…`) se fusiona con `app:frontend` y le aporta el puerto 9323 y aristas hacia `backend` y `mailpit`.
- Tests: 239 en el analizador (10 nuevos). La regresión de seguridad se amplió con un `dockerfile` que sale de la raíz y un compose de pruebas.
- **Pendiente:**
  - abrir y fusionar el PR de esta rama;
  - 3.6: `.infra-map.yaml` (primero, propuesta de diseño);
  - 3.8: revisión del hito, con los pendientes ya anotados (tokens en minúsculas con forma de nombre, versión de drivers npm, versión de un cliente que se llama como su servicio, leer commit y ref de `.git/` como texto).

---

## 2026-12-10 · Fusión de los PRs #8 y #9 (sin tarea nueva)

> Entrada escrita el 2026-12-11: no se escribió al cerrar la sesión.

- PRs #8 (tarea 3.5) y #9 (tarea 3.7) fusionados con squash en `main` (`46e404f`).
- En el PR #9, CodeQL marcó dos alertas medias en `scripts/real-repos.ts`, corregidas antes de fusionar (detalle en la nota de [ADR-018](decisiones/018-fixtures-repos-reales.md)):
  - `sources.json` se importa como módulo y se valida con `parseSources`: un `name` con `../` hacía que el script borrara fuera de `.tools/real/`;
  - el tarball verificado se extrae por la entrada estándar, sin guardarlo.
- `pnpm check` en verde: 229 tests en el analizador, 32 en el contrato y 4 en la web.

---

## 2026-12-10 · Fase 3 · Repos reales como fixtures (tarea 3.7)

- PR #8 (tarea 3.5) fusionado con squash; esta rama (`feat/analyzer-real-repos`) se rebasó sobre `main`.
- Decisión: fixtures de repos reales → [ADR-018](decisiones/018-fixtures-repos-reales.md). Cada repo se guarda en un JSON con los archivos que leen los detectores, reducidos, más un snapshot del grafo. No se guardan como archivos sueltos, para que GitHub y Dependabot no los traten como dependencias de este repo.
- 5 repos con commit fijado y SHA-256: create-t3-turbo (MIT), example-voting-app (Apache-2.0), full-stack-fastapi-template (MIT), bakerydemo (BSD-3) y saleor (BSD-3). Se descargaron como tarball, sin `git`.
- Script `real-repos`: descarga, extrae, reduce y **comprueba que el grafo reducido es idéntico al del repo completo**. Lo es en los 5. gitleaks no encuentra nada en las fixtures.
- Tests: 229 en el analizador (7 nuevos: uno por repo, la comprobación de la lista y la validación de `sources.json`).
- CodeQL marcó dos alertas medias en el script en el PR #9: URL de descarga armada con datos de `sources.json` sin validar (un `name` con `../` habría hecho que el script borrara fuera de `.tools/real/`) y tarball escrito a disco. Corregido: `sources.json` validado con `parseSources` y extracción por la entrada estándar. Nota en [ADR-018](decisiones/018-fixtures-repos-reales.md).
- **Resultados** (material para la 3.8):

  | Repo                        | Nodos | Aristas | Lectura                                                                            |
  | --------------------------- | ----- | ------- | ---------------------------------------------------------------------------------- |
  | create-t3-turbo             | 14    | 13      | Apps, paquetes y aristas `import` correctos; 5 paquetes de `tooling/` son ruido    |
  | example-voting-app          | 10    | 14      | Topología correcta, pero el compose de tests duplica `db`, `redis` y añade `sut`   |
  | full-stack-fastapi-template | 9     | 3       | El `backend` del compose se pega a la raíz (`context: .`, `dockerfile: backend/…`) |
  | bakerydemo                  | 4     | 2       | Correcto: Django con Postgres, Redis y Elasticsearch                               |
  | saleor                      | 2     | 0       | Correcto pero pobre: un monolito Django es un solo nodo                            |

- **Hallazgos para la 3.8:**
  1. Las variantes de compose de pruebas (`docker-compose.test.yml`) deberían ignorarse, como los requirements de desarrollo.
  2. Un `build` con `dockerfile` en una subcarpeta debería ir a la app de esa carpeta.
  3. Un `pyproject` raíz de un workspace de uv, que solo tiene `dependency-groups`, crea un `app:.` falso. Debería tratarse como D1 (tecnologías al sistema).
  4. Ruido: los paquetes de configuración (`@acme/eslint-config`, `tsconfig`…) como contenedores, y TypeScript, ESLint y Prettier repetidos en cada nodo.
  5. Sin detector: el worker .NET del voting-app sale sin tecnologías. Faltan relaciones por variables de entorno (frontend → API), que corresponden a la lente de comunicación (fase 5).
  6. La versión de un cliente que se llama como su servicio (`elasticsearch==5.5.3`) se toma como versión del servicio.
- `.tools/real/` se borró al terminar.
- **Pendiente:**
  - abrir y fusionar el PR de esta rama _(resuelto en la entrada siguiente: PR #9)_;
  - 3.6: `.infra-map.yaml`;
  - 3.8: revisión del hito con estos hallazgos;
  - leer commit y ref de `.git/` como texto, sin ejecutar `git`.

---

## 2026-12-10 · Fase 3 · Detector Python (tarea 3.5)

- PR #7 (tarea 3.4) fusionado con squash; esta rama se rebasó sobre `main`.
- Decisión: detector Python → [ADR-017](decisiones/017-detector-python.md), con las recomendaciones G1–G7 aprobadas:
  - G1: `smol-toml` 1.9.1 exacta, con tope de 256 KiB;
  - G2: `requirements*.txt` y `requirements/*.txt` con formato estricto;
  - G3: `pyproject.toml` (PEP 621, PEP 735, Poetry y uv);
  - G4: `settings.py` por literales de una lista cerrada;
  - G5: índice PEP 503 y tabla propia (Flask, FastAPI, drivers);
  - G6: `app:<carpeta>` con prioridad 8, y `module` débil en el ensamblador;
  - G7: `isLikelyApp`.
- Hallazgo en el catálogo: solo tiene 132 reglas Python, que distinguen mayúsculas y no incluyen Flask, FastAPI, psycopg ni redis-py.
- **Cambio de plan (G3):** la regresión de seguridad mostró que un token con forma de GitHub (`ghp_…`) es un nombre PEP 508 válido, así que el `name` del `pyproject` lo copiaba al grafo. Ahora el nombre también tiene que estar en minúsculas, como en npm; si no, se usa la carpeta. Registrado en el ADR.
- Otros ajustes durante la implementación:
  - la versión de un driver (`psycopg2==2.9.9`) ya no se copia como versión de PostgreSQL;
  - `module` solo es débil en los detectores automáticos, para que el override de la 3.6 pueda ponerlo.
- Implementado en `apps/analyzer/src/core`:
  - `manifest/toml.ts` (`parseToml`), `manifest/python.ts` (requirements, pyproject, versiones PEP 440) y `manifest/django.ts`;
  - `tech/`: ecosistema `python`, `isPythonName`, `normalizePythonName`, `python-extra.ts` y Django, Flask y FastAPI en `BACKEND_KEYS`;
  - `detect/python.ts` (prioridad 8), ya en `DEFAULT_DETECTORS`;
  - `assemble.ts`: `module` débil (nota fechada en [ADR-012](decisiones/012-pipeline-analizador.md)).
- Tests: 222 en el analizador (37 nuevos). Cubren:
  - TOML hostil: `__proto__`, anidamiento y las entradas de los avisos de `smol-toml`, con tiempo acotado;
  - requirements con índices, `-e`, URLs, hashes y credenciales;
  - Poetry con `source`, `git` y `path`;
  - `settings.py` con `SECRET_KEY` y la contraseña de `DATABASES`;
  - fusión con compose y `package.json`;
  - que la tabla propia no duplique el catálogo;
  - manifiestos enlazados hacia fuera, y la regresión de `analyze.test.ts` ampliada.
- Prueba manual (Django + Tailwind + worker Celery + compose): la raíz sale `backend` con Django, Postgres y Redis; el worker ya tiene Python, Celery, Redis, AWS y uv; el `pyproject` que solo configura ruff no crea nodo; no se filtran credenciales.
- **Pendiente:**
  - abrir y fusionar el PR de la 3.5;
  - 3.6: `.infra-map.yaml`;
  - en la 3.8, revisar los tokens en minúsculas con forma de nombre válido (npm y PyPI) y la versión de los drivers npm;
  - leer commit y ref de `.git/` como texto, sin ejecutar `git`.

---

## 2026-12-10 · Fase 3 · Detector `docker-compose` (tarea 3.4)

- PR #6 (tarea 3.3) fusionado con squash.
- Decisión: detector `docker-compose` → [ADR-016](decisiones/016-detector-docker-compose.md), con las recomendaciones F1–F4 aprobadas:
  - F1: tipo de arista `depends` en el contrato;
  - F2: puertos en la descripción;
  - F3: no se leen variables de entorno;
  - F4: se ignoran `include`, `extends` y `profiles`.
- **Contrato 0.2.0:** nuevo tipo de arista `depends`. Se regeneraron `graph.schema.json` y el ejemplo, y se añadió el historial de versiones en [contrato-graph.md](contrato-graph.md). Los grafos 0.1.0 siguen siendo válidos (hay test).
- Implementado en `apps/analyzer/src/core`:
  - `manifest/compose.ts`: `parseCompose` (solo `image`, `build`, `ports`, `depends_on` y `links`) y `normalizeImage`.
  - `tech/`: ecosistema `docker` en `TechCatalog`, con `isDockerImageName`.
  - `detect/docker-compose.ts`: detector con prioridad 5, ya en `DEFAULT_DETECTORS`.
- Problemas encontrados por los tests:
  - un `build: git@github.com:…` se tomaba como carpeta local; ahora se rechaza todo contexto con `:`;
  - el catálogo llama "Mysql" a MySQL (dato del catálogo, no se corrige).
- Tests: 185 en el analizador (34 nuevos) y 32 en el contrato (2 nuevos). Cubren:
  - formatos de puertos (corto, largo, rangos, IPv6, inválidos);
  - `depends_on` en forma de lista y de objeto, y `links`;
  - `build` remotos, absolutos o fuera de la raíz;
  - variantes `override`, fusión con `package.json`, carpetas excluidas;
  - secretos en `environment`, `command`, `labels`, en la etiqueta de la imagen y en los puertos;
  - un compose enlazado hacia fuera.
- Prueba manual con un proyecto de ejemplo (web, API, worker, Postgres, Redis): aristas `sql` hacia Postgres, `depends` hacia Redis y web → API. La contraseña de `DATABASE_URL` no aparece en el grafo.
- **Pendiente:**
  - 3.5: Python (`requirements.txt`, `pyproject.toml`, Django `settings.py`).
  - Leer commit y ref de `.git/` como texto, sin ejecutar `git`.

---

## 2026-12-10 · Fase 3 · Detector de monorepo (tarea 3.3)

- PR #5 (tarea 3.2) fusionado con squash.
- Decisión: detector de monorepo → [ADR-015](decisiones/015-detector-monorepo.md), con las recomendaciones E1–E5 aprobadas:
  - E1: `yaml` como dependencia directa;
  - E3: heurística para repos sin workspace;
  - E4: aristas `import` internas;
  - E5: `turbo.json` no se lee.
- **Cambio de plan (E2):** se aprobó `path.matchesGlob`, pero en los tests se vio que su coste es exponencial con patrones como `*a*a*a*a*a*a*b`: un test quedó colgado más de 5 minutos. Se reemplazó por un comparador propio (`*`, `**`, `!`) con programación dinámica y un presupuesto de pasos. Registrado en el ADR.
- Implementado en `apps/analyzer/src/core`:
  - `manifest/yaml.ts` (`parseYaml`): esquema `core`, sin tags propios ni fusión `<<`, claves únicas y como mucho 50 alias. Ante cualquier error o aviso, ignora el archivo.
  - `workspace/workspace.ts`: lee los patrones de `pnpm-workspace.yaml` o de `workspaces`, con límites (200 patrones, 500 caracteres, 8 `*`, caracteres permitidos) y la heurística `isLikelyApp`.
  - El detector `package-json` pasa a dos pasadas: contenedores solo para los miembros (o según la heurística) y aristas `import` por nombre entre paquetes, solo con dependencias de ejecución.
  - `PackageJson` expone los patrones de `workspaces`.
- Bug encontrado por los tests: un YAML no válido se trataba como vacío y descartaba todos los paquetes. Corregido: sin patrones legibles se usa la heurística.
- Tests: 151 en el analizador (54 nuevos). Cubren:
  - YAML hostil: tags de JS, bomba de alias, claves repetidas, varios documentos, anidamiento profundo, `__proto__`;
  - globs: casos normales, patrones peligrosos, rendimiento y determinismo al agotar el presupuesto;
  - monorepos pnpm, npm y yarn, repos sin workspace y aristas internas;
  - regresión con un monorepo hostil: secreto en el YAML, 300 patrones de los que colgaban `matchesGlob` y un miembro enlazado fuera.
- Prueba sobre el propio repo: 3 contenedores y las aristas `apps/analyzer` → `packages/graph-schema` y `apps/web` → `packages/graph-schema`.
- **Pendiente:**
  - 3.4: `docker-compose.yml` (reutiliza `parseYaml`).
  - Leer commit y ref de `.git/` como texto, sin ejecutar `git`.

---

## 2026-12-10 · Fase 3 · Detector `package.json` (tarea 3.2)

- PRs #3 (`chore/npmrc`) y #4 (`feat/analyzer-pipeline`, tarea 3.1) abiertos y fusionados con squash, en ese orden. El #4 se actualizó con rebase y volvió a pasar la CI.
- Dependencia: `@specfy/stack-analyser` 1.27.6 exacta en `apps/analyzer` (no pide scripts de instalación) y `typebox` para validar manifiestos.
- `overrides` en `pnpm-workspace.yaml`, limitados a los rangos vulnerables:
  - `yaml` 2.9.1, `nanoid` 5.1.16 y `undici` 6.29.2 (sigue en la rama 6);
  - `@fastify/busboy` sale del árbol con `undici` 6, así que no lleva override (nota añadida en [ADR-013](decisiones/013-integracion-stack-analyser.md));
  - `pnpm audit` limpio.
- Decisión: detector `package.json` → [ADR-014](decisiones/014-detector-package-json.md):
  - D1: la raíz de un workspace aporta sus tecnologías al sistema;
  - D2: el tipo sale de una heurística propia (`frontend`/`backend`/`module`);
  - D3: las `devDependencies` aportan tecnologías, pero no deciden el tipo;
  - D4: solo se copian versiones con forma de rango simple.
- Implementado en `apps/analyzer/src/core`:
  - `tech/`: interfaz `TechCatalog`, implementación sobre `stack-analyser` (único import del paquete, carga bajo demanda, logger silenciado) y tabla de tipos.
  - `manifest/package-json.ts`: parser estricto con TypeBox (`Value`), `safeVersion` y `parsePackageManager`.
  - `detect/package-json.ts`: detector `package-json` (prioridad 10), ya en `DEFAULT_DETECTORS`.
- Tests: 97 en el analizador (51 nuevos). Cubren:
  - el parser: JSON roto, tipos incorrectos, `__proto__`, anidamiento de 500 000 niveles;
  - versiones con credenciales;
  - nombres no válidos;
  - stdout vacío al cargar y consultar el catálogo;
  - claves de la tabla de tipos presentes en el catálogo;
  - rendimiento con la entrada máxima;
  - la regresión de seguridad con el detector real: secretos falsos en nombre, versiones y `packageManager`, y un `package.json` enlazado hacia fuera.
- Prueba manual sobre el propio repo: system (pnpm, Turborepo, OxLint, TypeScript, Vitest), `apps/web` como `frontend` (React, Tailwind, Vite) y `apps/analyzer` y `packages/graph-schema` como `module`. `--version` sigue en ~0,1 s.
- La evaluación descargada en `.tools/eval/` se borró al terminar.
- **Pendiente:**
  - 3.3: monorepo; filtrar los `package.json` que no son del workspace y armar la jerarquía.
  - El catálogo no reconoce `typebox` ni `commander` (ver ADR-014).
  - Leer commit y ref de `.git/` como texto, sin ejecutar `git`.

---

## 2026-12-04 · Fase 3 · Pipeline del analizador (tarea 3.1) y evaluación de `stack-analyser`

- PRs #1 (extensiones de VS Code) y #2 (fase 2) fusionados con squash, en ese orden. El #2 se rebasó sobre `main` y volvió a pasar la CI.
- **Hallazgo de entorno:** el proyecto heredaba de `~/.npmrc` un registro npm privado y ajeno al proyecto. Consecuencias: `pnpm audit` no funcionaba en local, y local y CI podían resolver distinto. Se agregó un `.npmrc` con el registro público en la rama `chore/npmrc`, con una nota en la guía de arranque. Lockfile sin cambios y `pnpm audit` limpio.
- **Corrección:** `stack-analyser` **sí publica** en npm (última versión 1.27.6, 2026-01-18, con provenance). Lo de "nov-2023" de la fase 0 era la 1.8.1; anotado en el roadmap sin borrar lo anterior.
- Decisión: evaluación e integración de `stack-analyser` → [ADR-013](decisiones/013-integracion-stack-analyser.md).
  - Pasa todas las políticas de pnpm y no pide scripts de instalación.
  - Tiene 24 avisos de auditoría, casi todos en código que no se carga (`@actions/core`).
  - Se usa **solo su catálogo de tecnologías**, tras el adaptador `TechCatalog`: los manifiestos los parsean nuestros detectores.
  - Los `overrides` y la dependencia entran en la 3.2.
- Decisión: diseño del pipeline → [ADR-012](decisiones/012-pipeline-analizador.md).
- 3.1 implementada en `apps/analyzer/src/core`:
  - `RepoReader`: índice único con límites de archivos, profundidad, tamaño, bytes totales y tiempo; no sigue symlinks; abre con `O_NOFOLLOW`; solo lee archivos regulares e indexados.
  - Interfaz `Detector` y ensamblador: fusión por prioridad, niveles calculados, textos recortados y salida ordenada que siempre pasa `assertGraph`.
  - `analyze()`: detectores en serie, fallos aislados (sin copiar mensajes que citen el repo), resultado parcial al vencer el tiempo.
  - CLI `infra-map analyze <ruta> [-o] [--name] [--timeout] [--max-files] [--max-file-size]`.
  - Contrato: se exportan `ID_PATTERN` e `ID_MAX_LENGTH` (sin cambios en el esquema).
- Tests: 46 en el analizador. Cubren symlinks hacia fuera, internos y en bucle; carpetas y archivos cambiados por symlinks después de indexar; archivos enormes; FIFOs; presupuesto; tiempo; determinismo; y una regresión con secretos falsos que corre sobre los detectores reales.
- **Pendiente:**
  - Abrir los PRs de `chore/npmrc` y `feat/analyzer-pipeline`: el modo automático bloqueó `gh pr create` y queda para el usuario.
  - Tarea 3.2: adaptador `TechCatalog`, dependencia y overrides (ADR-013).
  - Leer commit y ref de `.git/` como texto, sin ejecutar `git`.

## 2026-12-04 · Fase 2 · Contrato `graph.json` (tareas 2.1–2.5)

- PR #1: `.vscode/extensions.json` con extensiones recomendadas (oxc, Tailwind, Vitest, EditorConfig, GitHub Actions); ESLint, Prettier y Biome marcadas como no deseadas.
- Decisión: diseño del contrato → [ADR-011](decisiones/011-diseno-contrato-graph.md): nodos en lista plana con `parentId`/`level`, aristas entre cualquier par de nodos (la web dibuja aristas implícitas y nodos "ref"), sin campo de estado (se deriva de los hallazgos), hallazgos en lista aparte, claves en inglés/camelCase.
- `packages/graph-schema` 0.1.0:
  - Esquema TypeBox con límites de tamaño, objetos cerrados y URLs solo http(s) (ADR-009).
  - `validateGraph` (JSON Schema + reglas semánticas: ids únicos, padres, niveles, ciclos, referencias, repos, layout, versión), `assertGraph` y `parseGraphJson` (límite de 50 MB).
  - `graph.schema.json` generado; un test falla si no está al día.
  - Ejemplo `examples/nova-store.graph.json` generado por script desde el mock (37 nodos, 42 aristas, 66 hallazgos). Los resúmenes del nodo sistema no se copian (se calculan).
- Consumo (2.4): `infra-map validate <archivo>` en la CLI (revisa el tamaño antes de leer; códigos 0/1/2) y `readGraphFile` en la web (base de la tarea 4.1).
- Documentación: [contrato-graph.md](contrato-graph.md) con cada campo, reglas, interpretación en la web y política de versiones.
- **Cambios de plan:** tipos TS inferidos (no generados); jerarquía plana en vez de las vistas `V` del mock.
- Hallazgo: TypeBox compilado usa `new Function`, bloqueado por la CSP → se usa validación interpretada.
- CodeQL marcó en el PR una carrera de archivos (`js/file-system-race`, severidad alta) en `infra-map validate`: revisaba el tamaño con `stat` y leía por ruta. Corregido usando el mismo descriptor para ambas operaciones. Primer hallazgo real de la línea de seguridad (ADR-009).
- Pendiente: fusionar PR #1 y el PR de la fase 2; luego fase 3 (CLI analizadora).

## 2026-12-04 · Fase 1 · Publicación y cierre (tareas 1.1, 1.5 y 1.7)

- Titular de la licencia: se deja `JorgeVidalB` (confirmado por el usuario).
- Primer commit `chore: estructura inicial del monorepo`, con los 4 hooks en verde (gitleaks, oxfmt, oxlint, commitlint). El repo usa el email _noreply_ de GitHub (config local del repo) para no publicar el email personal en el historial.
- Repo **público** creado: https://github.com/JorgeVidalB/infra-map. Push por SSH: el token de `gh` (`GITHUB_TOKEN`) no tiene scope `workflow` y GitHub rechaza subir `.github/workflows/` con él.
- Primera ejecución en GitHub: CI (formato, lint, tipos, tests, build), auditoría, gitleaks, CodeQL (JS/TS y Actions) y Dependabot en verde.
- Ajustes del repo activados: secret scanning + push protection, alertas y actualizaciones de seguridad de Dependabot, reporte privado de vulnerabilidades, solo _squash merge_, borrar ramas al fusionar, wiki desactivada.
- `main` protegida con un ruleset: sin borrado ni force-push, historial lineal, cambios solo por PR (0 aprobaciones: proyecto de una persona) y los 5 checks obligatorios, emitidos por GitHub Actions.
- Problema y solución: el `pnpm` global (10.0) se quedaba colgado al correr los hooks en un proyecto fijado a pnpm 12 → lefthook usa `node_modules/.bin`; anotado en la [guía de arranque](guias/arranque-local.md).
- Fase 1 cerrada, con retrospectiva en el [roadmap](roadmap.md).
- Pendiente: fase 2 (contrato `graph.json`). Desde ahora todo cambio entra por rama + PR.

## 2026-12-04 · Fase 1 · Monorepo local (tareas 1.2–1.4 y 1.6; 1.1, 1.5 y 1.7 parciales)

- Decisión: repo **público con licencia FSL-1.1-MIT** → [ADR-010](decisiones/010-visibilidad-licencia.md) (tarea 0.12). Texto de la licencia tomado de la fuente oficial (fsl.software).
- Monorepo creado en `~/Desktop/infra-map` (se queda en el escritorio): `git init` sin commits.
  - `packages/graph-schema` (expone `SCHEMA_VERSION`), `apps/analyzer` (core + CLI `infra-map --version`, build con tsdown), `apps/web` (Vite + React 19 + Tailwind 4, página en blanco).
  - Versiones: Node 24, pnpm 12.26, TypeScript 7, Vite 8, Vitest 5, Turborepo 2.11, oxlint 1.96, oxfmt 0.81.
  - Verificado en local: `pnpm check` (formato, lint, tipos, tests, build) en verde; commitlint rechaza mensajes inválidos; gitleaks detecta un token falso.
- Seguridad aplicada (ADR-009): ajustes de cadena de suministro en `pnpm-workspace.yaml`; gitleaks 8.30.1 descargado a `.tools/bin` con checksum verificado (hook pre-commit + CI); CI con `permissions` mínimos y acciones fijadas por SHA; CodeQL; Dependabot con cooldown; CSP y cabeceras de seguridad en `apps/web/public/_headers`; `SECURITY.md`.
  - pnpm bloqueó el `postinstall` de lefthook (se deja denegado: los hooks se instalan con `prepare`) y el permiso `skills` de tsdown (archivos para agentes de IA, no se usan).
- **Cambios de plan:**
  - CI: un solo workflow con `turbo --affected` en lugar de uno por app; los filtros `paths:` quedan para los deploys ([ADR-008](decisiones/008-herramientas-comunes.md), [ADR-001](decisiones/001-estructura-repositorios.md)).
  - pnpm ≥ 11 reemplazó `onlyBuiltDependencies` por `allowBuilds`; [ADR-009](decisiones/009-linea-base-seguridad.md) actualizado.
  - oxfmt formatea también los `.md` de `docs/` (solo alineación de tablas y estilo de cursivas; contenido sin cambios).
- Fuera de la carpeta solo quedan cachés globales estándar: store de pnpm y la descarga de pnpm por corepack.
- Pendiente (requiere autorización, _resuelto en la entrada siguiente_): primer commit, crear el repo público en GitHub y push; activar secret scanning + push protection, reporte privado de vulnerabilidades y protección de `main`; ver la CI en verde. El titular del copyright en `LICENSE.md` es `JorgeVidalB`: cambiar por nombre legal si se prefiere.

## 2026-12-04 · Fase 0 · Cierre (tareas 0.3, 0.4, 0.6–0.11)

- El usuario delegó las decisiones restantes en las recomendaciones, con criterios: seguridad, documentación completa, escalabilidad y buenas prácticas.
- ADRs aceptados: [002 Frontend](decisiones/002-frontend.md), [003 Analizador](decisiones/003-analizador.md), [005 Base de datos](decisiones/005-base-de-datos.md), [006 Nube](decisiones/006-nube-hosting.md), [007 Contrato](decisiones/007-contrato-graph-json.md), [008 Herramientas](decisiones/008-herramientas-comunes.md).
- **Cambio de plan:** se agregó la tarea 0.11 y el [ADR-009 Línea base de seguridad](decisiones/009-linea-base-seguridad.md): el repo analizado se trata como entrada no confiable (no se ejecuta su código, `graph.json` nunca lleva secretos, la web no renderiza HTML del grafo) y se endurecen CI y cadena de suministro. Se agregó la tarea 1.7 para aplicarlo en la fase 1.
- 0.10: nombre provisional **Infra Map**, repo `infra-map`, paquetes `@infra-map/*`.
- `analisis-inicial.md`: se agregó una nota que remite a los ADRs; el contenido original se conserva.
- Fase 0 cerrada, con retrospectiva en el [roadmap](roadmap.md).
- Pendiente: iniciar la fase 1 cuando el usuario lo indique (incluye `git init` y crear el repo en GitHub).

## 2026-12-04 · Fase 0 · Tareas 0.1, 0.2 y 0.5 (ADR-001, ADR-004)

- Se cerró la 0.1 (documentación revisada).
- Decisión: **monorepo pnpm** en lugar de un repo por espacio → [ADR-001](decisiones/001-estructura-repositorios.md).
- **Cambio de plan:** la entrada anterior proponía multi-repo. Se revirtió por agilidad: con multi-repo, cada cambio del contrato `graph.json` obligaba a publicar una versión y actualizarla en cada repo, justo en las fases 2–4 donde el contrato cambia más. La separación por espacio se mantiene con carpetas `apps/*` y CI por app.
- Roadmap ajustado: fase 1 pasa a "Monorepo y esqueletos" (un repo, sin `apps/api`); 2.4 consume el contrato vía `workspace:*`; nueva tarea 6.0 crea `apps/api`.
- Decisión: **Fastify + TS** para la API → [ADR-004](decisiones/004-backend-api.md). Se descarta Django para no tener dos lenguajes en el monorepo.
- Criterio fijado por el usuario para el resto de decisiones: priorizar escalabilidad alta y una UI muy gráfica e interactiva.
- ADR 002, 003, 005–008 escritos en estado **Propuesta**, pendientes de confirmar.
- Hallazgo: `@specfy/stack-analyser` no publica en npm desde nov-2023 (repo activo hasta ene-2026, MIT) → se usará detrás de un adaptador (ADR-003).
- Pendiente: confirmar ADR 002, 003, 005–008 y la tarea 0.10 (nombre provisional). _(resuelto en la entrada siguiente)_

## 2026-12-04 · Fase 0 · Roadmap y estructura de documentación

- Se creó el [roadmap](roadmap.md) por fases (0 a 9), con tareas cortas y criterio de cierre.
- Se creó esta bitácora y la carpeta [decisiones/](decisiones/) con plantilla de ADR.
- Cambio respecto al análisis inicial: se pidió **un repositorio por espacio** (front, back, analizador) en lugar del monorepo propuesto. Queda como propuesta en ADR-001, pendiente de confirmar.
- Pendiente: revisar la propuesta de stack de la fase 0 y escribir los ADR 001–008.

## 2026-12-02 · Definición del producto

- Análisis inicial y mock visual: ver [analisis-inicial.md](analisis-inicial.md).
