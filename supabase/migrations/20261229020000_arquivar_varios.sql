-- Arquiva ou reativa vários produtos de uma vez. Não mexe no saldo.
create function public.set_products_active(p_ids uuid[], p_active boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  perform private.require_owner();
  update public.products set active = p_active, updated_at = now()
    where id = any (p_ids) and active <> p_active;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke execute on function public.set_products_active(uuid[], boolean) from public, anon;
grant execute on function public.set_products_active(uuid[], boolean) to authenticated;
