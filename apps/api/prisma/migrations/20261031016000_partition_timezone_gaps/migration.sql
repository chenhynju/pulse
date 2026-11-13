-- Preserve existing UTC+8 partitions and bridge gaps when future partitions use UTC.
CREATE OR REPLACE FUNCTION pulse_prepare_partitions() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp SET timezone='UTC' AS $$
DECLARE gap record; name text;
BEGIN
 PERFORM pg_advisory_xact_lock(7271981031);
 PERFORM pulse_create_monthly_partition(now());
 PERFORM pulse_create_monthly_partition(now()+interval '1 month');
 PERFORM pulse_create_monthly_partition(now()+interval '2 months');
 FOR gap IN
  WITH bounds AS (SELECT
   (regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$FROM \('([^']+)'\)$rx$))[1]::timestamptz AS start_at,
   (regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$TO \('([^']+)'\)$rx$))[1]::timestamptz AS end_at
   FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE i.inhparent='mon_probe_result'::regclass),
  gaps AS (SELECT end_at,lead(start_at) OVER(ORDER BY start_at) AS next_at FROM bounds)
  SELECT * FROM gaps WHERE end_at<next_at
 LOOP
  name:='mon_probe_result_gap_'||to_char(gap.end_at,'YYYYMMDD_HH24MISS');
  EXECUTE format('CREATE TABLE %I PARTITION OF mon_probe_result FOR VALUES FROM (%L) TO (%L)',name,gap.end_at,gap.next_at);
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
  EXECUTE format($policy$CREATE POLICY tenant_isolation ON %I USING(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on') WITH CHECK(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on')$policy$,name);
 END LOOP;
END $$;
SELECT pulse_prepare_partitions();
CREATE OR REPLACE FUNCTION pulse_drop_partitions_before(before_time timestamptz) RETURNS integer
LANGUAGE plpgsql SET timezone='UTC' AS $$
DECLARE item record; total integer:=0; BEGIN
 FOR item IN SELECT c.relname,
  (regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$TO \('([^']+)'\)$rx$))[1]::timestamptz AS end_at
  FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE i.inhparent='mon_probe_result'::regclass
 LOOP
  IF item.end_at<=before_time THEN EXECUTE format('DROP TABLE %I',item.relname);total:=total+1;END IF;
 END LOOP;
 RETURN total;
END $$;
REVOKE ALL ON FUNCTION pulse_drop_partitions_before(timestamptz) FROM PUBLIC;
