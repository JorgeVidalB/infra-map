# ADR-047: Informe en lenguaje simple con semáforo

- **Estado:** Aceptada
- **Fecha:** 2026-12-24

## Contexto

Tarea 6B.1. El mapa y sus hallazgos están escritos para quien programa. Quien encarga un producto
necesita saber si su proyecto está bien, qué va primero, cómo se arregla y quién lo hace. El
analizador ya da hallazgos con `ruleId` y severidad, y la cobertura dice qué no se entendió
([ADR-038](038-cobertura-honesta.md)).

## Opciones consideradas

1. **Calcular el informe en la web con un catálogo fijo** (✅): sin cambio de contrato, sirve para
   los grafos ya generados, no cuesta nada y no envía código a nadie.
2. **Calcularlo en la CLI:** serviría fuera de la web, pero cambia el contrato y obliga a regenerar
   los grafos.
3. **Textos escritos por una IA:** más a medida, con coste y dudas de privacidad; el LLM está
   aplazado a la 7.1.

## Decisión

Diseño F1–F8, aprobado por Jorge el 2026-12-24:

- **F1 · Dónde:** `buildReport` (`apps/web/src/graph/report.ts`) corre en el worker al cargar el
  grafo y viaja en `GraphInfo`, con topes de problemas y de lugares.
- **F2 · Problema:** los avisos (`warn` y `error`) de una misma regla, con los lugares donde aparece.
- **F3 · Textos:** `report-cards.ts` tiene una ficha por regla: qué pasa, por qué importa, cómo se
  arregla y quién lo hace. Sin ficha (otro productor) se muestra el mensaje original; un aviso nunca
  se oculta. Lo que es una sospecha dice "revisa si…".
- **F4 · Niveles y color:** urgente (rojo), importante (amarillo) y mejora (no quita el verde). Un
  `error` es siempre urgente; un `warn` toma el nivel de su ficha y, sin ficha, es importante.
- **F5 · Honestidad:** el verde dice "no encontramos problemas en lo que revisamos". Sin problemas
  pero con el análisis incompleto o sin cobertura, gris. Lo que no se entendió siempre se lista.
  > **Nota (2026-12-29):** el [ADR-067](067-falso-verde.md) cambia el texto del verde y cuándo sale gris.
- **F6 · Orden:** nivel, seguridad primero, más lugares primero; el mismo grafo da el mismo orden.
- **F7 · Pantalla:** pestañas "Informe" y "Mapa". Se abre el informe, salvo que el enlace lleve una
  vista, un nodo o una lente; `?pantalla=mapa` abre el mapa en la raíz. "Ver en el mapa" selecciona
  el nodo y quita la lente.
- **F8 · Regla sin ficha, imposible:** `@infra-map/graph-schema/alert-rules` lista las reglas que
  pueden avisar. El analizador no compila si avisa con una que no está (`RuleVerdict`), y la web no
  compila si a una le falta la ficha. Sustituye al test que se propuso: el fallo sale antes y no
  depende de leer el código de otro paquete.

## Consecuencias

- En los repos reales de las fixtures: 1 en rojo, 1 en amarillo y 3 en verde con mejoras. La
  plantilla de FastAPI pasa de 22 avisos a 7 (4 problemas y 3 mejoras).
- Un enlace a la raíz de un ejemplo o proyecto abre ahora el informe y no el mapa.
- El informe hereda los falsos positivos del analizador; afinar las reglas es otra tarea.
- `alert-rules` no es parte del esquema: `ruleId` sigue siendo texto libre y el contrato no cambia
  de versión.
- Fuera de esta tarea: exportar a PDF y crear tareas desde un problema.
