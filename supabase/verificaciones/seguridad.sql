-- =============================================================================
-- Verificación de seguridad — SOLO LECTURA (no modifica nada).
-- Se ejecuta en el SQL Editor del proyecto en la nube después de `db push`,
-- y cada vez que se apliquen migraciones nuevas. Todas las filas deben dar
-- ok = true. Equivale a la prueba pgTAP 00_seguridad_base, sin instalar pgTAP.
-- =============================================================================
select comprobacion, ok
from (
  values
    ('01. anon no usa el esquema app', not has_schema_privilege('anon', 'app', 'USAGE')),
    ('02. authenticated no usa el esquema app', not has_schema_privilege('authenticated', 'app', 'USAGE')),
    ('03. anon no usa el esquema api', not has_schema_privilege('anon', 'api', 'USAGE')),
    ('04. authenticated usa el esquema api', has_schema_privilege('authenticated', 'api', 'USAGE')),
    ('05. ninguna tabla de app/api con privilegios para roles de la aplicación',
      not exists (select 1 from information_schema.role_table_grants
                   where table_schema in ('app', 'api')
                     and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role'))),
    ('06. todas las tablas de app con RLS',
      not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'app' and c.relkind in ('r', 'p') and not c.relrowsecurity)),
    ('07. ninguna función de app ejecutable por roles de la aplicación',
      not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'app'
                     and (has_function_privilege('anon', p.oid, 'EXECUTE')
                       or has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       or has_function_privilege('service_role', p.oid, 'EXECUTE')))),
    ('08. ninguna función de api ejecutable por anon',
      not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'EXECUTE'))),
    ('09. todas las funciones de api son SECURITY DEFINER',
      not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'api' and not p.prosecdef)),
    ('10. todas las funciones de app/api fijan search_path',
      not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname in ('app', 'api')
                     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
                                      where cfg like 'search_path=%'))),
    ('11. existe la fila institucional', (select count(*) = 1 from app.institucion)),
    ('12. zona horaria America/Lima', (select zona_horaria = 'America/Lima' from app.institucion))
) as v(comprobacion, ok)
order by 1;
