-- Prisma DateTime columns here store UTC in timestamp-without-time-zone columns.
-- Explicit conversion prevents the server's Asia/Shanghai timezone shifting public windows.
DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('pulse_public_status(text)'::regprocedure) INTO definition;
 definition:=replace(definition,'w.starts_at<=now()','(w.starts_at AT TIME ZONE ''UTC'')<=now()');
 definition:=replace(definition,'w.ends_at>now()','(w.ends_at AT TIME ZONE ''UTC'')>now()');
 definition:=replace(definition,'t.last_checked_at<now()','(t.last_checked_at AT TIME ZONE ''UTC'')<now()');
 definition:=replace(definition,'''lastCheckedAt'',t.last_checked_at','''lastCheckedAt'',t.last_checked_at AT TIME ZONE ''UTC''');
 definition:=replace(definition,'''startedAt'',i.started_at','''startedAt'',i.started_at AT TIME ZONE ''UTC''');
 definition:=replace(definition,'''resolvedAt'',i.resolved_at','''resolvedAt'',i.resolved_at AT TIME ZONE ''UTC''');
 definition:=replace(definition,'i.started_at>now()','(i.started_at AT TIME ZONE ''UTC'')>now()');
 EXECUTE definition;
END $$;
