-- One latest observation per service. Never store message, phone or session data.
CREATE TABLE IF NOT EXISTS wa_service_health (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 scheduled_at INTEGER NOT NULL,
 checked_at INTEGER NOT NULL,
 http_status INTEGER NOT NULL,
 healthy INTEGER NOT NULL CHECK(healthy IN(0,1)),
 elapsed_ms INTEGER NOT NULL
);
