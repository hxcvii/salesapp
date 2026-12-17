-- Candidate only. Do not apply to a hosted database without separate approval.
begin;
do $guard$
declare v text;
begin
 if to_regprocedure('app_private._validate_return_payload(uuid,jsonb)') is not null then raise exception 'Validator already exists; inspect drift'; end if;
 if exists(
   select 1 from pg_proc p join pg_roles r on r.oid=p.proowner
   where p.oid in ('public.request_return(uuid,text,jsonb)'::regprocedure,'public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure)
     and (r.rolname<>'postgres' or p.prosecdef is not true
       or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]
       or p.proacl::text<>'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}')
 ) then raise exception 'RPC owner/security/search_path/ACL drift; abort candidate'; end if;
 select md5(pg_get_functiondef('public.request_return(uuid,text,jsonb)'::regprocedure)) into v;
 if v <> 'a57bfad9fc10437b088a8796b052367e' then raise exception 'request_return drift: %',v; end if;
 select md5(pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure)) into v;
 if v <> '5422a5dc823bfefb139e41d4649b6a8a' then raise exception 'exchange_sale drift: %',v; end if;
 select md5(pg_get_functiondef('app_private._return_auth(uuid)'::regprocedure)) into v;
 if v <> '5d12dfab3b29d1020f3687577a96b66b' then raise exception '_return_auth drift: %',v; end if;
 select md5(pg_get_functiondef('app_private._exchange_apply(uuid)'::regprocedure)) into v;
 if v <> 'eb52a86cf1316e986b8f9464bef70654' then raise exception '_exchange_apply drift: %',v; end if;
end;$guard$;

create or replace function app_private._validate_return_payload(p_sale_id uuid,p_items jsonb)
returns void language plpgsql set search_path to ''
as $function$
declare v_sale_has_items boolean; v_null_lines integer;
begin
 if p_sale_id is null then raise exception 'Sale is required'; end if;
 if p_items is null or pg_catalog.jsonb_typeof(p_items)<>'array'
    or pg_catalog.jsonb_array_length(p_items)<1 or pg_catalog.jsonb_array_length(p_items)>30 then
   raise exception 'Invalid return items';
 end if;
 if exists(select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid,quantity numeric,unit_refund_minor bigint)
   where x.quantity is null or x.quantity<=0 or x.quantity>9999
      or x.quantity<>pg_catalog.round(x.quantity,3)
      or x.unit_refund_minor is null or x.unit_refund_minor<0 or x.unit_refund_minor>100000000000) then
   raise exception 'Invalid return item values';
 end if;
 select exists(select 1 from public.sale_items si where si.sale_id=p_sale_id) into v_sale_has_items;
 select count(*) into v_null_lines from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid) where x.sale_item_id is null;
 if v_sale_has_items and exists(select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid) where x.sale_item_id is null) then
   raise exception 'Detailed sale return must reference sale items';
 end if;
 if not v_sale_has_items and (exists(select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid) where x.sale_item_id is not null) or v_null_lines<>1) then
   raise exception 'Quick sale requires one aggregate return line';
 end if;
 if exists(select 1 from pg_catalog.jsonb_to_recordset(p_items) as x(sale_item_id uuid)
   where x.sale_item_id is not null and not exists(select 1 from public.sale_items si where si.id=x.sale_item_id and si.sale_id=p_sale_id)) then
   raise exception 'Return item does not belong to sale';
 end if;
end;$function$;

revoke all on function app_private._validate_return_payload(uuid,jsonb) from public;
revoke all on function app_private._validate_return_payload(uuid,jsonb) from anon;
revoke all on function app_private._validate_return_payload(uuid,jsonb) from authenticated;
revoke all on function app_private._validate_return_payload(uuid,jsonb) from service_role;
grant execute on function app_private._validate_return_payload(uuid,jsonb) to postgres;

create or replace function public.request_return(p_sale_id uuid,p_reason text,p_items jsonb)
returns uuid language plpgsql security definer set search_path to 'pg_catalog','public'
as $function$
declare v_role text; s public.sales%rowtype; v_status text; v_id uuid:=gen_random_uuid(); x record; v_name text;
begin
 v_role:=app_private._return_auth(p_sale_id);
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'Sale not found'; end if;
 perform app_private._validate_return_payload(p_sale_id,p_items);
 v_status:=case when v_role='self' then 'completed' when v_role='manager' then 'approved' else 'requested' end;
 insert into public.sale_returns(id,sale_id,created_by,reason,status,reviewed_by,reviewed_at)
 values(v_id,p_sale_id,auth.uid(),nullif(btrim(p_reason),''),v_status,
        case when v_status<>'requested' then auth.uid() end,case when v_status<>'requested' then now() end);
 for x in select * from pg_catalog.jsonb_to_recordset(p_items) as t(sale_item_id uuid,quantity numeric,unit_refund_minor bigint)
 loop
  if x.sale_item_id is null then v_name:=s.description;
  else select si.item_name into v_name from public.sale_items si where si.id=x.sale_item_id and si.sale_id=p_sale_id; end if;
  insert into public.sale_return_items(return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code)
  values(v_id,p_sale_id,x.sale_item_id,coalesce(v_name,s.description),x.quantity,x.unit_refund_minor,round(x.quantity*x.unit_refund_minor)::bigint,s.currency_code);
 end loop;
 return v_id;
end;$function$;

create or replace function public.exchange_sale(p_sale_id uuid,p_return_items jsonb,p_new_items jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'pg_catalog','public'
as $function$
declare v_role text; s public.sales%rowtype; v_status text; v_id uuid:=gen_random_uuid(); x record; v_name text;
 v_new jsonb; v_total bigint; v_refund bigint:=0; v_sale uuid; v_reason text:=btrim(coalesce(p_reason,''));
begin
 v_role:=app_private._return_auth(p_sale_id);
 select * into s from public.sales where id=p_sale_id;
 if not found then raise exception 'Sale not found'; end if;
 if s.workspace_type<>'organization' then raise exception 'Exchange is for organization sales'; end if;
 if v_role not in ('seller','manager') then raise exception 'Not authorized'; end if;
 if char_length(v_reason)<3 or char_length(v_reason)>300 then raise exception 'Reason required'; end if;
 perform app_private._validate_return_payload(p_sale_id,p_return_items);
 if p_new_items is null or jsonb_typeof(p_new_items)<>'array' or jsonb_array_length(p_new_items) not between 1 and 30 then raise exception 'No new items'; end if;
 if exists(select 1 from jsonb_to_recordset(p_new_items) as t(item_name text,item_type text,quantity numeric,unit_price_minor bigint)
  where btrim(coalesce(t.item_name,''))='' or char_length(t.item_name)>120
   or t.quantity is null or t.quantity<=0 or t.quantity>9999 or t.quantity<>round(t.quantity,3)
   or t.unit_price_minor is null or t.unit_price_minor<0 or t.unit_price_minor>100000000000) then raise exception 'Invalid new items'; end if;
 select jsonb_agg(jsonb_build_object('item_name',btrim(t.item_name),'item_type',coalesce(nullif(t.item_type,''),'product'),
    'quantity',t.quantity,'unit_price_minor',t.unit_price_minor,'line_total_minor',round(t.quantity*t.unit_price_minor)::bigint)),
    coalesce(sum(round(t.quantity*t.unit_price_minor)::bigint),0)
 into v_new,v_total from jsonb_to_recordset(p_new_items) as t(item_name text,item_type text,quantity numeric,unit_price_minor bigint);
 if v_total<=0 then raise exception 'New items total must be positive'; end if;
 v_status:=case when v_role='manager' then 'approved' else 'requested' end;
 insert into public.sale_returns(id,sale_id,created_by,reason,status,reviewed_by,reviewed_at,exchange_items)
 values(v_id,p_sale_id,auth.uid(),'تعویض: '||v_reason,v_status,
  case when v_status<>'requested' then auth.uid() end,case when v_status<>'requested' then now() end,v_new);
 for x in select * from jsonb_to_recordset(p_return_items) as t(sale_item_id uuid,quantity numeric,unit_refund_minor bigint)
 loop
  if x.sale_item_id is null then v_name:=s.description;
  else select si.item_name into v_name from public.sale_items si where si.id=x.sale_item_id and si.sale_id=p_sale_id; end if;
  insert into public.sale_return_items(return_id,sale_id,sale_item_id,item_name,quantity,unit_refund_minor,refund_total_minor,currency_code)
  values(v_id,p_sale_id,x.sale_item_id,coalesce(v_name,s.description),x.quantity,x.unit_refund_minor,round(x.quantity*x.unit_refund_minor)::bigint,s.currency_code);
  v_refund:=v_refund+round(x.quantity*x.unit_refund_minor)::bigint;
 end loop;
 if v_status='approved' then v_sale:=app_private._exchange_apply(v_id); end if;
 update public.sale_returns set exchange_diff_minor=v_total-v_refund where id=v_id;
 return jsonb_build_object('return_id',v_id,'status',v_status,'refund_minor',v_refund,'new_total_minor',v_total,'diff_minor',v_total-v_refund,'new_sale_id',v_sale);
end;$function$;

do $verify$
declare v text;
begin
 select md5(pg_get_functiondef('app_private._validate_return_payload(uuid,jsonb)'::regprocedure)) into v;
 if position('Detailed sale return must reference sale items' in pg_get_functiondef('app_private._validate_return_payload(uuid,jsonb)'::regprocedure))=0 then raise exception 'Validator postcondition failed'; end if;
 select md5(pg_get_functiondef('public.request_return(uuid,text,jsonb)'::regprocedure)) into v;
 if position('app_private._validate_return_payload' in pg_get_functiondef('public.request_return(uuid,text,jsonb)'::regprocedure))=0 then raise exception 'request_return validator call missing'; end if;
 select md5(pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure)) into v;
 if position('app_private._validate_return_payload' in pg_get_functiondef('public.exchange_sale(uuid,jsonb,jsonb,text)'::regprocedure))=0 then raise exception 'exchange_sale validator call missing'; end if;
 if not has_function_privilege('authenticated','public.request_return(uuid,text,jsonb)','EXECUTE')
  or not has_function_privilege('authenticated','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE')
  or has_function_privilege('anon','public.request_return(uuid,text,jsonb)','EXECUTE')
  or has_function_privilege('anon','public.exchange_sale(uuid,jsonb,jsonb,text)','EXECUTE') then raise exception 'Public RPC ACL mismatch'; end if;
 if has_function_privilege('anon','app_private._validate_return_payload(uuid,jsonb)','EXECUTE')
  or has_function_privilege('authenticated','app_private._validate_return_payload(uuid,jsonb)','EXECUTE')
  or has_function_privilege('service_role','app_private._validate_return_payload(uuid,jsonb)','EXECUTE') then raise exception 'Validator helper is exposed'; end if;
end;$verify$;
commit;
