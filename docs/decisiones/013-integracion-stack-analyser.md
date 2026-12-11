# ADR-013: Integración de `@specfy/stack-analyser`

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

[ADR-003](003-analizador.md) eligió `stack-analyser` (MIT) para detectar tecnologías, detrás de un adaptador. Antes de la tarea 3.2 se evaluó la versión 1.27.6, instalada en una carpeta desechable con las políticas de pnpm del proyecto:

- **Mantenimiento:** última versión el 2026-01-18, con provenance SLSA. La nota de la fase 0 ("sin publicar desde nov-2023") era incorrecta: esa fecha es la de la 1.8.1. El repo no está archivado.
- **Políticas de pnpm:** pasa `strictDepBuilds`, `trustPolicy`, `minimumReleaseAge` y `blockExoticSubdeps`. No pide scripts de instalación.
- **Dependencias:** 12 directas, con versión exacta; 42 paquetes y 14 MB.
- **Auditoría** (npm público): 24 avisos (9 altos). Casi todos están en `undici` y `@fastify/busboy`, que llegan por `@actions/core`. Ese paquete solo lo usa el punto de entrada de GitHub Action y no se carga al usar la librería (comprobado interceptando los imports). Los que sí se cargan son:
  - `yaml` 2.8.0: desbordamiento de pila con YAML muy anidado. Afecta, porque parsearía entrada no confiable.
  - `nanoid`: no aplica, porque su alfabeto y su tamaño son fijos.
- **Parsers internos:** `@iarna/toml` no tiene cambios desde 2020 y `@cdktf/hcl2json` viene de cdktf, que está archivado.
- **Lectura de archivos:** su `FSProvider` lee sin límite de tamaño y sigue symlinks de archivos. Acepta un provider propio.
- **Determinismo:** asigna ids aleatorios (`nanoid`) a sus componentes.
- **Lo que aporta:** un catálogo de 743 tecnologías con API sin acceso a disco: `dependencies.detect(nombres, tipo)` y `tech.detectInFileList(archivos)`.

## Opciones consideradas

| Opción                                                                                                             | A favor                                                                                                     | En contra                                                                                     |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **A) Solo el catálogo**: nuestros detectores parsean los manifiestos y le pasan nombres de dependencias y archivos | El contenido no confiable no llega a sus parsers; ids deterministas; reemplazable tocando solo el adaptador | Se pierde su inferencia de componentes (docker-compose, Terraform), que se escribe en 3.3–3.5 |
| B) Su `analyser` completo con un provider propio con límites                                                       | Más detección desde el inicio                                                                               | Entrada no confiable en parsers poco mantenidos; ids aleatorios; salida difícil de mapear     |
| C) Copiar sus reglas al repo con un script (MIT, con aviso)                                                        | Cero dependencias en ejecución                                                                              | Mantener el script y sincronizar las reglas a mano                                            |
| D) No usarlo                                                                                                       | Control total                                                                                               | Rehacer 743 reglas                                                                            |

## Decisión

**Opción A.**

- `@specfy/stack-analyser` se fija en versión exacta (1.27.6) como dependencia de `apps/analyzer`.
- Solo se importa desde un adaptador (`core/tech/`), que expone una interfaz propia `TechCatalog`: dados nombres de dependencias y un ecosistema (npm, python…), o una lista de archivos, devuelve tecnologías. Ningún detector importa el paquete directamente.
- El adaptador nunca usa `analyser`, `FSProvider` ni sus ids.
- `overrides` en `pnpm-workspace.yaml` con las versiones corregidas de `yaml` (≥2.8.3), `nanoid` (≥5.1.16), `undici` y `@fastify/busboy`, para que `pnpm audit` quede limpio sin excepciones. El salto de versión mayor de `undici` no afecta en ejecución, porque ese código no se carga.
- Su logger (`consola`) no debe escribir en stdout, que queda reservado para el grafo. Se comprueba con un test en la 3.2.

## Consecuencias

- La superficie expuesta a entrada no confiable son nuestros parsers (JSON estricto y YAML sin tipos personalizados), con los límites de [ADR-012](012-pipeline-analizador.md).
- Si el paquete se abandona o los overrides dan problemas, se pasa a la opción C sin tocar los detectores.
- Dependabot vigila la dependencia; cada actualización revisa los overrides.
- La dependencia y los overrides se agregan en la tarea 3.2, junto con el adaptador y sus tests.

> **Nota (2026-12-10, tarea 3.2):** los overrides se limitan a los rangos vulnerables (ej. `undici@<6.29.1`) para no tocar otras copias, como `undici` 8 o `nanoid` 3. `undici` se mantiene en la rama 6 (6.29.2), sin salto de versión mayor. Esa versión ya no depende de `@fastify/busboy`, que sale del árbol: no hace falta su override. Los usos del paquete se detallan en [ADR-014](014-detector-package-json.md).
