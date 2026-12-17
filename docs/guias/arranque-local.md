# Arranque local

## Requisitos

- **Node 24** (ver `.nvmrc`; con nvm: `nvm use`).
- **pnpm 12**, fijado en `package.json` (`packageManager`). Se obtiene con corepack: `corepack enable`.
- **git**.

## Instalación

```sh
pnpm install          # instala dependencias y los hooks de git (lefthook)
pnpm tools:gitleaks   # descarga gitleaks a .tools/bin con checksum verificado
```

pnpm está configurado para seguridad de la cadena de suministro (`pnpm-workspace.yaml`):

- No instala versiones publicadas hace menos de 1 día (`minimumReleaseAge`).
- Bloquea scripts de instalación no aprobados (`strictDepBuilds`, `allowBuilds`). Si una dependencia nueva lo pide, la instalación falla: revisa qué hace y decide con `pnpm approve`.
- Usa siempre el registro público de npm (`.npmrc` del proyecto), aunque tu `~/.npmrc` apunte a otro (ej. un registro privado del trabajo). Así local y CI resuelven igual y `pnpm audit` funciona.

## Comandos

| Comando                                                              | Qué hace                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm check`                                                         | Formato, lint, tipos, tests y build de todo (lo mismo que la CI)  |
| `pnpm dev`                                                           | Levanta todas las apps en modo desarrollo                         |
| `pnpm --filter @infra-map/web dev`                                   | Solo la web (http://localhost:5173)                               |
| `pnpm --filter @infra-map/web preview`                               | Sirve el build de la web con la CSP de producción (`_headers`)    |
| `pnpm --filter @infra-map/analyzer dev --help`                       | CLI desde el código fuente                                        |
| `pnpm --filter @infra-map/api dev`                                   | API en http://127.0.0.1:3000 (`GET /health`); no necesita base    |
| `pnpm --filter @infra-map/api db:generate`                           | Genera el SQL de una migración tras cambiar `src/db/schema.ts`    |
| `DATABASE_URL=… pnpm --filter @infra-map/api db:migrate`             | Aplica las migraciones pendientes a esa base                      |
| `pnpm --filter @infra-map/api admin bootstrap --workspace <nombre>`  | Crea un workspace y su primer token (se muestra una vez)          |
| `pnpm --filter @infra-map/api openapi`                               | Regenera `docs/api/openapi.json` tras cambiar rutas               |
| `pnpm build`                                                         | Build de producción (`dist/` en cada app)                         |
| `node apps/analyzer/dist/cli.mjs --version`                          | CLI compilada                                                     |
| `pnpm --filter @infra-map/analyzer dev analyze <ruta> -o graph.json` | Analiza un repo (solo lee archivos; límites en `--help`)          |
| `pnpm --filter @infra-map/analyzer real-repos`                       | Regenera las fixtures de repos reales (descarga a `.tools/real/`) |
| `pnpm format`                                                        | Formatea todo con oxfmt                                           |
| `pnpm secrets:scan`                                                  | Busca secretos en todo el historial de git                        |

## Hooks de git

- **pre-commit:** gitleaks sobre lo staged, oxfmt y oxlint sobre los archivos cambiados.
- **commit-msg:** commitlint (Conventional Commits).

## Problemas comunes

- **`pnpm` se queda colgado o usa otra versión:** hay un pnpm global distinto al fijado en `packageManager`. Ejecuta `corepack enable` (reemplaza el `pnpm` global por el shim de corepack) o usa `corepack pnpm …`. Los hooks de git no se ven afectados: usan `node_modules/.bin` directamente.

## Dónde queda cada cosa

Todo lo del proyecto vive en esta carpeta (`node_modules/`, `dist/`, `.turbo/`, `.tools/`). Fuera de ella solo quedan las cachés globales estándar: el store de pnpm y la descarga de pnpm hecha por corepack.
