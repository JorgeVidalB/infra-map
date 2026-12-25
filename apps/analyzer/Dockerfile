# Imagen del análisis en la nube (ADR-058, P3). Se construye desde la raíz del monorepo:
#   docker build -f apps/analyzer/Dockerfile .
# Como la de la API (apps/api/Dockerfile): distroless, sin privilegios y con las bases por digest. Sin la
# CLI: solo el proceso que descarga y analiza un repositorio.

FROM node:24-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS build
ENV CI=1 \
    LEFTHOOK=0 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
RUN corepack enable
COPY . .
# `--ignore-scripts`: las gramáticas de tree-sitter solo aportan su .wasm.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@infra-map/analyzer..." \
 && pnpm --filter @infra-map/analyzer build \
 && pnpm --filter @infra-map/analyzer deploy --prod --ignore-scripts /out
# De las gramáticas solo se usa el .wasm: fuera su código C y sus módulos nativos (unos 200 MB).
RUN find /out/node_modules/.pnpm -type d -path '*tree-sitter*' \
  \( -name src -o -name prebuilds -o -name bindings \) -prune -exec rm -rf {} +

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/analyzer/dist ./dist
USER nonroot
# El modelo de permisos de Node, como en local (ADR-056, J5): solo lee el programa y escribe en /tmp.
CMD ["--permission", "--allow-fs-read=/app", "--allow-fs-read=/tmp", "--allow-fs-write=/tmp", "dist/worker/cloud.mjs"]
