-- Tony8 review_return parent-first lock-order candidate
-- Candidate only. Not applied to Staging or Production.
-- Preserves the current RPC signature, SECURITY DEFINER mode, search_path,
-- authorization, status transition, exchange application, and notifications.
-- The parent sale is locked before the return header to serialize review
-- against return-item inserts, whose guard also locks the parent sale first.

begin;

create or replace function public.review_return(p_return_id uuid, p_decision text)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_sale_id uuid;
  r public.sale_returns%rowtype;
  s public.sales%rowtype;
  v_uid uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception 'Invalid decision';
  end if;

  -- Read only the parent key first. Do not lock the child row yet.
  select sr.sale_id
    into v_sale_id
    from public.sale_returns sr
   where sr.id = p_return_id;

  if not found then
    raise exception 'Return not found';
  end if;

  -- Global lock order: parent sale, then return header, then sale items.
  select *
    into s
    from public.sales
   where id = v_sale_id
   for update;

  if not found then
    raise exception 'Sale not found';
  end if;

  select *
    into r
    from public.sale_returns
   where id = p_return_id
   for update;

  if not found
     or r.sale_id is distinct from v_sale_id
     or r.status <> 'requested' then
    raise exception 'Return not pending';
  end if;

  if s.workspace_type <> 'organization'
     or not app_private.can_access_org_branch(s.organization_id, s.branch_id) then
    raise exception 'Not authorized';
  end if;

  update public.sale_returns
     set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_return_id;

  if r.exchange_items is not null then
    if p_decision = 'approve' then
      perform app_private._exchange_apply(p_return_id);
    end if;

    select m.user_id
      into v_uid
      from public.organization_memberships m
     where m.id = s.membership_id;

    if v_uid is not null and v_uid <> auth.uid() then
      perform app_private._notify(
        array[v_uid],
        case when p_decision = 'approve'
          then 'تعویض کالا تأیید و فروش جدید ثبت شد.'
          else 'تعویض کالا رد شد.'
        end || ' (' || left(s.description, 40) || ')',
        'exchange',
        p_return_id::text
      );
    end if;
  end if;

  return true;
end;
$function$;

commit;
