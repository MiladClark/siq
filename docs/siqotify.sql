-- Apply once to the database used by Siqord. No changes to existing tables.
CREATE TABLE IF NOT EXISTS channel_music (
  channel_id uuid PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
  room_sid text NOT NULL,
  revision integer NOT NULL,
  state jsonb NOT NULL
);
