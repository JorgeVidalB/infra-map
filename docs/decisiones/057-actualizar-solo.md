# ADR-057: El mapa se actualiza solo

<<<<<<< HEAD

- **Estado:** Aceptada e implementada; falta probarla con GitHub real
  \=======
- **Estado:** Aceptada; en la API; falta la web (K6 y el botón de la K5) y probar con GitHub real

> > > > > > > origin/develop

- **Fecha:** 2026-12-25
- **Concreta:** G2, G5 y G6 del [ADR-051](051-github-app.md) y Q3 del [ADR-050](050-cola-worker.md)

## Contexto

Con la 7.4, el mapa se crea al conectar un repositorio, pero después hay que pulsar "Analizar de
nuevo". Debe ponerse al día cuando cambia el código. Hoy todo corre en local, donde GitHub no puede
enviar avisos.

## Opciones consideradas

| Tema                   | Opción                                     | A favor                                 | En contra                                               |
| ---------------------- | ------------------------------------------ | --------------------------------------- | ------------------------------------------------------- |
| Enterarse de un cambio | **Avisos de GitHub y un repaso** (elegida) | Al momento, y nada se pierde            | Dos vías que mantener                                   |
| Enterarse de un cambio | Solo avisos                                | Menos código                            | GitHub no reenvía los que fallan; en local no llegan    |
| Enterarse de un cambio | Solo repaso                                | Sin entrada pública                     | Siempre llega tarde                                     |
| Al llegar a 200 mapas  | **Borrar el más antiguo** (elegida)        | El mapa sigue al día y la base no crece | Se pierde el historial más viejo                        |
| Al llegar a 200 mapas  | Parar, como hasta ahora                    | No borra nada                           | Con 10 cambios al día, deja de actualizarse en 20 días  |
| Probar en local        | **Con el repaso** (elegida)                | No abre el ordenador a internet         | El aviso real se prueba al publicar                     |
| Probar en local        | Un túnel o un reenvío de avisos            | Prueba el aviso real                    | Expone el ordenador o pasa los avisos por otro servicio |

## Decisión

Diseño K1–K8 aprobado por Jorge el 2026-12-25.

- **K1 Dos vías:** el aviso de GitHub y un repaso periódico que pregunta por el último commit.
- **K2 Rama:** solo la rama por defecto.
- **K3 Descanso:** el primer cambio se analiza enseguida; después, como mucho un análisis automático
  cada 5 minutos por proyecto, siempre con el último commit. Pedirlo a mano se salta el descanso.
- **K4 Historial:** con 200 mapas, uno automático sustituye al más antiguo, en la misma transacción.
  Una subida de la CLI se sigue rechazando.
- **K5 Permiso retirado:** se conserva el mapa y se avisa. Si quitaron el repositorio o la app, un
  dueño lo vuelve a conectar; si solo la suspendieron, se reanuda sola.
- **K6 Mapa abierto:** se avisa de que hay uno más nuevo; no se cambia solo.
- **K7 Sin interruptor** por proyecto: para pararlo, se desconecta el repositorio.
- **K8 En local** se prueba con el repaso, sin túnel.

### Detalles

- **Repaso** (`src/jobs/refresher.ts`): al arrancar y cada `ANALYSIS_REFRESH_MINUTES` (5 por defecto;
  0 lo apaga). Son tres peticiones a GitHub por repositorio y no lanza ningún proceso.
- **Código nuevo** es un commit distinto del último que se intentó, guardado con el repositorio. Así
  uno que siempre falla no se repite sin fin. Si el fallo fue de GitHub, se olvida y se reintenta.
- **Cambio durante un análisis:** queda marcado y se repite al terminar, tras el descanso. Si llega
  antes de que el proceso pida su trabajo, ya va incluido.
- **RLS:** el ámbito de la cola puede leer los repositorios conectados de todos los workspaces, pero
  no cambiarlos. Cada trabajo se crea en el ámbito de su workspace.
- **Permiso:** GitHub responde 403 con la app suspendida y 404 o 422 si la quitaron o quitaron el
  repositorio. Se apunta al preguntar, no por lo que diga un aviso, así que también lo ve el repaso.
  Quitado, no se pregunta ni se analiza más hasta que un dueño lo conecta otra vez con su propia lista
  de GitHub; vuelve a su proyecto, con su historial.
- **Avisos** (`src/routes/webhook.ts`): `POST /v1/github/webhook`, solo con
  `GITHUB_APP_WEBHOOK_SECRET`. La firma se comprueba sobre los bytes recibidos y en tiempo constante;
  5 MB como mucho. Se usan `push`, `installation` e `installation_repositories`. Responde a los 7
  segundos aunque no haya terminado, porque GitHub da por fallido lo que tarda más de 10.
  <<<<<<< HEAD
- **Web:** mientras espera el descanso dice a qué hora se analizará y deja adelantarlo. Con un mapa
  abierto, pregunta cada minuto si hay uno más nuevo, solo con la pestaña a la vista; al abrirlo
  conserva la vista de la URL.
  \=======

> > > > > > > origin/develop

- **Cambia G5:** un aviso solo despierta; el commit y el permiso se preguntan a GitHub. Uno repetido no
  cambia nada, así que no se guarda su número.

## Consecuencias

- El repaso y la espera usan temporizadores de la API. En Cloud Run, que la apaga sin tráfico, hará
  falta Cloud Scheduler; se escribe con el lanzador de la nube (J4 del ADR-056).
- El historial de la fase 8 cubre como mucho los últimos 200 mapas de cada proyecto.
