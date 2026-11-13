CREATE OR REPLACE FUNCTION public.pulse_drop_partitions_before(before_time timestamptz) RETURNS integer
LANGUAGE plpgsql SET timezone='UTC' SET search_path=pg_catalog,public AS $$
DECLARE item record; total integer:=0; BEGIN
 IF before_time>date_trunc('month',now())-interval '1 month' THEN
  RAISE EXCEPTION 'Retention cutoff must preserve current and previous calendar month';
 END IF;
 FOR item IN SELECT c.relname,
  (regexp_match(pg_get_expr(c.relpartbound,c.oid),$rx$TO [(]'([^']+)'$rx$))[1]::timestamptz AS end_at
  FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid WHERE i.inhparent='public.mon_probe_result'::regclass
 LOOP
  IF item.end_at IS NULL THEN RAISE EXCEPTION 'Cannot parse partition boundary'; END IF;
  IF item.end_at<=before_time THEN EXECUTE format('DROP TABLE public.%I',item.relname);total:=total+1;END IF;
 END LOOP;
 RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.pulse_drop_partitions_before(timestamptz) FROM PUBLIC;
