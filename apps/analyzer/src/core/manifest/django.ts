/**
 * Heurística sobre `settings.py` de Django (tarea 3.5, ADR-017, G4).
 *
 * `settings.py` es código Python del repo analizado: **nunca se ejecuta** (ADR-009). Tampoco se
 * interpreta: solo se buscan literales de una lista cerrada (motores de base de datos y backends
 * de caché) entre comillas, con `includes`, sin expresiones regulares. Lo único que sale es la
 * clave de tecnología de la lista; ningún valor del archivo (`SECRET_KEY`, `DATABASES`…).
 *
 * Limitaciones conocidas: no distingue ramas `if`, strings multilínea ni bloques comentados con
 * `"""`; y no ve el motor si llega por variable de entorno (`dj-database-url`).
 */

/** Prefijo de un literal (sin comillas) → clave de tecnología del catálogo. */
const DJANGO_LITERALS: readonly (readonly [string, string])[] = [
  // Motores de `DATABASES[...]["ENGINE"]`. El prefijo cubre `postgresql_psycopg2`.
  ["django.db.backends.postgresql", "postgresql"],
  ["django.contrib.gis.db.backends.postgis", "postgresql"],
  ["django.db.backends.mysql", "mysql"],
  ["django.contrib.gis.db.backends.mysql", "mysql"],
  ["django.db.backends.sqlite3", "sqlite"],
  ["django.contrib.gis.db.backends.spatialite", "sqlite"],
  // Backends de `CACHES`.
  ["django.core.cache.backends.redis", "redis"],
  ["django_redis.cache", "redis"],
  ["django.core.cache.backends.memcached", "memcached"],
];

/**
 * Claves de tecnología que aparecen en un `settings.py`, sin repetir y en orden fijo. Se saltan
 * las líneas comentadas con `#`.
 */
export function detectDjangoSettings(text: string): string[] {
  const keys = new Set<string>();
  for (const line of text.split("\n")) {
    if (line.trimStart().startsWith("#")) continue;
    for (const [literal, key] of DJANGO_LITERALS) {
      if (keys.has(key)) continue;
      if (line.includes(`"${literal}`) || line.includes(`'${literal}`)) keys.add(key);
    }
  }
  return DJANGO_LITERALS.map(([, key]) => key).filter((key, i, all) => {
    return keys.has(key) && all.indexOf(key) === i;
  });
}
