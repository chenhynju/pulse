-- PostgreSQL 16 membership INHERIT options are independent of ALTER ROLE INHERIT.
DO $$ DECLARE name text; BEGIN
 FOR name IN SELECT r.rolname FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE m.roleid='pulse_runtime'::regrole LOOP
 EXECUTE format('GRANT pulse_runtime TO %I WITH INHERIT TRUE',name);
 END LOOP;
END $$;
