-- Additive range index; supports date-filtered analytics and recent visit listing.
CREATE INDEX IF NOT EXISTS site_visit_analytics_date ON site_visits(visit_date DESC);
