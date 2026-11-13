DO $$ DECLARE name text; BEGIN
 FOR name IN SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE m.roleid='pulse_runtime'::regrole LOOP
 EXECUTE format('ALTER ROLE %I INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS',name);
 END LOOP;
END $$;
