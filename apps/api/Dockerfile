# Imagen de la API (ADR-035, E4). Se construye desde la raíz del monorepo:
#   docker build -f apps/api/Dockerfile .
# - Build: instala solo la API y sus dependencias, la empaqueta (tsdown) y saca las dependencias
#   de producción con `pnpm deploy --prod`.
# - Final: distroless (sin shell ni gestor de paquetes), usuario sin privilegios, solo `dist/`,
#   `drizzle/` y `node_modules` de producción. Las dos imágenes base van fijadas por digest, en
#   Debian 13: la variante de Debian 12 de distroless traía glibc y OpenSSL sin parchear.
# El mismo contenedor sirve la API (`dist/server.mjs`) y, en el job de Cloud Run, las migraciones
# (`dist/migrate.mjs`).

FROM node:24-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS build
ENV CI=1 \
    LEFTHOOK=0 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
RUN corepack enable
COPY . .
# `--ignore-scripts`: ni el `prepare` de la raíz (lefthook) ni scripts de dependencias.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@infra-map/api..." \
 && pnpm --filter @infra-map/api build \
 && pnpm --filter @infra-map/api deploy --prod --ignore-scripts /out

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/drizzle ./drizzle
USER nonroot
EXPOSE 8080
CMD ["dist/server.mjs"]
