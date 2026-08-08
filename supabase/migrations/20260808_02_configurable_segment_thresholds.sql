-- ═══════════════════════════════════════════════════════════════════════
-- Migration: per-pharmacy segment thresholds
--
-- crm_customer_auto_tags hardcoded every segment boundary: 7 days for 'new',
-- 2 visits for 'repeat', ₹10,000 for 'high_value' and 30 days for 'inactive'.
-- Those numbers are wrong for a lot of pharmacies - a busy chemist turning
-- over daily scripts and a small clinic pharmacy do not share an "inactive"
-- definition - and there was no way to change them short of editing SQL.
--
-- Moves the four boundaries onto crm_pharmacies so each tenant sets its own.
-- Defaults reproduce the previous hardcoded behaviour exactly, so existing
-- pharmacies see no change in segmentation until they choose to change it.
-- ═══════════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.crm_pharmacies
  ADD COLUMN IF NOT EXISTS new_within_days      integer NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS repeat_min_visits    integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS inactive_after_days  integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS high_value_threshold numeric NOT NULL DEFAULT 10000;

-- Keep the values sane: the Settings UI validates too, but the DB is the
-- boundary that actually has to hold.
DO $$ BEGIN
  ALTER TABLE public.crm_pharmacies
    ADD CONSTRAINT crm_pharmacies_segment_thresholds_chk CHECK (
      new_within_days      BETWEEN 1 AND 365
      AND repeat_min_visits    BETWEEN 2 AND 100
      AND inactive_after_days  BETWEEN 7 AND 730
      AND high_value_threshold >= 0
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Same three columns (customer_id, pharmacy_id, tag) as before, so every
-- dependent object - crm_customers_enriched.auto_tags_json and
-- crm_dashboard_counts - keeps working untouched.
CREATE OR REPLACE VIEW public.crm_customer_auto_tags AS
WITH stats AS (SELECT * FROM public.crm_customer_stats)
SELECT c.id AS customer_id, c.pharmacy_id, 'new'::text AS tag
  FROM   public.crm_customers  c
  JOIN   public.crm_pharmacies p ON p.id = c.pharmacy_id
  WHERE  c.created_at > now() - make_interval(days => p.new_within_days)
UNION ALL
SELECT s.customer_id, s.pharmacy_id, 'repeat'
  FROM   stats s
  JOIN   public.crm_pharmacies p ON p.id = s.pharmacy_id
  WHERE  s.visit_count >= p.repeat_min_visits
UNION ALL
SELECT s.customer_id, s.pharmacy_id, 'high_value'
  FROM   stats s
  JOIN   public.crm_pharmacies p ON p.id = s.pharmacy_id
  WHERE  s.lifetime_value >= p.high_value_threshold
UNION ALL
SELECT s.customer_id, s.pharmacy_id, 'inactive'
  FROM   stats s
  JOIN   public.crm_pharmacies p ON p.id = s.pharmacy_id
  WHERE  s.last_visit_at IS NOT NULL
    AND  s.last_visit_at < now() - make_interval(days => p.inactive_after_days);

GRANT SELECT ON public.crm_customer_auto_tags TO authenticated;

COMMIT;
