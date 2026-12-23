-- Apply exactly once after confirming the column is absent using PRAGMA table_info(site_visits).
-- Nullable additive migration: no historical inspection findings are inferred or backfilled.
ALTER TABLE site_visits ADD COLUMN inspection_data TEXT CHECK (inspection_data IS NULL OR (json_valid(inspection_data) AND length(inspection_data)<=10000));
