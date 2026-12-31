-- Cada venda é um pedido: cliente ou nota (coluna note), pago ou a receber, conferido ou não.
-- Vendas anteriores a esta migração contam como pagas.
alter table public.operations
  add column paid boolean not null default true,
  add column checked_at timestamptz,
  add column note_search text generated always as (
    translate(lower(note), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) stored;
create index operations_unpaid_idx on public.operations (created_at) where not paid;

-- Venda e pagamento na mesma transação. O reenvio não altera o que já foi registrado.
create function public.register_sale(p_id uuid, p_items jsonb, p_note text, p_paid boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_new boolean := not exists (select 1 from public.operations where id = p_id);
begin
  perform public.register_operation(p_id, 'venda', p_items, p_note);
  if v_new and not p_paid then update public.operations set paid = false where id = p_id; end if;
  return p_id;
end $$;

-- Nulo = não mexe naquele campo.
create function public.mark_sale(p_id uuid, p_checked boolean default null, p_paid boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_member();
  update public.operations set
    checked_at = case when p_checked is null then checked_at when p_checked then coalesce(checked_at, now()) end,
    paid = coalesce(p_paid, paid)
  where id = p_id and type = 'venda' and cancelled_at is null;
  if not found then raise exception 'Venda não encontrada ou cancelada.'; end if;
end $$;

revoke execute on function public.register_sale(uuid, jsonb, text, boolean), public.mark_sale(uuid, boolean, boolean) from public, anon;
grant execute on function public.register_sale(uuid, jsonb, text, boolean), public.mark_sale(uuid, boolean, boolean) to authenticated;
