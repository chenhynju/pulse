-- Runtime roles must not own or administer protected tables.
DO $$ DECLARE entry record; app_role text; BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='pulse_runtime') THEN CREATE ROLE pulse_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; END IF;
 FOR app_role IN SELECT DISTINCT pg_get_userbyid(c.relowner) FROM pg_class c JOIN pg_roles ro ON ro.oid=c.relowner WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND NOT ro.rolsuper AND ro.rolname<>current_user LOOP
   EXECUTE format('ALTER ROLE %I NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS',app_role);
   EXECUTE format('GRANT pulse_runtime TO %I',app_role);
   EXECUTE format('REVOKE CREATE ON SCHEMA public FROM %I',app_role);
   EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM %I',app_role);
 END LOOP;
 FOR entry IN SELECT c.oid::regclass AS tbl FROM pg_class c JOIN pg_roles ro ON ro.oid=c.relowner WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND NOT ro.rolsuper AND ro.rolname<>current_user LOOP
   EXECUTE format('ALTER TABLE %s OWNER TO %I',entry.tbl,current_user);
 END LOOP;
 EXECUTE format('ALTER DATABASE %I OWNER TO %I',current_database(),current_user);
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO pulse_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pulse_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pulse_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO pulse_runtime;
ALTER TABLE "org_workspace" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "org_workspace" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_workspace_tenant_iso" ON "org_workspace";

CREATE POLICY "org_workspace_tenant_iso" ON "org_workspace"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "sys_dept" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_dept" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_dept_tenant_iso" ON "sys_dept";

CREATE POLICY "sys_dept_tenant_iso" ON "sys_dept"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "sys_post" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_post" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_post_tenant_iso" ON "sys_post";

CREATE POLICY "sys_post_tenant_iso" ON "sys_post"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "prj_project" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "prj_project" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prj_project_tenant_iso" ON "prj_project";

CREATE POLICY "prj_project_tenant_iso" ON "prj_project"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "prj_task" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "prj_task" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prj_task_tenant_iso" ON "prj_task";

CREATE POLICY "prj_task_tenant_iso" ON "prj_task"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "prj_file" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "prj_file" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prj_file_tenant_iso" ON "prj_file";

CREATE POLICY "prj_file_tenant_iso" ON "prj_file"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "sys_notice" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_notice" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_notice_tenant_iso" ON "sys_notice";

CREATE POLICY "sys_notice_tenant_iso" ON "sys_notice"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "bill_subscription" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "bill_subscription" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bill_subscription_tenant_iso" ON "bill_subscription";

CREATE POLICY "bill_subscription_tenant_iso" ON "bill_subscription"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
);

ALTER TABLE "bill_entitlement" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "bill_entitlement" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bill_entitlement_tenant_iso" ON "bill_entitlement";

CREATE POLICY "bill_entitlement_tenant_iso" ON "bill_entitlement"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
);

ALTER TABLE "bill_billing_event" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "bill_billing_event" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bill_billing_event_tenant_iso" ON "bill_billing_event";

CREATE POLICY "bill_billing_event_tenant_iso" ON "bill_billing_event"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
);

ALTER TABLE "mon_target" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_target" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_target_tenant_iso" ON "mon_target";

CREATE POLICY "mon_target_tenant_iso" ON "mon_target"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_probe_result" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_probe_result" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_probe_result_tenant_iso" ON "mon_probe_result";

CREATE POLICY "mon_probe_result_tenant_iso" ON "mon_probe_result"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_incident" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_incident" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_incident_tenant_iso" ON "mon_incident";

CREATE POLICY "mon_incident_tenant_iso" ON "mon_incident"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
    OR current_setting('app.status_page_lookup', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_incident_update" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_incident_update" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_incident_update_tenant_iso" ON "mon_incident_update";

CREATE POLICY "mon_incident_update_tenant_iso" ON "mon_incident_update"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
    OR current_setting('app.status_page_lookup', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_alert_rule" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_alert_rule" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_alert_rule_tenant_iso" ON "mon_alert_rule";

CREATE POLICY "mon_alert_rule_tenant_iso" ON "mon_alert_rule"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_alert_channel" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_alert_channel" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_alert_channel_tenant_iso" ON "mon_alert_channel";

CREATE POLICY "mon_alert_channel_tenant_iso" ON "mon_alert_channel"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_alert_event" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_alert_event" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_alert_event_tenant_iso" ON "mon_alert_event";

CREATE POLICY "mon_alert_event_tenant_iso" ON "mon_alert_event"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_maintenance_window" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_maintenance_window" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_maintenance_window_tenant_iso" ON "mon_maintenance_window";

CREATE POLICY "mon_maintenance_window_tenant_iso" ON "mon_maintenance_window"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.probe_maintenance', true) = 'on'
);

ALTER TABLE "mon_status_page" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_status_page" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_status_page_tenant_iso" ON "mon_status_page";

CREATE POLICY "mon_status_page_tenant_iso" ON "mon_status_page"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.status_page_lookup', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "mon_status_page_target" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "mon_status_page_target" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mon_status_page_target_tenant_iso" ON "mon_status_page_target";

CREATE POLICY "mon_status_page_target_tenant_iso" ON "mon_status_page_target"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.status_page_lookup', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
);

ALTER TABLE "sys_oper_log" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_oper_log" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_oper_log_tenant_iso" ON "sys_oper_log";

CREATE POLICY "sys_oper_log_tenant_iso" ON "sys_oper_log"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    OR current_setting('app.billing_maintenance', true) = 'on'
);

CREATE OR REPLACE FUNCTION im_is_member(conv_id text)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  STABLE
  SET search_path = public
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM im_conversation_member
      WHERE conversation_id = conv_id
        AND user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
        AND status = 'ACTIVE'
    );
  $$;;

CREATE OR REPLACE FUNCTION im_is_conversation_creator(conv_id text)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  STABLE
  SET search_path = public
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM im_conversation
      WHERE id = conv_id
        AND created_by_id = NULLIF(current_setting('app.current_user_id', true), '')::text
    );
  $$;;

ALTER TABLE "im_conversation" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "im_conversation" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "im_conversation_tenant_iso" ON "im_conversation";

CREATE POLICY "im_conversation_tenant_iso" ON "im_conversation"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND (
      created_by_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      OR im_is_member(id)
    )
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND (
      created_by_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      OR im_is_member(id)
    )
);

ALTER TABLE "im_conversation_member" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "im_conversation_member" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "im_conversation_member_tenant_iso" ON "im_conversation_member";

CREATE POLICY "im_conversation_member_tenant_iso" ON "im_conversation_member"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND (
      user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      OR im_is_member(conversation_id)
      OR im_is_conversation_creator(conversation_id)
    )
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND (
      user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      OR im_is_member(conversation_id)
      OR im_is_conversation_creator(conversation_id)
    )
);

ALTER TABLE "im_message" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "im_message" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "im_message_tenant_iso" ON "im_message";

CREATE POLICY "im_message_tenant_iso" ON "im_message"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND im_is_member(conversation_id)
    OR current_setting('app.im_retention', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND im_is_member(conversation_id)
    OR current_setting('app.im_retention', true) = 'on'
);

ALTER TABLE "im_message_attachment" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "im_message_attachment" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "im_message_attachment_tenant_iso" ON "im_message_attachment";

CREATE POLICY "im_message_attachment_tenant_iso" ON "im_message_attachment"
      USING (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND im_is_member(conversation_id)
    OR current_setting('app.im_retention', true) = 'on'
)
      WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
    AND im_is_member(conversation_id)
    OR current_setting('app.im_retention', true) = 'on'
);

ALTER TABLE org_invitation ENABLE ROW LEVEL SECURITY;

ALTER TABLE org_invitation FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_invitation_iso ON org_invitation;

CREATE POLICY org_invitation_iso ON org_invitation
      USING (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR current_setting('app.invite_lookup', true) = 'on'
      )
      WITH CHECK (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
      );

ALTER TABLE prj_file_share ENABLE ROW LEVEL SECURITY;

ALTER TABLE prj_file_share FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prj_file_share_iso ON prj_file_share;

CREATE POLICY prj_file_share_iso ON prj_file_share
      USING (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR current_setting('app.file_share_lookup', true) = 'on'
      )
      WITH CHECK (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
      );

ALTER TABLE org_membership ENABLE ROW LEVEL SECURITY;

ALTER TABLE org_membership FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_membership_iso ON org_membership;

CREATE POLICY org_membership_iso ON org_membership
      USING (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      )
      WITH CHECK (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
      );

ALTER TABLE org_organization ENABLE ROW LEVEL SECURITY;

ALTER TABLE org_organization FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_organization_iso ON org_organization;

CREATE POLICY org_organization_iso ON org_organization
      USING (
        id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR current_setting('app.create_org', true) = 'on'
        OR current_setting('app.billing_maintenance', true) = 'on'
        OR id IN (
          SELECT organization_id FROM org_membership
          WHERE user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
        )
      )
      WITH CHECK (
        id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR current_setting('app.create_org', true) = 'on'
        OR current_setting('app.billing_maintenance', true) = 'on'
      );

ALTER TABLE sys_role ENABLE ROW LEVEL SECURITY;

ALTER TABLE sys_role FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sys_role_iso ON sys_role;

CREATE POLICY sys_role_iso ON sys_role
      USING (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
        OR (
          organization_id IS NULL
          AND current_setting('app.role_templates', true) = 'on'
        )
        OR organization_id IN (
          SELECT organization_id FROM org_membership
          WHERE user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
            AND status = 'ACTIVE'
        )
      )
      WITH CHECK (
        organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
      );

ALTER TABLE sys_email_verification_token ENABLE ROW LEVEL SECURITY;

ALTER TABLE sys_email_verification_token FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sys_email_verification_token_iso ON sys_email_verification_token;

CREATE POLICY sys_email_verification_token_iso ON sys_email_verification_token
      USING (
        user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
        OR current_setting('app.email_verify_lookup', true) = 'on'
      )
      WITH CHECK (
        user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      );

ALTER TABLE sys_password_reset_token ENABLE ROW LEVEL SECURITY;

ALTER TABLE sys_password_reset_token FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sys_password_reset_token_iso ON sys_password_reset_token;

CREATE POLICY sys_password_reset_token_iso ON sys_password_reset_token
      USING (
        user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
        OR current_setting('app.password_reset_lookup', true) = 'on'
      )
      WITH CHECK (
        user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      );

ALTER TABLE "org_membership_role" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "org_membership_role" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_membership_role_iso" ON "org_membership_role";

CREATE POLICY "org_membership_role_iso" ON "org_membership_role"
        USING (membership_id IN (
        SELECT id FROM org_membership
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      ))
        WITH CHECK (membership_id IN (
        SELECT id FROM org_membership
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      ));

ALTER TABLE "org_membership_post" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "org_membership_post" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_membership_post_iso" ON "org_membership_post";

CREATE POLICY "org_membership_post_iso" ON "org_membership_post"
        USING (membership_id IN (
        SELECT id FROM org_membership
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      ))
        WITH CHECK (membership_id IN (
        SELECT id FROM org_membership
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
      ));

ALTER TABLE "sys_role_menu" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_role_menu" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_role_menu_iso" ON "sys_role_menu";

CREATE POLICY "sys_role_menu_iso" ON "sys_role_menu"
        USING (role_id IN (
        SELECT id FROM sys_role
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR (organization_id IS NULL AND current_setting('app.role_templates', true) = 'on')
      ))
        WITH CHECK (role_id IN (
        SELECT id FROM sys_role
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR (organization_id IS NULL AND current_setting('app.role_templates', true) = 'on')
      ));

ALTER TABLE "sys_role_dept" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_role_dept" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_role_dept_iso" ON "sys_role_dept";

CREATE POLICY "sys_role_dept_iso" ON "sys_role_dept"
        USING (role_id IN (
        SELECT id FROM sys_role
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR (organization_id IS NULL AND current_setting('app.role_templates', true) = 'on')
      ))
        WITH CHECK (role_id IN (
        SELECT id FROM sys_role
        WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
           OR (organization_id IS NULL AND current_setting('app.role_templates', true) = 'on')
      ));

ALTER TABLE "sys_notice_read" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_notice_read" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_notice_read_iso" ON "sys_notice_read";

CREATE POLICY "sys_notice_read_iso" ON "sys_notice_read"
        USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
       OR notice_id IN (
         SELECT id FROM sys_notice
         WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
       ))
        WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::text
       OR notice_id IN (
         SELECT id FROM sys_notice
         WHERE organization_id = NULLIF(current_setting('app.current_org_id', true), '')::text
       ));

ALTER TABLE "sys_user_oauth" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "sys_user_oauth" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sys_user_oauth_iso" ON "sys_user_oauth";

CREATE POLICY "sys_user_oauth_iso" ON "sys_user_oauth"
        USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::text)
        WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::text);
CREATE OR REPLACE FUNCTION pulse_create_monthly_partition(target_time TIMESTAMPTZ)
RETURNS TEXT LANGUAGE plpgsql SET timezone = 'UTC' AS $$
DECLARE
    partition_name TEXT;
    month_start TIMESTAMPTZ;
    next_start TIMESTAMPTZ;
BEGIN
    month_start := date_trunc('month', target_time);
    next_start := month_start + INTERVAL '1 month';
    partition_name := 'mon_probe_result_' || to_char(month_start, 'YYYY_MM');
    IF to_regclass(format('%I.%I', current_schema(), partition_name)) IS NOT NULL THEN
        RETURN partition_name;
    ELSE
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



DROP TRIGGER IF EXISTS trg_probe_result_partition ON mon_probe_result;
-- Only fixed current/future months, fixed schema, no arbitrary DDL/retention by runtime.
CREATE OR REPLACE FUNCTION pulse_prepare_partitions() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp SET timezone='UTC' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(7271981031);
 PERFORM pulse_create_monthly_partition(now());
 PERFORM pulse_create_monthly_partition(now()+interval '1 month');
 PERFORM pulse_create_monthly_partition(now()+interval '2 months');
END $$;
REVOKE ALL ON FUNCTION pulse_create_monthly_partition(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION pulse_prepare_partitions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pulse_prepare_partitions() TO pulse_runtime;
SELECT pulse_prepare_partitions();
DO $$ DECLARE c regclass; pol record; BEGIN
 FOR c IN SELECT inhrelid::regclass FROM pg_inherits WHERE inhparent='mon_probe_result'::regclass LOOP
   FOR pol IN SELECT polname FROM pg_policy WHERE polrelid=c LOOP EXECUTE format('DROP POLICY %I ON %s',pol.polname,c); END LOOP;
   EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',c);
   EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',c);
   EXECUTE format($p$CREATE POLICY tenant_isolation ON %s USING(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on') WITH CHECK(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on')$p$,c);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION pulse_assert_runtime_security() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE broken text; BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole)) OR has_schema_privilege(current_user,'public','CREATE') THEN
 RAISE EXCEPTION 'Unsafe runtime database role'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND pg_has_role(current_user,relowner,'USAGE')) THEN RAISE EXCEPTION 'Runtime must not own public tables'; END IF;
 SELECT string_agg(c.relname,',') INTO broken FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND (c.relname=ANY(ARRAY['bill_billing_event','bill_entitlement','bill_subscription','im_conversation','im_conversation_member','im_message','im_message_attachment','mon_alert_channel','mon_alert_event','mon_alert_rule','mon_incident','mon_incident_update','mon_maintenance_window','mon_probe_result','mon_status_page','mon_status_page_target','mon_target','org_invitation','org_membership','org_membership_post','org_membership_role','org_organization','org_workspace','prj_file','prj_file_share','prj_project','prj_task','sys_dept','sys_email_verification_token','sys_notice','sys_notice_read','sys_oper_log','sys_password_reset_token','sys_post','sys_role','sys_role_dept','sys_role_menu','sys_user_oauth']) OR c.oid IN (SELECT inhrelid FROM pg_inherits WHERE inhparent='mon_probe_result'::regclass)) AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid));
 IF broken IS NOT NULL THEN RAISE EXCEPTION 'RLS missing: %',broken; END IF;
END $$;

ALTER TABLE mon_probe_result ADD COLUMN maintenance boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION pulse_drop_partitions_before(before_time TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    rec            RECORD;
    dropped_count  INTEGER := 0;
    month_start    TIMESTAMPTZ;
BEGIN
    -- 分区命名固定为 mon_probe_result_YYYY_MM，直接从名字解析月份，
    -- 上界 = 该月 1 号 + 1 month；上界 <= before_time 即可整分区删除。
    FOR rec IN
        SELECT c.relname AS name,
               substring(c.relname from '^mon_probe_result_(\d{4}_\d{2})$') AS ym
        FROM pg_class c
        JOIN pg_inherits i ON i.inhrelid = c.oid
        JOIN pg_class p ON p.oid = i.inhparent
        WHERE p.relname = 'mon_probe_result'
    LOOP
        CONTINUE WHEN rec.ym IS NULL;

        month_start := to_date(rec.ym, 'YYYY_MM')::TIMESTAMPTZ;

        IF month_start + INTERVAL '1 month' <= before_time THEN
            EXECUTE format('DROP TABLE %I', rec.name);
            dropped_count := dropped_count + 1;
        END IF;
    END LOOP;

    RETURN dropped_count;
END;
$$;
REVOKE ALL ON FUNCTION pulse_drop_partitions_before(timestamptz) FROM PUBLIC;
