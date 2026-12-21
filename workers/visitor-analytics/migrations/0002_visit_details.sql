-- Visitor Analytics 2.0, additive migration. No financial or identity database access.
CREATE TABLE IF NOT EXISTS visit_details (
 id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, visited_at TEXT NOT NULL, path TEXT NOT NULL,
 country TEXT NOT NULL, region TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
 masked_ip TEXT NOT NULL DEFAULT '', device TEXT NOT NULL, device_model TEXT NOT NULL DEFAULT '',
 browser TEXT NOT NULL DEFAULT '', browser_version TEXT NOT NULL DEFAULT '', os TEXT NOT NULL DEFAULT '',
 source TEXT NOT NULL, phone INTEGER NOT NULL DEFAULT 0 CHECK(phone IN (0,1)),
 email INTEGER NOT NULL DEFAULT 0 CHECK(email IN (0,1)),
 whatsapp INTEGER NOT NULL DEFAULT 0 CHECK(whatsapp IN (0,1)),
 scroll50 INTEGER NOT NULL DEFAULT 0 CHECK(scroll50 IN (0,1)),
 scroll90 INTEGER NOT NULL DEFAULT 0 CHECK(scroll90 IN (0,1)),
 engaged30 INTEGER NOT NULL DEFAULT 0 CHECK(engaged30 IN (0,1))
);
CREATE INDEX IF NOT EXISTS visit_details_recent ON visit_details(day DESC,visited_at DESC);
CREATE TRIGGER IF NOT EXISTS visit_detail_page_view AFTER INSERT ON visit_details BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'page_view',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_phone AFTER UPDATE OF phone ON visit_details WHEN OLD.phone=0 AND NEW.phone=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'phone',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_email AFTER UPDATE OF email ON visit_details WHEN OLD.email=0 AND NEW.email=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'email',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_whatsapp AFTER UPDATE OF whatsapp ON visit_details WHEN OLD.whatsapp=0 AND NEW.whatsapp=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'whatsapp',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_scroll50 AFTER UPDATE OF scroll50 ON visit_details WHEN OLD.scroll50=0 AND NEW.scroll50=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'scroll50',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_scroll90 AFTER UPDATE OF scroll90 ON visit_details WHEN OLD.scroll90=0 AND NEW.scroll90=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'scroll90',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
CREATE TRIGGER IF NOT EXISTS visit_detail_engaged30 AFTER UPDATE OF engaged30 ON visit_details WHEN OLD.engaged30=0 AND NEW.engaged30=1 BEGIN
 INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(NEW.day,NEW.path,'engaged30',NEW.country,NEW.device,NEW.source,1)
 ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1;
END;
