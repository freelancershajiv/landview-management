-- Apply only after the notification worker and Render delivery are compatible.
-- A job is atomic with the ledger mutation; one job per ledger ID/event.
CREATE TRIGGER IF NOT EXISTS wa_pm_ledger_insert AFTER INSERT ON project_management_ledger
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pm:'||NEW.id||':'||event,'finance',NEW.project_id,NEW.id,printf('%.2f',CASE WHEN event='expense' THEN CAST(NEW.credit AS REAL) ELSE CAST(NEW.debit AS REAL) END),coalesce(nullif(NEW.updated_by,''),nullif(NEW.created_by,''),'project-management'),json_object('type','project-ledger','event',event,'groupTarget',trim(p.whatsapp_group_target))
 FROM projects p CROSS JOIN (SELECT CASE WHEN CAST(NEW.credit AS REAL)>0 AND CAST(NEW.debit AS REAL)=0 THEN 'expense' WHEN CAST(NEW.debit AS REAL)>0 AND CAST(NEW.credit AS REAL)=0 THEN CASE WHEN lower(trim(coalesce(NEW.category,'')))='cheque' THEN CASE NEW.cheque_status WHEN 'cashed' THEN 'cheque-cashed' WHEN 'on_hold' THEN 'cheque-on-hold' END ELSE 'income' END END AS event)
 WHERE p.id=NEW.project_id AND p.whatsapp_group_updates_enabled=1 AND trim(coalesce(p.whatsapp_group_target,''))<>'' AND event IS NOT NULL AND NEW.approval_status='approved'
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS wa_pm_ledger_update AFTER UPDATE ON project_management_ledger
WHEN (OLD.approval_status IS NOT 'approved' AND NEW.approval_status='approved')
 OR (lower(trim(coalesce(NEW.category,'')))='cheque' AND NEW.cheque_status IN ('cashed','on_hold') AND OLD.cheque_status IS NOT NEW.cheque_status)
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pm:'||NEW.id||':'||event,'finance',NEW.project_id,NEW.id,printf('%.2f',CASE WHEN event='expense' THEN CAST(NEW.credit AS REAL) ELSE CAST(NEW.debit AS REAL) END),coalesce(nullif(NEW.updated_by,''),nullif(NEW.created_by,''),'project-management'),json_object('type','project-ledger','event',event,'groupTarget',trim(p.whatsapp_group_target))
 FROM projects p CROSS JOIN (SELECT CASE WHEN CAST(NEW.credit AS REAL)>0 AND CAST(NEW.debit AS REAL)=0 THEN 'expense' WHEN CAST(NEW.debit AS REAL)>0 AND CAST(NEW.credit AS REAL)=0 THEN CASE WHEN lower(trim(coalesce(NEW.category,'')))='cheque' THEN CASE NEW.cheque_status WHEN 'cashed' THEN 'cheque-cashed' WHEN 'on_hold' THEN 'cheque-on-hold' END ELSE 'income' END END AS event)
 WHERE p.id=NEW.project_id AND p.whatsapp_group_updates_enabled=1 AND trim(coalesce(p.whatsapp_group_target,''))<>'' AND event IS NOT NULL AND NEW.approval_status='approved'
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
