-- Seller/manager quick-sale and itemized-edit assertions.
-- Runs only against the disposable PostgreSQL fixture after candidate + edit patch.

INSERT INTO public.organization_memberships(id,organization_id,user_id,role,status)
VALUES
 ('dddddddd-dddd-dddd-dddd-dddddddddddd','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','seller','approved')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.sales(id,workspace_type,organization_id,membership_id,description,amount_minor,currency_code,status)
VALUES
 ('81000000-0000-0000-0000-000000000001','organization','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','dddddddd-dddd-dddd-dddd-dddddddddddd','seller quick before',100,'IRT','completed'),
 ('81000000-0000-0000-0000-000000000002','organization','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','dddddddd-dddd-dddd-dddd-dddddddddddd','seller itemized before',100,'IRT','completed'),
 ('81000000-0000-0000-0000-000000000003','organization','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','dddddddd-dddd-dddd-dddd-dddddddddddd','manager quick before',100,'IRT','completed'),
 ('81000000-0000-0000-0000-000000000004','organization','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','dddddddd-dddd-dddd-dddd-dddddddddddd','manager itemized before',100,'IRT','completed'),
 ('81000000-0000-0000-0000-000000000005','organization','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','dddddddd-dddd-dddd-dddd-dddddddddddd','return history guard',100,'IRT','completed');

INSERT INTO public.sale_items(id,sale_id,item_name,item_type,quantity,unit_price_minor,discount_minor,tax_minor,line_total_minor,currency_code)
VALUES
 ('82000000-0000-0000-0000-000000000002','81000000-0000-0000-0000-000000000002','itemized seller','product',1,100,0,0,100,'IRT'),
 ('82000000-0000-0000-0000-000000000004','81000000-0000-0000-0000-000000000004','itemized manager','product',1,100,0,0,100,'IRT');

INSERT INTO public.sale_returns(id,sale_id,created_by,status)
VALUES ('83000000-0000-0000-0000-000000000005','81000000-0000-0000-0000-000000000005','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','rejected');

-- Seller quick-sale: empty items is permitted only because there are no original sale_items.
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);
SELECT public.edit_org_sale_v2(
 '81000000-0000-0000-0000-000000000001',NULL,'seller quick after',120,'[]'::jsonb,NULL
);
DO $$
BEGIN
 IF (SELECT amount_minor FROM public.sales WHERE id='81000000-0000-0000-0000-000000000001') <> 120
    OR EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id='81000000-0000-0000-0000-000000000001') THEN
   RAISE EXCEPTION 'seller quick-sale edit did not persist correctly';
 END IF;
END $$;

-- Seller itemized edit cannot erase the original rows with an empty array.
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_v2(
   '81000000-0000-0000-0000-000000000002',NULL,'seller itemized after',120,'[]'::jsonb,NULL
  );
  RAISE EXCEPTION 'seller itemized empty-array edit unexpectedly succeeded';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='seller itemized empty-array edit unexpectedly succeeded' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Items required for itemized sale%' THEN RAISE; END IF;
 END;
 IF (SELECT count(*) FROM public.sale_items WHERE sale_id='81000000-0000-0000-0000-000000000002') <> 1 THEN
  RAISE EXCEPTION 'seller itemized edit deleted original item';
 END IF;
END $$;

-- Manager quick-sale: same empty-array compatibility, including amount changes.
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',false);
SELECT public.edit_org_sale_manager_v2(
 '81000000-0000-0000-0000-000000000003',NULL,'manager quick after',130,'[]'::jsonb,'manager reason',NULL
);
DO $$
BEGIN
 IF (SELECT amount_minor FROM public.sales WHERE id='81000000-0000-0000-0000-000000000003') <> 130
    OR EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id='81000000-0000-0000-0000-000000000003') THEN
   RAISE EXCEPTION 'manager quick-sale edit did not persist correctly';
 END IF;
END $$;

-- Manager itemized edit cannot erase item rows with an empty array.
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_manager_v2(
   '81000000-0000-0000-0000-000000000004',NULL,'manager itemized after',130,'[]'::jsonb,'manager reason',NULL
  );
  RAISE EXCEPTION 'manager itemized empty-array edit unexpectedly succeeded';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='manager itemized empty-array edit unexpectedly succeeded' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Items required for itemized sale%' THEN RAISE; END IF;
 END;
 IF (SELECT count(*) FROM public.sale_items WHERE sale_id='81000000-0000-0000-0000-000000000004') <> 1 THEN
  RAISE EXCEPTION 'manager itemized edit deleted original item';
 END IF;
END $$;

-- Both edit roles must reject any sale that already has return history.
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_manager_v2(
   '81000000-0000-0000-0000-000000000005',NULL,'history edit',100,'[]'::jsonb,'manager reason',NULL
  );
  RAISE EXCEPTION 'manager edited a sale with return history';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='manager edited a sale with return history' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Sale has a return%' THEN RAISE; END IF;
 END;
END $$;

SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_v2(
   '81000000-0000-0000-0000-000000000005',NULL,'history edit',100,'[]'::jsonb,NULL
  );
  RAISE EXCEPTION 'seller edited a sale with return history';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='seller edited a sale with return history' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Sale has a return%' THEN RAISE; END IF;
 END;
END $$;

SELECT 'PASS: seller/manager quick-sale compatibility, itemized empty-array protection, and return-history edit guards.' AS result;


-- Period-lock RPC parity: the seller and manager edit entry points must
-- reject a sale whose Tehran-local sold date is covered by period_locks.
-- This calls the actual candidate RPCs, not only the standalone trigger fixture.
INSERT INTO public.period_locks(organization_id,period_start,period_end)
SELECT 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
       (sold_at AT TIME ZONE 'Asia/Tehran')::date,
       (sold_at AT TIME ZONE 'Asia/Tehran')::date
FROM public.sales
WHERE id IN (
 '81000000-0000-0000-0000-000000000001',
 '81000000-0000-0000-0000-000000000003'
);

SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',false);
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_v2(
   '81000000-0000-0000-0000-000000000001',NULL,'must remain locked',140,'[]'::jsonb,NULL
  );
  RAISE EXCEPTION 'seller edit unexpectedly passed a closed period';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='seller edit unexpectedly passed a closed period' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Period is closed%' THEN RAISE; END IF;
 END;
 IF (SELECT amount_minor FROM public.sales WHERE id='81000000-0000-0000-0000-000000000001') <> 120 THEN
  RAISE EXCEPTION 'seller closed-period edit changed sale data';
 END IF;
END $$;

SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',false);
DO $$
BEGIN
 BEGIN
  PERFORM public.edit_org_sale_manager_v2(
   '81000000-0000-0000-0000-000000000003',NULL,'must remain locked',150,'[]'::jsonb,'closed period test',NULL
  );
  RAISE EXCEPTION 'manager edit unexpectedly passed a closed period';
 EXCEPTION WHEN OTHERS THEN
  IF SQLERRM='manager edit unexpectedly passed a closed period' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%Period is closed%' THEN RAISE; END IF;
 END;
 IF (SELECT amount_minor FROM public.sales WHERE id='81000000-0000-0000-0000-000000000003') <> 130 THEN
  RAISE EXCEPTION 'manager closed-period edit changed sale data';
 END IF;
END $$;

SELECT 'PASS: seller and manager edit RPCs reject closed Tehran periods without changing sale values.' AS result;
