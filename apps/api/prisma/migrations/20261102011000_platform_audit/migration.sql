CREATE TABLE public.sys_platform_oper_log (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id text, action text NOT NULL, resource_type text NOT NULL, resource_id text,
 before_value jsonb, after_value jsonb, trace_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sys_platform_oper_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sys_platform_oper_log FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_only ON public.sys_platform_oper_log
 USING (current_setting('app.platform_admin',true)='on')
 WITH CHECK (current_setting('app.platform_admin',true)='on');
GRANT SELECT,INSERT ON public.sys_platform_oper_log TO pulse_runtime;
GRANT USAGE ON SEQUENCE public.sys_platform_oper_log_id_seq TO pulse_runtime;
DO $$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('pulse_assert_runtime_security()'::regprocedure) INTO definition;
 definition:=replace(definition,'''sys_oper_log''','''sys_oper_log'',''sys_platform_oper_log''');
 EXECUTE definition;
END $$;
