# ADR-009: Línea base de seguridad

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

Infra Map lee repositorios ajenos y muestra lo que encuentra. Eso convierte al repo analizado en **entrada no confiable**: puede traer código malicioso, archivos enormes, symlinks fuera del repo, secretos o texto pensado para inyectar HTML. Además el monorepo depende de paquetes npm (riesgo de cadena de suministro). Se fijan reglas mínimas desde el inicio, más baratas que corregirlas después.

## Opciones consideradas

| Opción                                                    | A favor                                                              | En contra                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| **Reglas desde la fase 1, aplicadas por CI y por diseño** | Evita deuda de seguridad; la mayoría cuesta minutos de configuración | Algo de fricción inicial                                    |
| Endurecer en la fase 7 (SaaS)                             | Menos trabajo ahora                                                  | Hábitos y formato de datos ya fijados; corregir es más caro |

## Decisión

**Analizador**

- Nunca ejecuta código del repo analizado: sin `install`, scripts, `eval` ni `require` de archivos del repo. Solo lee archivos.
- No sigue symlinks fuera de la raíz; límites de tamaño por archivo, número de archivos y tiempo total.
- Parsers seguros (YAML sin tipos personalizados, JSON estricto).
- Los hallazgos de secretos guardan **ubicación y tipo, nunca el valor**: `graph.json` no puede contener secretos.
- Fase 7: cada análisis corre en un contenedor efímero, sin credenciales, con red restringida y como usuario sin privilegios.

**Web**

- Todo texto del grafo es no confiable: sin `dangerouslySetInnerHTML`; URLs del grafo solo `http(s)`.
- Content Security Policy estricta en el hosting.

**API (fase 6+)**

- Toda entrada validada con el esquema (TypeBox); tamaño máximo de `graph.json`.
- Toda consulta filtra por `workspace_id` (aislamiento entre clientes); evaluar Row Level Security.
- Tokens de API guardados con hash; rate limit, cabeceras de seguridad y CORS restringido al dominio de la web.

**Repo y cadena de suministro**

- Secretos solo en variables de entorno / secretos de GitHub; `.env` en `.gitignore`; solo se versiona `.env.example`.
- Lockfile congelado en CI (por defecto en pnpm 12); scripts de instalación bloqueados salvo lista explícita (`allowBuilds` + `strictDepBuilds`; en pnpm ≥ 11 reemplaza a `onlyBuiltDependencies`); demora de 1 día para versiones recién publicadas (`minimumReleaseAge`); `trustPolicy: no-downgrade` y `blockExoticSubdeps`. Configurado en `pnpm-workspace.yaml`.
- Dependabot + `pnpm audit` en CI; CodeQL; secret scanning con push protection en GitHub.
- GitHub Actions con `permissions` mínimos y acciones fijadas por SHA.
- `main` protegida: solo por PR con CI en verde.
- `SECURITY.md` con cómo reportar vulnerabilidades.
- **gitleaks** en hook pre-commit y en CI, sea cual sea la visibilidad ([ADR-010](010-visibilidad-licencia.md)).
- Si el repo es **privado**, CodeQL y secret scanning de GitHub requieren plan de pago (y la protección de ramas, GitHub Pro en cuentas personales). Equivalentes gratuitos: **gitleaks** (hook de lefthook + CI) y **Semgrep CE** en CI.

## Consecuencias

- La configuración de repo y CI entra en la fase 1 (tarea 1.7).
- Las reglas del analizador se verifican con tests (fixtures con symlinks, archivos gigantes y secretos falsos) en la fase 3.
- Las reglas de API y aislamiento se revisan al escribir los ADRs diferidos de la fase 7 (auth, worker).
