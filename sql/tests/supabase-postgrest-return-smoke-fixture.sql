-- Synthetic local-Supabase-only fixture for PostgREST RPC smoke testing.
-- Uses the same deterministic seller UUID as the PostgreSQL fixture.
INSERT INTO public.sales (
  id, workspace_type, seller_user_id, description, amount_minor, currency_code
) VALUES (
  '80000000-0000-0000-0000-000000000001',
  'personal', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'PostgREST authenticated RPC smoke', 100, 'IRT'
);

INSERT INTO public.sale_items (
  id, sale_id, item_name, item_type, quantity,
  unit_price_minor, discount_minor, tax_minor, line_total_minor, currency_code
) VALUES (
  '80000000-0000-0000-0000-000000000002',
  '80000000-0000-0000-0000-000000000001',
  'PostgREST 100/3 test', 'product', 3, 34, 0, 0, 100, 'IRT'
);
