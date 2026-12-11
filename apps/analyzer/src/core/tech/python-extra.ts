/**
 * Reglas Python que faltan en el catálogo de `stack-analyser` (tarea 3.5, ADR-017, G5).
 *
 * El catálogo trae ~130 reglas Python y no reconoce Flask, FastAPI ni los drivers más comunes
 * (psycopg, redis…): sin ellas una API Flask saldría como `module`. Esta tabla es corta a
 * propósito. Un test comprueba que ninguna entrada duplica el catálogo: si una versión nueva
 * de `stack-analyser` la añade, se borra de aquí.
 */
import type { TechInfo } from "./catalog.ts";

/** Tecnologías que el catálogo no tiene. Las claves no deben existir en él. */
export const PYTHON_EXTRA_TECHS: Readonly<Record<string, Omit<TechInfo, "key">>> = {
  fastapi: { name: "FastAPI", type: "framework" },
  flask: { name: "Flask", type: "framework" },
  uv: { name: "uv", type: "package_manager" },
};

/**
 * Paquete de PyPI (normalizado, PEP 503) → clave de tecnología. La clave es del catálogo o de
 * `PYTHON_EXTRA_TECHS`.
 */
export const PYTHON_EXTRA_DEPENDENCIES: Readonly<Record<string, string>> = {
  aiomysql: "mysql",
  asyncpg: "postgresql",
  boto3: "aws",
  "confluent-kafka": "apache_kafka",
  "django-redis": "redis",
  fastapi: "fastapi",
  flask: "flask",
  "kafka-python": "apache_kafka",
  motor: "mongodb",
  pika: "rabbitmq",
  psycopg: "postgresql",
  "psycopg-binary": "postgresql",
  psycopg2: "postgresql",
  "psycopg2-binary": "postgresql",
  redis: "redis",
};
