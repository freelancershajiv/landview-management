-- Additive only. Existing schedule/task records remain in their original table.
CREATE INDEX IF NOT EXISTS site_visit_schedule_by_employee ON tasks(task_type,assigned_employee_id,due_date,project_id);
CREATE INDEX IF NOT EXISTS site_visit_schedule_by_date ON tasks(task_type,due_date);
-- A newly recorded, GPS-verified employee visit closes exactly one matching open
-- assignment on the same local day. Admin manual entries, historical rows and
-- ambiguous duplicate legacy assignments are deliberately not reconciled.
CREATE TRIGGER IF NOT EXISTS complete_matching_site_visit_schedule AFTER INSERT ON site_visits
WHEN NEW.location_source='device_gps' AND NEW.location_verification_status='VERIFIED'
BEGIN
 UPDATE tasks SET status='Completed',progress=100,completed_at=NEW.created_at,updated_at=NEW.created_at,
 source_updated_at=NEW.created_at,
 work_notes=CASE WHEN coalesce(trim(work_notes),'')='' THEN 'Verified Site Visit: '||NEW.visit_code ELSE work_notes||char(10)||'Verified Site Visit: '||NEW.visit_code END
 WHERE id=(SELECT CASE WHEN count(*)=1 THEN min(id) ELSE NULL END FROM tasks
 WHERE task_type='Site Visit' AND project_id=NEW.project_id AND assigned_employee_id=NEW.employee_id
 AND due_date=NEW.visit_date AND lower(trim(coalesce(status,'Pending'))) NOT IN ('completed','cancelled','canceled','closed','done'));
END;
