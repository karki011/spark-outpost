ALTER TABLE pr_watches DROP CONSTRAINT IF EXISTS pr_watches_opened_via_check;
ALTER TABLE pr_watches
  ADD CONSTRAINT pr_watches_opened_via_check
  CHECK (opened_via IN ('ship', 'agent', 'terminal', 'discovery', 'adopted', 'linked'));
