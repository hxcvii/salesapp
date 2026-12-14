-- Prepare a deterministic two-session lock race in ephemeral PostgreSQL CI only.
INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
VALUES(
 '68000000-0000-0000-0000-000000000001',
 'personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'concurrency reservation',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
VALUES(
 '68000000-0000-0000-0000-000000000002',
 '68000000-0000-0000-0000-000000000001',
 'race item',3,34,100,'IRT'
);


-- Separate organization sale for request-vs-manager-review lock-order test.
-- Seller aaaa has an approved membership; manager bbbb is recognized by the
-- fixture's can_access_org_branch() helper.
INSERT INTO public.organization_memberships(id,organization_id,user_id,role,status)
VALUES(
 '71000000-0000-0000-0000-000000000003',
 '71000000-0000-0000-0000-000000000004',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'seller','approved'
);
INSERT INTO public.sales(
 id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,
 description,amount_minor,currency_code
) VALUES(
 '71000000-0000-0000-0000-000000000001',
 'organization','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 '71000000-0000-0000-0000-000000000004',
 '71000000-0000-0000-0000-000000000003',
 '71000000-0000-0000-0000-000000000005',
 'request-review race',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
VALUES(
 '71000000-0000-0000-0000-000000000002',
 '71000000-0000-0000-0000-000000000001',
 'race review item',3,34,100,'IRT'
);
-- Existing requested reservation: quantity 1 / cumulative refund 33.
INSERT INTO public.sale_returns(id,sale_id,created_by,reason,status)
VALUES(
 '71000000-0000-0000-0000-000000000006',
 '71000000-0000-0000-0000-000000000001',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'pending-before-race','requested'
);
INSERT INTO public.sale_return_items(
 return_id,sale_id,sale_item_id,item_name,quantity,
 unit_refund_minor,refund_total_minor,currency_code
) VALUES(
 '71000000-0000-0000-0000-000000000006',
 '71000000-0000-0000-0000-000000000001',
 '71000000-0000-0000-0000-000000000002',
 'race review item',1,33,33,'IRT'
);

CREATE OR REPLACE FUNCTION public.test_pause_first_return()
RETURNS trigger LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.reason IN ('race-first', 'race-request-review', 'race-request-first-edit', 'race-request-first-real-seller-edit', 'race-save-return-first', 'race-item-mutation-return-first') OR NEW.reason LIKE 'تعویض: race-exchange-first%' OR NEW.reason LIKE 'تعویض: race-exchange-vs-exchange-first%' THEN
    PERFORM pg_sleep(4);
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER test_pause_first_return
BEFORE INSERT ON public.sale_returns
FOR EACH ROW EXECUTE FUNCTION public.test_pause_first_return();


-- Separate organization sale for rejection-vs-new-request reservation release.
INSERT INTO public.sales(
 id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,
 description,amount_minor,currency_code
) VALUES(
 '72000000-0000-0000-0000-000000000001',
 'organization','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 '71000000-0000-0000-0000-000000000004',
 '71000000-0000-0000-0000-000000000003',
 '71000000-0000-0000-0000-000000000005',
 'reject-request race',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,currency_code,line_total_minor)
VALUES(
 '72000000-0000-0000-0000-000000000002',
 '72000000-0000-0000-0000-000000000001',
 'reject race item',3,34,'IRT',100
);
INSERT INTO public.sale_returns(id,sale_id,created_by,reason,status)
VALUES(
 '72000000-0000-0000-0000-000000000003',
 '72000000-0000-0000-0000-000000000001',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'pending-before-reject-race','requested'
);
INSERT INTO public.sale_return_items(
 return_id,sale_id,sale_item_id,item_name,quantity,
 unit_refund_minor,refund_total_minor,currency_code
) VALUES(
 '72000000-0000-0000-0000-000000000003',
 '72000000-0000-0000-0000-000000000001',
 '72000000-0000-0000-0000-000000000002',
 'reject race item',1,33,33,'IRT'
);

CREATE OR REPLACE FUNCTION public.test_pause_reject_review()
RETURNS trigger LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.id = '72000000-0000-0000-0000-000000000003'::uuid
     AND NEW.status = 'rejected' THEN
    PERFORM pg_sleep(4);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER test_pause_reject_review
BEFORE UPDATE ON public.sale_returns
FOR EACH ROW EXECUTE FUNCTION public.test_pause_reject_review();



-- Separate sale for exchange-vs-exchange reservation race.
INSERT INTO public.sales(
 id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,
 description,amount_minor,currency_code
) VALUES(
 '77000000-0000-0000-0000-000000000001','organization',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004',
 '71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005',
 'exchange-vs-exchange race',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,currency_code,line_total_minor)
VALUES(
 '77000000-0000-0000-0000-000000000002',
 '77000000-0000-0000-0000-000000000001','exchange race item',3,34,'IRT',100
);

-- Protocol-level edit fixtures; these model parent-sale-first locking and the
-- no-return-history guard, but do not invoke the full production edit RPC.
INSERT INTO public.sales(
 id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,
 description,amount_minor,currency_code
) VALUES
 ('73000000-0000-0000-0000-000000000001','organization',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004',
  '71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005',
  'request-first edit race',100,'IRT'),
 ('74000000-0000-0000-0000-000000000001','organization',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004',
  '71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005',
  'edit-first request race',100,'IRT');
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,currency_code,line_total_minor)
VALUES
 ('73000000-0000-0000-0000-000000000002','73000000-0000-0000-0000-000000000001','request-first item',3,34,'IRT',100),
 ('74000000-0000-0000-0000-000000000002','74000000-0000-0000-0000-000000000001','edit-first item',3,34,'IRT',100);

CREATE OR REPLACE FUNCTION public.test_edit_sale_with_return_guard(p_sale_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $$
DECLARE s public.sales%rowtype;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO s FROM public.sales WHERE id=p_sale_id FOR UPDATE;
  IF NOT FOUND OR s.seller_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF EXISTS(SELECT 1 FROM public.sale_returns WHERE sale_id=s.id) THEN
    RAISE EXCEPTION 'Sale has a return';
  END IF;
  UPDATE public.sales SET description='race-edit-first' WHERE id=s.id;
  RETURN true;
END
$$;
CREATE OR REPLACE FUNCTION public.test_pause_edit_first()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.description IN ('race-edit-first','race-real-manager-edit-first','race-save-sale-first') THEN PERFORM pg_sleep(4); END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER test_pause_edit_first
BEFORE UPDATE ON public.sales
FOR EACH ROW EXECUTE FUNCTION public.test_pause_edit_first();

CREATE OR REPLACE FUNCTION public.test_pause_sale_item_mutation()
RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.item_name = 'race-direct-item-first' THEN
    PERFORM pg_sleep(4);
  ELSIF TG_OP = 'DELETE' AND OLD.item_name = 'race-direct-delete-first' THEN
    PERFORM pg_sleep(4);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$function$;
CREATE TRIGGER test_pause_sale_item_mutation
AFTER INSERT OR DELETE ON public.sale_items
FOR EACH ROW EXECUTE FUNCTION public.test_pause_sale_item_mutation();



-- Exchange-vs-return fixture: exchange is a reservation too and must serialize
-- against an ordinary return request on the same parent sale.
INSERT INTO public.sales(
 id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,
 description,amount_minor,currency_code
) VALUES(
 '75000000-0000-0000-0000-000000000001','organization',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004',
 '71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005',
 'exchange-request race',100,'IRT'
);
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,currency_code,line_total_minor)
VALUES(
 '75000000-0000-0000-0000-000000000002',
 '75000000-0000-0000-0000-000000000001','exchange race item',3,34,'IRT',100
);


-- Pending exchange approval-vs-return race.
INSERT INTO public.sales(id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,description,amount_minor,currency_code)
VALUES('76000000-0000-0000-0000-000000000001','organization',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004',
 '71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005',
 'exchange-approval-return race',100,'IRT');
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,currency_code,line_total_minor)
VALUES('76000000-0000-0000-0000-000000000002','76000000-0000-0000-0000-000000000001','exchange approval item',3,34,'IRT',100);
INSERT INTO public.sale_returns(id,sale_id,created_by,reason,status,exchange_items)
VALUES('76000000-0000-0000-0000-000000000003','76000000-0000-0000-0000-000000000001',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','pending-exchange-approval','requested',
 '[{"item_name":"replacement approval item","item_type":"product","quantity":1,"unit_price_minor":100,"line_total_minor":100}]'::jsonb);
INSERT INTO public.sale_return_items(return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code)
VALUES('76000000-0000-0000-0000-000000000003','76000000-0000-0000-0000-000000000001',
 '76000000-0000-0000-0000-000000000002','exchange approval item',2,33,67,'IRT');
CREATE OR REPLACE FUNCTION public.test_pause_exchange_approval()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='requested' AND NEW.status='approved' AND OLD.exchange_items IS NOT NULL THEN
    PERFORM pg_sleep(4);
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER test_pause_exchange_approval
BEFORE UPDATE ON public.sale_returns
FOR EACH ROW EXECUTE FUNCTION public.test_pause_exchange_approval();


-- Full edit-RPC race fixtures: actual seller and manager RPCs, not protocol helpers.
INSERT INTO public.sales(id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,description,amount_minor,currency_code)
VALUES
 ('78000000-0000-0000-0000-000000000001','organization','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004','71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005','real seller edit race',100,'IRT'),
 ('79000000-0000-0000-0000-000000000001','organization','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','71000000-0000-0000-0000-000000000004','71000000-0000-0000-0000-000000000003','71000000-0000-0000-0000-000000000005','real manager edit race',100,'IRT');
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
VALUES('78000000-0000-0000-0000-000000000002','78000000-0000-0000-0000-000000000001','real seller edit item',3,34,100,'IRT');


-- C07 fixtures: active v103 save_sale and direct sale_items mutations must
-- serialize against returns in both lock orders.
INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
VALUES
 ('83000000-0000-0000-0000-000000000001','personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','save-return-first',100,'IRT'),
 ('84000000-0000-0000-0000-000000000001','personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','save-sale-first',100,'IRT'),
 ('85000000-0000-0000-0000-000000000001','personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','return-item-mutation-first',100,'IRT'),
 ('86000000-0000-0000-0000-000000000001','personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','direct-item-insert-first',100,'IRT'),
 ('87000000-0000-0000-0000-000000000001','personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','direct-item-delete-first',100,'IRT');
INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
VALUES
 ('85000000-0000-0000-0000-000000000002','85000000-0000-0000-0000-000000000001','return-first item',1,100,100,'IRT'),
 ('86000000-0000-0000-0000-000000000003','86000000-0000-0000-0000-000000000001','existing half',1,50,50,'IRT'),
 ('87000000-0000-0000-0000-000000000002','87000000-0000-0000-0000-000000000001','race-direct-delete-first',1,100,100,'IRT');
