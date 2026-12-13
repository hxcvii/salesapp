-- Prepare a deterministic two-session lock race in ephemeral PostgreSQL CI only.
INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
VALUES(
 '70000000-0000-0000-0000-000000000001',
 'personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'concurrency reservation',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
VALUES(
 '70000000-0000-0000-0000-000000000002',
 '70000000-0000-0000-0000-000000000001',
 'race item',3,34,100,'IRT'
);

CREATE OR REPLACE FUNCTION public.test_pause_first_return()
RETURNS trigger LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.reason = 'race-first' THEN
    PERFORM pg_sleep(4);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER test_pause_first_return
BEFORE INSERT ON public.sale_returns
FOR EACH ROW EXECUTE FUNCTION public.test_pause_first_return();
