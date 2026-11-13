-- Preserve all probe data; enforce direct partition isolation.
CREATE OR REPLACE FUNCTION pulse_create_monthly_partition(target_time TIMESTAMPTZ)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
    partition_name TEXT;
    month_start TIMESTAMPTZ;
    next_start TIMESTAMPTZ;
BEGIN
    month_start := date_trunc('month', target_time);
    next_start := month_start + INTERVAL '1 month';
    partition_name := 'mon_probe_result_' || to_char(month_start, 'YYYY_MM');
    IF to_regclass(format('%I.%I', current_schema(), partition_name)) IS NULL THEN
        EXECUTE format('CREATE TABLE %I PARTITION OF mon_probe_result FOR VALUES FROM (%L) TO (%L)', partition_name, month_start, next_start);
    END IF;
    -- Direct child access does NOT inherit parent RLS.
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', partition_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', partition_name);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = partition_name AND policyname = 'tenant_isolation') THEN
        EXECUTE format($policy$CREATE POLICY tenant_isolation ON %I
          USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text OR current_setting('app.probe_maintenance', true) = 'on')
          WITH CHECK (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text OR current_setting('app.probe_maintenance', true) = 'on')$policy$, partition_name);
    END IF;
    RETURN partition_name;
END;
$$;

DO $$
DECLARE child regclass;
BEGIN
  FOR child IN SELECT inhrelid::regclass FROM pg_inherits WHERE inhparent = 'mon_probe_result'::regclass LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', child);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', child);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', child);
    EXECUTE format($policy$CREATE POLICY tenant_isolation ON %s
      USING (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text OR current_setting('app.probe_maintenance', true) = 'on')
      WITH CHECK (organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text OR current_setting('app.probe_maintenance', true) = 'on')$policy$, child);
  END LOOP;
END;
$$;
