CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  session_expires_at timestamptz,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 60),
  speaks text NOT NULL CHECK (speaks IN ('en', 'tr', 'es', 'de', 'fr', 'ja')),
  learns text NOT NULL CHECK (learns IN ('en', 'tr', 'es', 'de', 'fr', 'ja')),
  zone text NOT NULL CHECK (length(zone) BETWEEN 1 AND 80),
  avatar integer NOT NULL DEFAULT 0 CHECK (avatar BETWEEN 0 AND 5),
  CHECK (speaks <> learns),
  CHECK ((token_hash IS NULL) = (session_expires_at IS NULL))
);

CREATE TABLE availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES profiles(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  topic text NOT NULL CHECK (topic IN ('daily', 'travel', 'work', 'culture')),
  withdrawn_at timestamptz,
  during tstzrange GENERATED ALWAYS AS (tstzrange(starts_at, ends_at, '[)')) STORED,
  CHECK (ends_at - starts_at IN (interval '30 minutes', interval '45 minutes', interval '60 minutes')),
  UNIQUE (id, host_id),
  CONSTRAINT availability_host_overlap EXCLUDE USING gist (host_id WITH =, during WITH &&) WHERE (withdrawn_at IS NULL)
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL,
  host_id uuid NOT NULL,
  guest_id uuid NOT NULL REFERENCES profiles(id),
  booked_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  FOREIGN KEY (slot_id, host_id) REFERENCES availability(id, host_id),
  CHECK (host_id <> guest_id)
);

CREATE UNIQUE INDEX bookings_open_slot ON bookings (slot_id) WHERE cancelled_at IS NULL;

CREATE TABLE participant_schedule (
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id),
  during tstzrange NOT NULL CHECK (NOT isempty(during)),
  PRIMARY KEY (booking_id, profile_id),
  CONSTRAINT participant_schedule_overlap EXCLUDE USING gist (profile_id WITH =, during WITH &&)
);

CREATE INDEX availability_schedule ON availability (starts_at, id) WHERE withdrawn_at IS NULL;
CREATE INDEX bookings_guest ON bookings (guest_id);
CREATE INDEX bookings_host ON bookings (host_id);
