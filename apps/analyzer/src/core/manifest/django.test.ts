import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { detectDjangoSettings } from "./django.ts";

describe("detectDjangoSettings (tarea 3.5, ADR-017, G4)", () => {
  it("motores de base de datos y cachés de la lista cerrada, sin copiar valores", () => {
    const text = [
      `SECRET_KEY = "${FAKE_SECRET}"`,
      "DATABASES = {",
      `    "default": {"ENGINE": "django.db.backends.postgresql", "PASSWORD": "${FAKE_SECRET}"},`,
      "    'legacy': {'ENGINE': 'django.db.backends.sqlite3'},",
      "}",
      'CACHES = {"default": {"BACKEND": "django_redis.cache.RedisCache"}}',
      '# "django.db.backends.mysql"',
      "    # 'django.core.cache.backends.memcached.PyMemcacheCache'",
    ].join("\n");
    expect(detectDjangoSettings(text)).toEqual(["postgresql", "sqlite", "redis"]);
  });

  it("variantes: psycopg2, GIS, caché de Django", () => {
    expect(
      detectDjangoSettings(
        "E='django.db.backends.postgresql_psycopg2'\nB='django.core.cache.backends.redis.RedisCache'",
      ),
    ).toEqual(["postgresql", "redis"]);
    expect(detectDjangoSettings('"django.contrib.gis.db.backends.postgis"')).toEqual([
      "postgresql",
    ]);
  });

  it("sin comillas o como parte de otro texto no cuenta; entrada grande termina rápido", () => {
    expect(detectDjangoSettings("ENGINE = django.db.backends.mysql")).toEqual([]);
    expect(detectDjangoSettings("x = 'mi-django.db.backends.mysql'")).toEqual([]);
    const start = performance.now();
    detectDjangoSettings(`'${"django.db.backends.".repeat(50_000)}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
