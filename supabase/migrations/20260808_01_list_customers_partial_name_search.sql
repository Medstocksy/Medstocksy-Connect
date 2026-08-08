-- ═══════════════════════════════════════════════════════════════════════
-- Migration: crm_list_customers — restore partial-name search
--
-- 20260610_05 matched names with plainto_tsquery('simple', ...), which only
-- matches WHOLE tokens: searching "Ram" does not match "Ramesh". The customer
-- list searches as you type (300ms debounce), so partial names are the common
-- case and the previous client-side ILIKE '%...%' behaviour must be preserved.
--
-- Adds an ILIKE clause on name alongside the existing FTS clause. Both are
-- index-backed: idx_crm_customers_name_trgm (gin name gin_trgm_ops) serves the
-- ILIKE, idx_crm_customers_fts serves the tsquery. FTS is kept because it
-- still handles multi-word queries better than a single LIKE pattern.
-- ═══════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION crm_list_customers(
  p_pharmacy_id uuid,
  p_segment     text    DEFAULT 'all',
  p_search      text    DEFAULT NULL,
  p_sort        text    DEFAULT 'newest',
  p_limit       integer DEFAULT 50,
  p_offset      integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total  bigint;
  v_rows   jsonb;
BEGIN
  SELECT count(*)
  INTO   v_total
  FROM   crm_customers_enriched e
  WHERE  e.pharmacy_id = p_pharmacy_id
    AND  (
           p_segment = 'all'
        OR (p_segment = 'optout'  AND e.whatsapp_opted_in = false)
        OR (p_segment = 'chronic' AND EXISTS (
              SELECT 1 FROM crm_tags t
              WHERE t.customer_id = e.id AND t.tag_key = 'chronic'
           ))
        OR e.auto_tags_json ? p_segment
         )
    AND  (
           p_search IS NULL
        OR e.name ILIKE '%' || p_search || '%'
        OR e.phone ILIKE '%' || p_search || '%'
        OR e.fts @@ plainto_tsquery('simple', p_search)
         );

  SELECT COALESCE(jsonb_agg(row_data), '[]'::jsonb)
  INTO   v_rows
  FROM  (
    SELECT to_jsonb(e.*) AS row_data
    FROM   crm_customers_enriched e
    WHERE  e.pharmacy_id = p_pharmacy_id
      AND  (
             p_segment = 'all'
          OR (p_segment = 'optout'  AND e.whatsapp_opted_in = false)
          OR (p_segment = 'chronic' AND EXISTS (
                SELECT 1 FROM crm_tags t
                WHERE t.customer_id = e.id AND t.tag_key = 'chronic'
             ))
          OR e.auto_tags_json ? p_segment
           )
      AND  (
             p_search IS NULL
          OR e.name ILIKE '%' || p_search || '%'
          OR e.phone ILIKE '%' || p_search || '%'
          OR e.fts @@ plainto_tsquery('simple', p_search)
           )
    ORDER BY
      CASE WHEN p_sort = 'newest'       THEN e.created_at     END DESC NULLS LAST,
      CASE WHEN p_sort = 'oldest'       THEN e.created_at     END ASC  NULLS LAST,
      CASE WHEN p_sort = 'name'         THEN e.name           END ASC  NULLS LAST,
      CASE WHEN p_sort = 'recent_visit' THEN e.last_visit_at  END DESC NULLS LAST,
      CASE WHEN p_sort = 'top_spend'    THEN e.lifetime_value END DESC NULLS LAST,
      -- Deterministic tiebreak: without this, rows with equal sort keys can
      -- reorder between pages and the same customer appears twice / not at all.
      e.id
    LIMIT  p_limit
    OFFSET p_offset
  ) sub;

  RETURN jsonb_build_object(
    'total', v_total,
    'rows',  v_rows
  );
END;
$$;

GRANT EXECUTE ON FUNCTION crm_list_customers(uuid, text, text, text, integer, integer) TO authenticated;
