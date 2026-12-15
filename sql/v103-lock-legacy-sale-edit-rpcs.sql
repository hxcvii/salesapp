-- v103: lock legacy sale-edit RPCs after all clients use the reason-aware v2 functions.
-- Active v103 frontend calls edit_org_sale_v2 / edit_org_sale_manager_v2.
-- The old functions do not enforce the required manager edit reason.
revoke execute on function public.edit_org_sale_manager(uuid, uuid, text, bigint, jsonb) from authenticated;
revoke execute on function public.edit_org_sale(uuid, uuid, text, bigint, jsonb) from authenticated;
