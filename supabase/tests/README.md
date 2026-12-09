# Pruebas de la base (SQL)

Se corren contra un PostgreSQL local, nunca contra la base de verdad.

```bash
cd supabase/tests
./correr.sh ../../../Casarecce-web/supabase/migrations
```

`correr.sh` crea una base nueva, imita lo de Supabase (`00_simulacion_supabase.sql`: auth, roles, pg_cron, pg_net),
aplica las migraciones de la web y de la caja, corre `pruebas.sql` (más de 80 comprobaciones) y borra la base al terminar.
Si algo no da lo esperado, corta y muestra `FALLA: <qué se probaba>`.
