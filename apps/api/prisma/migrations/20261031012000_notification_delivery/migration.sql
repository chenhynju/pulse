CREATE TABLE mon_notification_delivery (
 id text PRIMARY KEY,
 organization_id text NOT NULL,
 channel_id text NOT NULL,
 payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'PENDING',
 attempts integer NOT NULL DEFAULT 0,
 due_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz,
 last_error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 delivered_at timestamptz
);
CREATE INDEX ON mon_notification_delivery(status,due_at);
ALTER TABLE mon_notification_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE mon_notification_delivery FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mon_notification_delivery
USING(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on')
WITH CHECK(organization_id=NULLIF(current_setting('app.current_org_id',true),'') OR current_setting('app.probe_maintenance',true)='on');
GRANT SELECT,INSERT,UPDATE,DELETE ON mon_notification_delivery TO pulse_runtime;
