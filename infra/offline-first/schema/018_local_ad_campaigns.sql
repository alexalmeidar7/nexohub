BEGIN;
ALTER TABLE housemix_commercial_records DROP CONSTRAINT housemix_commercial_records_domain_check,
  ADD CONSTRAINT housemix_commercial_records_domain_v2_check CHECK (domain IN ('citations','promotions','campaigns'));
ALTER TABLE housemix_commercial_imports DROP CONSTRAINT housemix_commercial_imports_domain_check,
  ADD CONSTRAINT housemix_commercial_imports_domain_v2_check CHECK (domain IN ('citations','promotions','campaigns'));
ALTER TABLE housemix_station_media DROP CONSTRAINT housemix_station_media_mime_check,
  ADD CONSTRAINT housemix_station_media_mime_v2_check CHECK (mime IN
    ('image/png','image/jpeg','image/webp','image/gif','image/avif','audio/mpeg','audio/aac','audio/mp4','video/mp4'));
COMMIT;
