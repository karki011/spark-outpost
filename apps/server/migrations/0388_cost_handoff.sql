ALTER TABLE profiles ADD COLUMN handoff_usd double precision DEFAULT 100
  CHECK (handoff_usd BETWEEN 0.01 AND 1000000);

ALTER TABLE conversations ADD COLUMN handoff_snoozed_until_usd double precision;
