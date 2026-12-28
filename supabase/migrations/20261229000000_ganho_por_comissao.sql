-- A loja paga pelo produto o mesmo valor pelo qual vende e ganha 10% do que
-- é vendido. O ganho deixa de depender de custo. As tabelas de custo ficam
-- sem uso (não são apagadas para preservar o que já foi registrado).

create function private.commission_rate() returns numeric
language sql immutable set search_path = '' as $$ select 0.10 $$;
revoke execute on function private.commission_rate() from public;

create or replace function public.report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rate numeric := private.commission_rate();
  v_result jsonb;
begin
  perform private.require_owner();
  with mov as (
    select o.type, (o.created_at at time zone 'America/Sao_Paulo')::date as day,
      o.id as op, p.id as product_id, p.name, -m.delta as qty,
      -- Perda não registra preço: vale o preço atual do produto.
      -m.delta * coalesce(m.unit_price, p.sale_price) as total
    from public.operations o
    join public.movements m on m.operation_id = o.id
    join public.products p on p.id = m.product_id
    where o.type in ('venda', 'perda') and o.cancelled_at is null
      and o.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo'
      and o.created_at < (p_to + 1)::timestamp at time zone 'America/Sao_Paulo'
  ), vendas as (select * from mov where type = 'venda')
  select jsonb_build_object(
    'revenue', coalesce((select sum(total) from vendas), 0),
    'units', coalesce((select sum(qty) from vendas), 0),
    'sales', (select count(distinct op) from vendas),
    'profit', round(coalesce((select sum(total) from vendas), 0) * v_rate, 2),
    'losses', coalesce((select sum(total) from mov where type = 'perda'), 0),
    'loss_units', coalesce((select sum(qty) from mov where type = 'perda'), 0),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'revenue', d.revenue) order by d.day)
      from (select day, sum(total) as revenue from vendas group by day) d), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(t) order by t.units desc, t.name) from (
      select v.product_id as id, v.name, sum(v.qty) as units, sum(v.total) as revenue,
        round(sum(v.total) * v_rate, 2) as profit
      from vendas v group by v.product_id, v.name order by units desc, v.name limit 15) t), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
