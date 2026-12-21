-- Only visits recorded after this migration are eligible. Never replay older reports.
CREATE TABLE IF NOT EXISTS wa_project_visit_routes(
 visit_code TEXT PRIMARY KEY, project TEXT NOT NULL, employee TEXT, jid TEXT, revision INTEGER
);
DROP TRIGGER IF EXISTS wa_group_visit;
CREATE TRIGGER IF NOT EXISTS wa_group_visit AFTER INSERT ON site_visits WHEN NEW.visit_code IS NOT NULL
BEGIN
 INSERT INTO wa_project_visit_routes(visit_code,project,employee,jid,revision)
 SELECT NEW.visit_code,p.id,NEW.employee_id,
 CASE WHEN g.visits=1 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1 THEN g.jid END,g.revision
 FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id
 WHERE p.id=NEW.project_id AND (g.project IS NOT NULL OR trim(coalesce(p.whatsapp_group_target,''))<>'')
 ON CONFLICT(visit_code) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS wa_linked_no_direct AFTER INSERT ON wa_outbox
WHEN NEW.kind IN ('invoice','payment') AND NEW.status='pending'
 AND EXISTS(SELECT 1 FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id
 WHERE p.id=NEW.project AND (g.project IS NOT NULL OR trim(coalesce(p.whatsapp_group_target,''))<>''))
BEGIN
 UPDATE wa_outbox SET status='suppressed',recipient=NULL,note='Project group only',changed=unixepoch() WHERE id=NEW.id;
END;
