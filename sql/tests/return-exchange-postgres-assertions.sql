-- Assertions for the ephemeral PostgreSQL candidate workflow.
-- Run after fixture and return-exchange-integrity-v2.sql. Never Production.

DO $$
DECLARE
  v_uid uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_sale uuid;
  v_item uuid;
  v_return uuid;
  v_return2 uuid;
  v_exchange jsonb;
  v_new_sale uuid;
  v_total bigint;
  v_status text;
  v_caught boolean;
  v_message text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, false);

  -- 1) 100 / 3: return 1 then 2 => 33 + 67 = 100.
  v_sale := '10000000-0000-0000-0000-000000000001';
  v_item := '10000000-0000-0000-0000-000000000002';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'split 1 then 2',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',3,34,100,'IRT');

  v_return := public.request_return(v_sale,'first split',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)));
  SELECT refund_total_minor INTO v_total FROM public.sale_return_items WHERE return_id=v_return;
  IF v_total <> 33 THEN RAISE EXCEPTION 'P01 first split expected 33, got %',v_total; END IF;

  v_return2 := public.request_return(v_sale,'second split',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',2,'unit_refund_minor',33)));
  SELECT sum(refund_total_minor) INTO v_total FROM public.sale_return_items WHERE sale_id=v_sale;
  IF v_total <> 100 THEN RAISE EXCEPTION 'P01 split total expected 100, got %',v_total; END IF;

  -- 2) Reverse order: return 2 then 1 => 67 + 33 = 100.
  v_sale := '20000000-0000-0000-0000-000000000001';
  v_item := '20000000-0000-0000-0000-000000000002';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'split 2 then 1',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',3,34,100,'IRT');
  v_return := public.request_return(v_sale,'first two',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',2,'unit_refund_minor',33)));
  SELECT refund_total_minor INTO v_total FROM public.sale_return_items WHERE return_id=v_return;
  IF v_total <> 67 THEN RAISE EXCEPTION 'reverse split first expected 67, got %',v_total; END IF;
  v_return2 := public.request_return(v_sale,'last one',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)));
  SELECT sum(refund_total_minor) INTO v_total FROM public.sale_return_items WHERE sale_id=v_sale;
  IF v_total <> 100 THEN RAISE EXCEPTION 'reverse split total expected 100, got %',v_total; END IF;

  -- 3) Over-return and malformed input must fail atomically, not be skipped.
  v_caught := false;
  BEGIN
    PERFORM public.request_return(v_sale,'over return',
      jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)));
  EXCEPTION WHEN OTHERS THEN v_caught := true; END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Over-return was not rejected'; END IF;

  v_sale := '30000000-0000-0000-0000-000000000001';
  v_item := '30000000-0000-0000-0000-000000000002';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'invalid row',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',3,34,100,'IRT');
  v_caught := false;
  BEGIN
    PERFORM public.request_return(v_sale,'negative quantity',
      jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',-1,'unit_refund_minor',33)));
  EXCEPTION WHEN OTHERS THEN v_caught := true; END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Negative quantity was not rejected'; END IF;

  -- 4) Legacy amount-only sale remains supported.
  v_sale := '40000000-0000-0000-0000-000000000001';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'legacy amount-only',80,'IRT');
  v_return := public.request_return(v_sale,'legacy amount',
    jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',80)));
  SELECT refund_total_minor INTO v_total FROM public.sale_return_items WHERE return_id=v_return;
  IF v_total <> 80 THEN RAISE EXCEPTION 'Legacy amount-only expected 80, got %',v_total; END IF;

  -- 5) Organization seller request remains pending; manager review approves.
  v_sale := '50000000-0000-0000-0000-000000000001';
  v_item := '50000000-0000-0000-0000-000000000002';
  INSERT INTO public.organization_memberships(id,organization_id,user_id,role,status)
  VALUES('50000000-0000-0000-0000-000000000003',
         '50000000-0000-0000-0000-000000000004',v_uid,'seller','approved');
  INSERT INTO public.sales(id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,description,amount_minor,currency_code)
  VALUES(v_sale,'organization',v_uid,'50000000-0000-0000-0000-000000000004',
         '50000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000005',
         'org return',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',3,34,100,'IRT');
  v_return := public.request_return(v_sale,'seller request',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)));
  SELECT status INTO v_status FROM public.sale_returns WHERE id=v_return;
  IF v_status <> 'requested' THEN RAISE EXCEPTION 'Seller return expected requested, got %',v_status; END IF;

  -- Negative authorization: unrelated authenticated user cannot request a return.
  PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-cccc-cccc-cccccccccccc',false);
  v_caught := false;
  BEGIN
    PERFORM public.request_return(v_sale,'unrelated user',
      jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)));
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'Not authorized' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Unrelated user was allowed to request a return'; END IF;

  -- Negative authorization: the seller who created the request cannot approve it.
  PERFORM set_config('request.jwt.claim.sub',v_uid::text,false);
  v_caught := false;
  BEGIN
    PERFORM public.review_return(v_return,'approve');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message <> 'Not authorized' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Seller was allowed to approve own return'; END IF;

  PERFORM set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',false);
  PERFORM public.review_return(v_return,'approve');
  SELECT status INTO v_status FROM public.sale_returns WHERE id=v_return;
  IF v_status <> 'approved' THEN RAISE EXCEPTION 'Review did not approve return'; END IF;

  -- 6) Exchange path uses the same normalized refund and creates replacement sale.
  PERFORM set_config('request.jwt.claim.sub',v_uid::text,false);
  v_sale := '60000000-0000-0000-0000-000000000001';
  v_item := '60000000-0000-0000-0000-000000000002';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,organization_id,membership_id,branch_id,description,amount_minor,currency_code)
  VALUES(v_sale,'organization',v_uid,'50000000-0000-0000-0000-000000000004',
         '50000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000005',
         'org exchange',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',3,34,100,'IRT');

  v_exchange := public.exchange_sale(
    v_sale,
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',33)),
    jsonb_build_array(jsonb_build_object('item_name','new shirt','item_type','product','quantity',1,'unit_price_minor',120)),
    'size exchange'
  );
  IF v_exchange->>'status' <> 'requested' THEN RAISE EXCEPTION 'Seller exchange expected requested'; END IF;
  v_return := (v_exchange->>'return_id')::uuid;
  PERFORM set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',false);
  PERFORM public.review_return(v_return,'approve');
  SELECT exchange_sale_id INTO v_new_sale FROM public.sale_returns WHERE id=v_return;
  IF v_new_sale IS NULL THEN RAISE EXCEPTION 'Approved exchange did not create replacement sale'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id=v_new_sale AND line_total_minor=120) THEN
    RAISE EXCEPTION 'Replacement sale item missing';
  END IF;

  -- 7) Historical 100/3 per-unit drift is detected, never auto-repaired.
  v_caught := false;
  BEGIN
    PERFORM app_private._assert_sale_return_integrity('90000000-0000-0000-0000-000000000001');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message NOT LIKE 'Historical return allocation mismatch%' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Legacy 33+33 history was not flagged'; END IF;

  -- Restore the seller identity after the manager-review scenario above.
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, false);

  -- 8) All sale-item mutation paths serialize on the parent and reject return history.
  v_sale := '70000000-0000-0000-0000-000000000001';
  v_item := '70000000-0000-0000-0000-000000000002';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'immutable itemized sale',100,'IRT');
  INSERT INTO public.sale_items(id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
  VALUES(v_item,v_sale,'shirt',1,100,100,'IRT');
  PERFORM public.request_return(v_sale,'return before item mutation',
    jsonb_build_array(jsonb_build_object('sale_item_id',v_item,'quantity',1,'unit_refund_minor',100)));

  v_caught := false;
  BEGIN
    INSERT INTO public.sale_items(sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code)
    VALUES(v_sale,'late item',1,1,1,'IRT');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message NOT LIKE 'Sale has return history%' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Direct sale_items INSERT after return history was allowed'; END IF;

  v_caught := false;
  BEGIN
    DELETE FROM public.sale_items WHERE id=v_item;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message NOT LIKE 'Sale has return history%' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'Direct sale_items DELETE after return history was allowed'; END IF;

  -- 9) save_sale must also reject amount-only quick-sale overwrite after return.
  v_sale := '80000000-0000-0000-0000-000000000001';
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(v_sale,'personal',v_uid,'immutable quick sale',50,'IRT');
  PERFORM public.request_return(v_sale,'legacy quick-sale return',
    jsonb_build_array(jsonb_build_object('sale_item_id',NULL,'quantity',1,'unit_refund_minor',50)));

  v_caught := false;
  BEGIN
    PERFORM public.save_sale(
      jsonb_build_object(
        'id',v_sale,'description','overwritten quick sale','amount_minor',40,
        'currency_code','IRT','base_currency_code','IRT','exchange_rate_to_base',1,
        'sold_at',now(),'payment_method','cash','customer_id',NULL,'is_temp_branch',false
      ),
      '[]'::jsonb,
      NULL
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message NOT LIKE 'Sale has return history%' THEN RAISE; END IF;
    v_caught := true;
  END;
  IF NOT v_caught THEN RAISE EXCEPTION 'save_sale overwrote a quick sale with return history'; END IF;
  IF (SELECT amount_minor FROM public.sales WHERE id=v_sale) <> 50 THEN
    RAISE EXCEPTION 'save_sale changed quick-sale amount despite return history';
  END IF;

  -- 10) RPC-only return insert ACL and trigger shape.
  IF has_table_privilege('authenticated','public.sale_returns','INSERT') THEN
    RAISE EXCEPTION 'authenticated still has direct INSERT on sale_returns';
  END IF;
  IF has_table_privilege('authenticated','public.sale_return_items','INSERT') THEN
    RAISE EXCEPTION 'authenticated still has direct INSERT on sale_return_items';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
             AND tablename IN ('sale_returns','sale_return_items') AND cmd='INSERT') THEN
    RAISE EXCEPTION 'INSERT policy remains on return tables';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
             WHERE c.oid='public.sale_return_items'::regclass
               AND t.tgname='trg_check_return_quantity' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'legacy quantity trigger remains';
  END IF;
END
$$;

SELECT 'PASS: PostgreSQL candidate smoke assertions completed' AS result;


-- 11) Valid reservations must not be rejected when transaction-start timestamps
-- are inverted relative to the parent-sale lock / allocation order.
DO $$
BEGIN
  INSERT INTO public.sales(id,workspace_type,seller_user_id,description,amount_minor,currency_code)
  VALUES(
    '91000000-0000-0000-0000-000000000001',
    'personal','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'inverted transaction timestamps',3,'IRT'
  );
  INSERT INTO public.sale_items(
    id,sale_id,item_name,quantity,unit_price_minor,line_total_minor,currency_code
  ) VALUES(
    '91000000-0000-0000-0000-000000000002',
    '91000000-0000-0000-0000-000000000001',
    'rounding edge item',2,2,3,'IRT'
  );

  -- First allocation (the transaction that held the sale lock first):
  -- quantity 1 / refund 2. Its transaction-start timestamp is later.
  INSERT INTO public.sale_returns(id,sale_id,created_by,status,created_at)
  VALUES(
    '91000000-0000-0000-0000-000000000003',
    '91000000-0000-0000-0000-000000000001',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','completed','2026-02-02T00:00:00Z'
  );
  INSERT INTO public.sale_return_items(
    id,return_id,sale_id,sale_item_id,item_name,quantity,
    unit_refund_minor,refund_total_minor,currency_code,created_at
  ) VALUES(
    '91000000-0000-0000-0000-000000000004',
    '91000000-0000-0000-0000-000000000003',
    '91000000-0000-0000-0000-000000000001',
    '91000000-0000-0000-0000-000000000002',
    'rounding edge item',1,2,2,'IRT','2026-02-02T00:00:01Z'
  );

  -- Second allocation was serialized after the first, but its transaction
  -- began earlier and therefore has an earlier now() timestamp: quantity 1 / 1.
  INSERT INTO public.sale_returns(id,sale_id,created_by,status,created_at)
  VALUES(
    '91000000-0000-0000-0000-000000000005',
    '91000000-0000-0000-0000-000000000001',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','completed','2026-02-01T00:00:00Z'
  );
  INSERT INTO public.sale_return_items(
    id,return_id,sale_id,sale_item_id,item_name,quantity,
    unit_refund_minor,refund_total_minor,currency_code,created_at
  ) VALUES(
    '91000000-0000-0000-0000-000000000006',
    '91000000-0000-0000-0000-000000000005',
    '91000000-0000-0000-0000-000000000001',
    '91000000-0000-0000-0000-000000000002',
    'rounding edge item',1,2,1,'IRT','2026-02-01T00:00:01Z'
  );

  PERFORM app_private._assert_sale_return_integrity(
    '91000000-0000-0000-0000-000000000001'
  );
END
$$;

