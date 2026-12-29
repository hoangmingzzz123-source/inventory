drop function if exists public.reset_organization_data(text);

-- Keep the tenant and membership intact. Delete business records in FK order.
create or replace function public.reset_organization_data(p_org_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  current_org_id uuid;
  current_org_name text;
  actor_role text;
  recent_otp_verified boolean;
begin
  if actor_id is null then
    raise exception 'Authentication is required';
  end if;

  select exists (
    select 1
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as auth_method(value)
    where value ->> 'method' = 'totp'
      and case
        when coalesce(value ->> 'timestamp', '') ~ '^[0-9]+(\.[0-9]+)?$'
          then to_timestamp((value ->> 'timestamp')::double precision)
            between now() - interval '5 minutes' and now() + interval '1 minute'
        else false
      end
  ) into recent_otp_verified;

  if auth.jwt()->>'aal' is distinct from 'aal2' or not recent_otp_verified then
    raise exception 'A recent authenticator verification is required';
  end if;

  select profile.org_id, profile.role
    into current_org_id, actor_role
  from public.profiles profile
  where profile.id = actor_id for update;

  if current_org_id is null or p_org_id is distinct from current_org_id or lower(trim(coalesce(actor_role, ''))) <> 'admin' then
    raise exception 'Only an organization administrator can clear organization data';
  end if;

  select organization.name
    into current_org_name
  from public.organizations organization
  where organization.id = current_org_id
  for update;

  if current_org_name is null then
    raise exception 'The active organization was not found';
  end if;

  -- Explicitly scope each delete. Keep user triggers, permissions and RLS intact.
  update public.delivery_notes set invoice_id = null where org_id = current_org_id;
  update public.invoices set delivery_id = null where org_id = current_org_id;
  delete from public.sales_returns where org_id = current_org_id;
  delete from public.purchase_returns where org_id = current_org_id;
  delete from public.finance_transactions where org_id = current_org_id;
  delete from public.cash_book where org_id = current_org_id;
  delete from public.invoices where org_id = current_org_id;
  delete from public.delivery_notes where org_id = current_org_id;
  delete from public.sales_orders where org_id = current_org_id;
  delete from public.quotation_item_references where org_id = current_org_id;
  delete from public.inventory_cost_allocations where org_id = current_org_id;
  delete from public.inventory_cost_layers where org_id = current_org_id;
  delete from public.inventory_ledger where org_id = current_org_id;
  delete from public.inventory_reservations where org_id = current_org_id;
  perform set_config('app.resetting_org', current_org_id::text, true);
  delete from public.purchase_order_items item using public.purchase_orders po
    where po.id = item.po_id and po.org_id = current_org_id;
  perform set_config('app.resetting_org', '', true);
  delete from public.quotation_allocations where org_id = current_org_id;
  delete from public.goods_receipts where org_id = current_org_id;
  delete from public.purchase_orders where org_id = current_org_id;
  delete from public.quotations where org_id = current_org_id;
  delete from public.quotation_templates where org_id = current_org_id;
  delete from public.quotation_settings where org_id = current_org_id;
  delete from public.quotation_daily_sequences where org_id = current_org_id;
  delete from public.inventory_adjustments where org_id = current_org_id;
  delete from public.inventory_transfers where org_id = current_org_id;
  delete from public.inventory_balance where org_id = current_org_id;
  delete from public.product_suppliers where org_id = current_org_id;
  delete from public.products where org_id = current_org_id;
  delete from public.categories where org_id = current_org_id;
  delete from public.brands where org_id = current_org_id;
  delete from public.units where org_id = current_org_id;
  delete from public.warehouses where org_id = current_org_id;
  delete from public.customers where org_id = current_org_id;
  delete from public.suppliers where org_id = current_org_id;
  delete from public.company_settings where org_id = current_org_id;
  delete from public.notification_states where org_id = current_org_id;
  delete from public.organization_invitations where org_id = current_org_id;
  delete from public.audit_events where org_id = current_org_id;
  delete from public.demo_runs where org_id = current_org_id;
  insert into public.audit_events (org_id, actor_id, entity, action, entity_ref)
  values (current_org_id, actor_id, 'organizations', 'RESET', current_org_id::text);
  return current_org_id;
end;
$$;

revoke all on function public.reset_organization_data(uuid) from public, anon;
grant execute on function public.reset_organization_data(uuid) to authenticated;
