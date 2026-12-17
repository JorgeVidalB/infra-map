/**
 * Reglas de Go que faltan en el catálogo de `stack-analyser` (tarea 6A.2, ADR-039, G2).
 *
 * El catálogo trae ~170 reglas de Go (SDKs de AWS y Google Cloud, GORM, Stripe…), pero no los
 * frameworks web ni los drivers más comunes: sin ellas una API Gin saldría como `module`. Como en
 * `python-extra.ts`, la tabla es corta a propósito y un test comprueba que no duplica el catálogo.
 * Las claves son rutas de módulo sin versión mayor (`goModuleBase`).
 */
import type { TechInfo } from "./catalog.ts";

/** Tecnologías que el catálogo no tiene. Las claves no deben existir en él. */
export const GO_EXTRA_TECHS: Readonly<Record<string, Omit<TechInfo, "key">>> = {
  gin: { name: "Gin", type: "framework" },
  echo: { name: "Echo", type: "framework" },
  fiber: { name: "Fiber", type: "framework" },
  chi: { name: "chi", type: "framework" },
  grpc: { name: "gRPC", type: "framework" },
};

/** Módulo de Go (sin versión mayor) → clave de tecnología (del catálogo o de `GO_EXTRA_TECHS`). */
export const GO_EXTRA_DEPENDENCIES: Readonly<Record<string, string>> = {
  "github.com/gin-gonic/gin": "gin",
  "github.com/labstack/echo": "echo",
  "github.com/gofiber/fiber": "fiber",
  "github.com/go-chi/chi": "chi",
  "google.golang.org/grpc": "grpc",
  "github.com/jackc/pgx": "postgresql",
  "github.com/lib/pq": "postgresql",
  "github.com/redis/go-redis": "redis",
  "github.com/go-redis/redis": "redis",
  "github.com/go-sql-driver/mysql": "mysql",
};
