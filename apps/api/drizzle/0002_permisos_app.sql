-- Permisos del rol de la API (ADR-035, E6). Las migraciones las aplica el dueño del esquema
-- (infra_map_owner); la API se conecta como infra_map_app, que solo lee y escribe datos: sin DDL.
-- Los privilegios por defecto cubren las tablas que creen las migraciones siguientes.
-- Si el rol no existe (tests, desarrollo local), no se hace nada.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infra_map_app') THEN
    GRANT USAGE ON SCHEMA public TO infra_map_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO infra_map_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO infra_map_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO infra_map_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO infra_map_app;
  END IF;
END
$$;
