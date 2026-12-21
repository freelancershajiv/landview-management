-- Apply only after the notification worker and Render delivery are compatible.
-- A job and its cash position in integer poisha are atomic with the ledger mutation.
-- LV-157 is ledger-only; other projects retain their existing supplier allocation policy.
DROP TRIGGER IF EXISTS wa_pm_ledger_insert;
DROP TRIGGER IF EXISTS wa_pm_ledger_update;
CREATE TRIGGER wa_pm_ledger_insert AFTER INSERT ON project_management_ledger
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pm:'||NEW.id||':'||event,'finance',NEW.project_id,NEW.id,printf('%.2f',CASE WHEN event='expense' THEN CAST(NEW.credit AS REAL) ELSE CAST(NEW.debit AS REAL) END),coalesce(nullif(NEW.updated_by,''),nullif(NEW.created_by,''),'project-management'),json_object('type','project-ledger','event',event,'groupTarget',trim(p.whatsapp_group_target),'balanceCents',(SELECT COALESCE(SUM(
 CAST(round(CAST(coalesce(l.debit,0) AS REAL)*100) AS INTEGER)
 - CASE WHEN p.project_code<>'LV-157' AND substr(l.entry_date,1,10) NOT IN ('2025-11-20','2025-11-23')
   AND (lower(trim(coalesce(nullif(l.paid_to,''),l.supplier,''))) LIKE '%sattapur%' OR lower(coalesce(l.details,'')) LIKE '%sattapur brick%')
   AND CAST(l.credit AS REAL)>0 AND lower(trim(l.category))='bricks' THEN 0 ELSE CAST(round(CAST(coalesce(l.credit,0) AS REAL)*100) AS INTEGER) END
 - CASE WHEN p.project_code<>'LV-157' AND substr(l.entry_date,1,10) NOT IN ('2025-11-20','2025-11-23')
   AND (lower(trim(coalesce(nullif(l.paid_to,''),l.supplier,''))) LIKE '%sattapur%' OR lower(coalesce(l.details,'')) LIKE '%sattapur brick%')
   AND CAST(l.debit AS REAL)>0 THEN CAST(round(CAST(l.debit AS REAL)*100) AS INTEGER) ELSE 0 END
 - CASE WHEN lower(trim(coalesce(l.category,'')))='cheque' AND CAST(l.debit AS REAL)>0
   AND (lower(trim(coalesce(l.cheque_status,'')))='on_hold' OR upper(trim(coalesce(l.memo,''))) LIKE 'CHEQUE_STATUS:ON_HOLD%')
   THEN CAST(round(CAST(l.debit AS REAL)*100) AS INTEGER) ELSE 0 END
 ),0) FROM project_management_ledger l WHERE l.project_id=NEW.project_id))
 FROM projects p CROSS JOIN (SELECT CASE WHEN CAST(NEW.credit AS REAL)>0 AND CAST(NEW.debit AS REAL)=0 THEN 'expense' WHEN CAST(NEW.debit AS REAL)>0 AND CAST(NEW.credit AS REAL)=0 THEN CASE WHEN lower(trim(coalesce(NEW.category,'')))='cheque' THEN CASE NEW.cheque_status WHEN 'cashed' THEN 'cheque-cashed' WHEN 'on_hold' THEN 'cheque-on-hold' END ELSE 'income' END END AS event)
 WHERE p.id=NEW.project_id AND p.whatsapp_group_updates_enabled=1 AND trim(coalesce(p.whatsapp_group_target,''))<>'' AND event IS NOT NULL AND NEW.approval_status='approved'
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
CREATE TRIGGER wa_pm_ledger_update AFTER UPDATE ON project_management_ledger
WHEN (OLD.approval_status IS NOT 'approved' AND NEW.approval_status='approved')
 OR (lower(trim(coalesce(NEW.category,'')))='cheque' AND NEW.cheque_status IN ('cashed','on_hold') AND OLD.cheque_status IS NOT NEW.cheque_status)
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pm:'||NEW.id||':'||event,'finance',NEW.project_id,NEW.id,printf('%.2f',CASE WHEN event='expense' THEN CAST(NEW.credit AS REAL) ELSE CAST(NEW.debit AS REAL) END),coalesce(nullif(NEW.updated_by,''),nullif(NEW.created_by,''),'project-management'),json_object('type','project-ledger','event',event,'groupTarget',trim(p.whatsapp_group_target),'balanceCents',(SELECT COALESCE(SUM(
 CAST(round(CAST(coalesce(l.debit,0) AS REAL)*100) AS INTEGER)
 - CASE WHEN p.project_code<>'LV-157' AND substr(l.entry_date,1,10) NOT IN ('2025-11-20','2025-11-23')
   AND (lower(trim(coalesce(nullif(l.paid_to,''),l.supplier,''))) LIKE '%sattapur%' OR lower(coalesce(l.details,'')) LIKE '%sattapur brick%')
   AND CAST(l.credit AS REAL)>0 AND lower(trim(l.category))='bricks' THEN 0 ELSE CAST(round(CAST(coalesce(l.credit,0) AS REAL)*100) AS INTEGER) END
 - CASE WHEN p.project_code<>'LV-157' AND substr(l.entry_date,1,10) NOT IN ('2025-11-20','2025-11-23')
   AND (lower(trim(coalesce(nullif(l.paid_to,''),l.supplier,''))) LIKE '%sattapur%' OR lower(coalesce(l.details,'')) LIKE '%sattapur brick%')
   AND CAST(l.debit AS REAL)>0 THEN CAST(round(CAST(l.debit AS REAL)*100) AS INTEGER) ELSE 0 END
 - CASE WHEN lower(trim(coalesce(l.category,'')))='cheque' AND CAST(l.debit AS REAL)>0
   AND (lower(trim(coalesce(l.cheque_status,'')))='on_hold' OR upper(trim(coalesce(l.memo,''))) LIKE 'CHEQUE_STATUS:ON_HOLD%')
   THEN CAST(round(CAST(l.debit AS REAL)*100) AS INTEGER) ELSE 0 END
 ),0) FROM project_management_ledger l WHERE l.project_id=NEW.project_id))
 FROM projects p CROSS JOIN (SELECT CASE WHEN CAST(NEW.credit AS REAL)>0 AND CAST(NEW.debit AS REAL)=0 THEN 'expense' WHEN CAST(NEW.debit AS REAL)>0 AND CAST(NEW.credit AS REAL)=0 THEN CASE WHEN lower(trim(coalesce(NEW.category,'')))='cheque' THEN CASE NEW.cheque_status WHEN 'cashed' THEN 'cheque-cashed' WHEN 'on_hold' THEN 'cheque-on-hold' END ELSE 'income' END END AS event)
 WHERE p.id=NEW.project_id AND p.whatsapp_group_updates_enabled=1 AND trim(coalesce(p.whatsapp_group_target,''))<>'' AND event IS NOT NULL AND NEW.approval_status='approved'
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
