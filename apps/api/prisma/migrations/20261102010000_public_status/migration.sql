-- Narrow public projection; never expose target endpoints, credentials, errors or private notes.
CREATE OR REPLACE FUNCTION public.pulse_public_status(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
SET app.probe_maintenance='on' SET app.status_page_lookup='on' AS $$
 SELECT jsonb_build_object('title',p.title,'description',p.description,'slug',p.slug,
  'updatedAt',now(),
  'components',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'name',COALESCE(s.display_name,t.name),'status',CASE
     WHEN EXISTS(SELECT 1 FROM public.mon_maintenance_window w WHERE w.organization_id=p.organization_id
      AND (w.target_id=t.id OR w.target_id IS NULL) AND w.starts_at<=now() AND w.ends_at>now()) THEN 'MAINTENANCE'
     WHEN t.status::text<>'ACTIVE' OR t.last_checked_at IS NULL OR t.last_checked_at<now()-make_interval(secs=>t.interval_sec*2) THEN 'UNKNOWN'
     ELSE t.last_status::text END,'lastCheckedAt',t.last_checked_at))
    FROM public.mon_status_page_target s JOIN public.mon_target t ON t.id=s.target_id AND t.organization_id=p.organization_id
    WHERE s.status_page_id=p.id AND s.organization_id=p.organization_id),'[]'::jsonb),
  'incidents',COALESCE((SELECT jsonb_agg(jsonb_build_object('status',i.status,'severity',i.severity,
      'startedAt',i.started_at,'resolvedAt',i.resolved_at)) FROM (
    SELECT i.status,i.severity,i.started_at,i.resolved_at FROM public.mon_incident i
    WHERE i.organization_id=p.organization_id AND i.started_at>now()-interval '30 days'
      AND EXISTS(SELECT 1 FROM public.mon_status_page_target s WHERE s.organization_id=p.organization_id AND s.status_page_id=p.id AND s.target_id=i.target_id)
    ORDER BY i.started_at DESC LIMIT 50) i),'[]'::jsonb))
 FROM public.mon_status_page p WHERE p.slug=p_slug AND p.enabled=true
$$;
REVOKE ALL ON FUNCTION public.pulse_public_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pulse_public_status(text) TO pulse_runtime;
