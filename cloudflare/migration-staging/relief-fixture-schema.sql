-- Synthetic fixture only; not a migration of live billing tables.
-- Discount reduces an open invoice and collectible balance. Write-off reduces
-- collectible balance only; recovery reverses a specific prior write-off.
CREATE TABLE fixture_relief (
 id TEXT PRIMARY KEY NOT NULL, submission_key TEXT UNIQUE NOT NULL CHECK(length(submission_key) BETWEEN 8 AND 128),
 project_id TEXT NOT NULL, category TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('discount','write_off','recovery')),
 invoice_id TEXT REFERENCES fixture_invoices(id),
 prior_id TEXT REFERENCES fixture_relief(id),
 amount_paisa INTEGER NOT NULL CHECK(typeof(amount_paisa)='integer' AND amount_paisa BETWEEN 1 AND 1000000000000),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 actor TEXT NOT NULL CHECK(length(actor) BETWEEN 1 AND 128),
 created_at TEXT NOT NULL,
 CHECK((kind='discount' AND invoice_id IS NOT NULL AND prior_id IS NULL) OR (kind='write_off' AND invoice_id IS NULL AND prior_id IS NULL) OR (kind='recovery' AND invoice_id IS NULL AND prior_id IS NOT NULL)),
 FOREIGN KEY(project_id,category) REFERENCES fixture_project_caps(project_id,category)
);
CREATE TRIGGER fixture_relief_validate BEFORE INSERT ON fixture_relief BEGIN
 SELECT CASE WHEN NEW.kind IN ('discount','write_off') AND NOT EXISTS(
 SELECT 1 FROM fixture_project_caps c WHERE c.project_id=NEW.project_id AND c.category=NEW.category AND c.collectible_paisa>=NEW.amount_paisa
 ) THEN RAISE(ABORT,'collectible balance exceeded') END;
 SELECT CASE WHEN NEW.kind='discount' AND NOT EXISTS(
 SELECT 1 FROM fixture_invoices i WHERE i.id=NEW.invoice_id AND i.project_id=NEW.project_id AND i.category=NEW.category AND i.status IN ('ISSUED','PARTIALLY PAID') AND i.due_paisa>=NEW.amount_paisa AND i.amount_paisa>NEW.amount_paisa
 ) THEN RAISE(ABORT,'invalid invoice discount') END;
 SELECT CASE WHEN NEW.kind='recovery' AND NOT EXISTS(
 SELECT 1 FROM fixture_relief w WHERE w.id=NEW.prior_id AND w.kind='write_off' AND w.project_id=NEW.project_id AND w.category=NEW.category
 AND w.amount_paisa-COALESCE((SELECT SUM(r.amount_paisa) FROM fixture_relief r WHERE r.kind='recovery' AND r.prior_id=w.id),0)>=NEW.amount_paisa
 ) THEN RAISE(ABORT,'recovery exceeds unrecovered write-off') END;
END;
CREATE TRIGGER fixture_relief_apply AFTER INSERT ON fixture_relief BEGIN
 UPDATE fixture_invoices SET amount_paisa=amount_paisa-NEW.amount_paisa,
 status=CASE WHEN paid_paisa=amount_paisa-NEW.amount_paisa THEN 'PAID' WHEN paid_paisa>0 THEN 'PARTIALLY PAID' ELSE 'ISSUED' END
 WHERE NEW.kind='discount' AND id=NEW.invoice_id;
 UPDATE fixture_project_caps SET collectible_paisa=collectible_paisa+CASE WHEN NEW.kind='recovery' THEN NEW.amount_paisa ELSE -NEW.amount_paisa END
 WHERE project_id=NEW.project_id AND category=NEW.category;
END;
CREATE TRIGGER fixture_relief_no_update BEFORE UPDATE ON fixture_relief BEGIN SELECT RAISE(ABORT,'relief immutable'); END;
CREATE TRIGGER fixture_relief_no_delete BEFORE DELETE ON fixture_relief BEGIN SELECT RAISE(ABORT,'relief immutable'); END;
