\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(4189002);

INSERT INTO profiles (id, name, speaks, learns, zone, avatar) VALUES
  ('85100000-0000-4000-8000-000000000001', 'Maya Chen', 'en', 'tr', 'America/New_York', 1),
  ('85100000-0000-4000-8000-000000000002', 'Deniz Kaya', 'tr', 'en', 'Europe/Istanbul', 2),
  ('85100000-0000-4000-8000-000000000003', 'Sofía Romero', 'es', 'en', 'Europe/Madrid', 3),
  ('85100000-0000-4000-8000-000000000004', 'Lena Fischer', 'de', 'en', 'Europe/Berlin', 4),
  ('85100000-0000-4000-8000-000000000005', 'Amélie Laurent', 'fr', 'tr', 'Europe/Paris', 5),
  ('85100000-0000-4000-8000-000000000006', 'Haru Sato', 'ja', 'en', 'Asia/Tokyo', 0)
ON CONFLICT (id) DO NOTHING;

WITH hosts AS (
  SELECT id, avatar, zone FROM profiles WHERE token_hash IS NULL
), fixture AS (
  SELECT id AS host_id,
     ((date_trunc('day', now() at time zone zone) + day_number * interval '1 day'
       + (CASE WHEN avatar IN (0, 1) THEN 10 ELSE 15 END + slot_number * 2) * interval '1 hour') at time zone zone) AS starts_at,
     CASE WHEN avatar = 1 THEN 'daily' WHEN avatar = 2 THEN 'travel' WHEN avatar = 3 THEN 'culture'
       WHEN avatar = 4 THEN 'work' ELSE 'daily' END AS topic
  FROM hosts CROSS JOIN generate_series(1, 3) AS day_number
             CROSS JOIN generate_series(0, 1) AS slot_number
)
INSERT INTO availability (host_id, starts_at, ends_at, topic)
SELECT f.host_id, f.starts_at, f.starts_at + interval '30 minutes', f.topic
FROM fixture f
WHERE NOT EXISTS (SELECT 1 FROM availability a WHERE a.host_id = f.host_id AND a.starts_at = f.starts_at)
ON CONFLICT DO NOTHING;

COMMIT;
