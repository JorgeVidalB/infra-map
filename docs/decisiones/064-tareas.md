# ADR-064: Tareas de un proyecto

- **Estado:** Aceptada
- **Fecha:** 2026-12-26

## Contexto

La fase 12 convierte los pedidos de un cliente y los problemas del informe en trabajo que se puede seguir, y ese
trabajo en cambios. Ya se pueden proponer tres cambios ([ADR-060](060-editar-desde-el-mapa.md),
[ADR-061](061-arreglar-avisos.md) y [ADR-062](062-anadir-piezas.md)), pero falta dónde apuntar qué hay que hacer. Sin
contratar servicios.

## Opciones consideradas

| Tema              | Opción                                          | A favor                                       | En contra                                   |
| ----------------- | ----------------------------------------------- | --------------------------------------------- | ------------------------------------------- |
| Dónde se guardan  | **En nuestra base** (elegida)                   | Sin otro permiso; un pedido no se publica     | No se ven desde GitHub                      |
| Dónde se guardan  | Issues de GitHub                                | Quien programa ya los usa                     | En un repositorio público los ve cualquiera |
| De tarea a cambio | **Los tres que ya existen, o copiar** (elegida) | Sin coste ni código a terceros                | Pocos pedidos se resuelven solos            |
| De tarea a cambio | Una IA que escriba el código                    | Cubre muchos más                              | Coste y privacidad, sin decidir             |
| Cuándo se cierra  | **La cierra una persona** (elegida)             | Aceptar un cambio no prueba que resolvió algo | Un paso más                                 |
| Cuándo se cierra  | Sola, al aceptarse el cambio                    | Un paso menos                                 | Da por bueno lo que nadie comprobó          |

## Decisión

Diseño T1–T10 aprobado por Jorge el 2026-12-26.

- **T1 Dónde:** en nuestra base, no en Issues.
- **T2 Pedidos:** los escribe el equipo. Que los escriba el cliente espera a publicar (12.4).
- **T3 Problemas del informe:** un botón «Crear tarea» en cada uno; no se crean solas.
- **T4 Qué lleva:** título, texto, tipo, prioridad, piezas, responsable y estado.
- **T5 Estados:** pendiente, en curso, por comprobar, hecha y descartada.
- **T6 De tarea a cambio:** los tres cambios que ya existen y «Copiar el encargo».
- **T7 Cierre:** al aceptarse el cambio pasa a «por comprobar», y la cierra una persona.
- **T8 Quién:** dueños y editores crean y cambian; los lectores solo ven.
- **T9 Salud:** luz del informe, comprobaciones y tareas abiertas en la lista de proyectos, sin una nota.
- **T10 Sin IA** en esta fase; sigue pendiente de su propio ADR.

### Detalles

- **Tabla `project_task`,** con su política de RLS. Se borra con su proyecto.
- **Piezas:** se guardan su id y su nombre, para que la tarea se entienda si la pieza desaparece del mapa.
- **Problemas:** la tarea recuerda la regla del aviso. Un aviso no puede tener dos tareas sin cerrar; lo garantiza la
  base.
- **Responsable:** un miembro del workspace. Al sacarlo, sus tareas se quedan sin responsable.
- **Texto:** sin caracteres de control ni de dirección, 5000 como mucho, y se rechaza si lleva algo con forma de clave.
  Es una red de seguridad: una contraseña cualquiera no se reconoce.
- **Límite:** 300 tareas por proyecto, cerradas incluidas. La lista llega entera; si hiciera falta más, se pagina.
- **Cambio de GitHub (12.2):** la tarea guarda el número del PR que la resuelve, y da igual quién lo hizo. Los cambios
  del mapa y las piezas nuevas se enlazan al proponerlos desde la tarea; el arreglo de un aviso, con la tarea de ese
  aviso; y el resto, escribiendo su número. Se guarda también el repositorio, porque un proyecto se puede conectar a
  otro.
- **Seguir el cambio:** con la app de cambios y su permiso de lectura de PR, así que hace falta tenerla activada. Hasta
  20 cambios abiertos de cada vez, primero los que hace más que no se miran.
- **Estado de la tarea:** proponer un cambio la pone en curso y aceptarlo, por comprobar. Una cerrada no se reabre.
  Si se quita su cambio, vuelve a pendiente (2026-12-27): sin cambio no hay nada en curso ni que comprobar.
- **El encargo** lleva la prioridad, el repositorio, la carpeta de cada pieza y el cambio enlazado (2026-12-27).
- **Salud (12.3):** la API calcula la luz al recibir cada mapa y la guarda con él. Usa las mismas reglas que el informe,
  en `graph-schema/src/problems.ts`. Un mapa de antes no tiene luz hasta el siguiente análisis: no se recalculan los
  guardados. Se descartó calcularla en el navegador, que tendría que bajar todos los mapas para pintar la lista.
- **Solo personas:** un token de la API no lee ni crea tareas.

## Consecuencias

- El texto de una tarea nunca se copia a GitHub: el repositorio puede ser público.
- Todos los miembros ven las tareas, también los lectores: no es sitio para notas internas si un cliente lo es.
- La fase 9 del roadmap queda cubierta por la 12.
