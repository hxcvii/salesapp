-- Rollback: only after confirming the exact forward candidate is currently installed.
begin;
do $guard$
declare v text;
begin
 select md5(pg_get_functiondef('app_private._validate_return_payload(uuid,jsonb)'::regprocedure)) into v;
 if v<>'0ce3b5223eb97fcb34e124e5f4c7a2ef' then raise exception 'Unexpected validator: %',v; end if;
 select md5(pg_get_functiondef('public.request_return(uuid,text,jsonb)'::regprocedure)) into v;
 if v<>'9273c0c07c0b1c05a639b25b07ec76eb' then raise exception 'Unexpected request_return: %',v; end if;
 select md5(pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure)) into v;
 if v<>'c267d760a2bc2e1401ae5400034835a0' then raise exception 'Unexpected exchange_sale: %',v; end if;
end;$guard$;

create or replace function public.request_return(p_sale_id uuid,p_reason text,p_items jsonb)
returns uuid language plpgsql security definer set search_path to 'pg_catalog','public'
as $function$
declare v_role text; s public.sales%rowtype; v_status text; v_id uuid:=gen_random_uuid(); x record; v_name text; n int:=0;
begin
 v_role:=app_private._return_auth(p_sale_id);
 select * into s from public.sales where id=p_sale_id;
 v_status:=case when v_role in ('self','manager') then case when v_role='self' then 'completed' else 'approved' end else 'requested' end;
 insert into public.sale_returns(id,sale_id,created_by,reason,status,reviewed_by,reviewed_at)
 values(v_id,p_sale_id,auth.uid(),nullif(btrim(p_reason),''),v_status,case when v_status<>'requested' then auth.uid() end,case when v_status<>'requested' then now() end);
 for x in select * from jsonb_to_recordset(coalesce(p_items,'[]'::jsonb)) as t(sale_item_id uuid,quantity numeric,unit_refund_minor bigint) loop
  if x.quantity is null or x.quantity<=0 or x.unit_refund_minor is null or x.unit_refund_minor<0 then continue; end if;
  if x.sale_item_id is null then v_name:=s.description; else select item_name into v_name from public.sale_items where id=x.sale_item_id and sale_id=p_sale_id; end if;
  insert into public.sale_return_items(return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code)
  values(v_id,p_sale_id,x.sale_item_id,coalesce(v_name,s.description),x.quantity,x.unit_refund_minor,round(x.quantity*x.unit_refund_minor)::bigint,s.currency_code);
  n:=n+1;
 end loop;
 if n=0 then raise exception 'No items selected'; end if;
 return v_id;
end;$function$;

create or replace function public.exchange_sale(p_sale_id uuid,p_return_items jsonb,p_new_items jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public'
as $function$
declare v_role text; s public.sales%rowtype; v_status text; v_id uuid:=gen_random_uuid(); x record; v_name text; n int:=0;
 v_reason text:=btrim(coalesce(p_reason,'')); v_new jsonb; v_total bigint; v_refund bigint:=0; v_sale uuid;
begin
 v_role:=app_private._return_auth(p_sale_id);
 select * into s from public.sales where id=p_sale_id;
 if s.workspace_type<>'organization' then raise exception 'Exchange is for organization sales'; end if;
 if v_role not in ('seller','manager') then raise exception 'Not authorized'; end if;
 if char_length(v_reason)<3 or char_length(v_reason)>300 then raise exception 'Reason required'; end if;
 if p_new_items is null or jsonb_typeof(p_new_items)<>'array' or jsonb_array_length(p_new_items) not between 1 and 30 then raise exception 'No new items'; end if;
 if exists(select 1 from jsonb_to_recordset(p_new_items) as t(item_name text,quantity numeric,unit_price_minor bigint)
  where btrim(coalesce(t.item_name,''))='' or char_length(t.item_name)>120 or t.quantity is null or t.quantity<=0 or t.quantity>9999
   or t.unit_price_minor is null or t.unit_price_minor<0 or t.unit_price_minor>100000000000) then raise exception 'Invalid new items'; end if;
 select jsonb_agg(jsonb_build_object('item_name',btrim(t.item_name),'item_type',coalesce(nullif(t.item_type,''),'product'),'quantity',t.quantity,
  'unit_price_minor',t.unit_price_minor,'line_total_minor',round(t.quantity*t.unit_price_minor)::bigint)),
  coalesce(sum(round(t.quantity*t.unit_price_minor)::bigint),0) into v_new,v_total
 from jsonb_to_recordset(p_new_items) as t(item_name text,item_type text,quantity numeric,unit_price_minor bigint);
 if v_total<=0 then raise exception 'New items total must be positive'; end if;
 v_status:=case when v_role='manager' then 'approved' else 'requested' end;
 insert into public.sale_returns(id,sale_id,created_by,reason,status,reviewed_by,reviewed_at,exchange_items)
 values(v_id,p_sale_id,auth.uid(),'تعویض: '||v_reason,v_status,case when v_status<>'requested' then auth.uid() end,case when v_status<>'requested' then now() end,v_new);
 for x in select * from jsonb_to_recordset(coalesce(p_return_items,'[]'::jsonb)) as t(sale_item_id uuid,quantity numeric,unit_refund_minor bigint) loop
  if x.quantity is null or x.quantity<=0 or x.unit_refund_minor is null or x.unit_refund_minor<0 then continue; end if;
  if x.sale_item_id is null then v_name:=s.description; else select item_name into v_name from public.sale_items where id=x.sale_item_id and sale_id=p_sale_id; end if;
  insert into public.sale_return_items(return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code)
  values(v_id,p_sale_id,x.sale_item_id,coalesce(v_name,s.description),x.quantity,x.unit_refund_minor,round(x.quantity*x.unit_refund_minor)::bigint,s.currency_code);
  v_refund:=v_refund+round(x.quantity*x.unit_refund_minor)::bigint; n:=n+1;
 end loop;
 if n=0 then raise exception 'No items selected'; end if;
 if v_status='approved' then v_sale:=app_private._exchange_apply(v_id); end if;
 update public.sale_returns set exchange_diff_minor=v_total-v_refund where id=v_id;
 return jsonb_build_object('return_id',v_id,'status',v_status,'refund_minor',v_refund,'new_total_minor',v_total,'diff_minor',v_total-v_refund,'new_sale_id',v_sale);
end;$function$;

drop function app_private._validate_return_payload(uuid,jsonb);
commit;
