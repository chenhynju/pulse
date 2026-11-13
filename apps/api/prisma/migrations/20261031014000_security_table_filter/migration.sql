CREATE OR REPLACE FUNCTION pulse_assert_runtime_security() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE broken text; BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole)) OR has_schema_privilege(current_user,'public','CREATE') THEN
 RAISE EXCEPTION 'Unsafe runtime database role'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND pg_has_role(current_user,relowner,'USAGE')) THEN RAISE EXCEPTION 'Runtime must not own public tables'; END IF;
 SELECT string_agg(c.relname,',') INTO broken FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p') AND (c.relname LIKE 'mon_%' OR c.relname=ANY(ARRAY['bill_billing_event','bill_entitlement','bill_subscription','im_conversation','im_conversation_member','im_message','im_message_attachment','mon_alert_channel','mon_alert_event','mon_alert_rule','mon_incident','mon_incident_update','mon_maintenance_window','mon_probe_result','mon_status_page','mon_status_page_target','mon_target','org_invitation','org_membership','org_membership_post','org_membership_role','org_organization','org_workspace','prj_file','prj_file_share','prj_project','prj_task','sys_dept','sys_email_verification_token','sys_notice','sys_notice_read','sys_oper_log','sys_password_reset_token','sys_post','sys_role','sys_role_dept','sys_role_menu','sys_user_oauth']) OR c.oid IN (SELECT inhrelid FROM pg_inherits WHERE inhparent='mon_probe_result'::regclass)) AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid));
 IF broken IS NOT NULL THEN RAISE EXCEPTION 'RLS missing: %',broken; END IF;
END $$;
