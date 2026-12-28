-- Controle de Estoque: estrutura inicial.
-- O aplicativo só LÊ as tabelas; toda gravação passa pelas funções abaixo,
-- que conferem permissão e mantêm saldo, custo e histórico coerentes.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- Tabelas

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text,
  role text not null default 'funcionario' check (role in ('dona', 'funcionario')),
  active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  brand text,
  category text,
  barcode text,
  sale_price numeric(12, 2) not null default 0 check (sale_price >= 0),
  min_stock integer not null default 0 check (min_stock >= 0),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_barcode_key on public.products (barcode)
  where barcode is not null;
create index products_name_idx on public.products (lower(name));

-- Custos ficam em tabelas separadas para que só a dona consiga lê-los.
create table public.product_costs (
  product_id uuid primary key references public.products (id) on delete cascade,
  avg_cost numeric(14, 4) not null check (avg_cost >= 0)
);

create table public.operations (
  id uuid primary key,
  type text not null check (type in ('entrada', 'venda', 'perda', 'contagem', 'estorno')),
  note text,
  user_id uuid not null references public.profiles (id),
  reverses uuid unique references public.operations (id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index operations_created_idx on public.operations (created_at desc);
create index operations_user_idx on public.operations (user_id);

create table public.movements (
  id bigint generated always as identity primary key,
  operation_id uuid not null references public.operations (id),
  product_id uuid not null references public.products (id),
  delta integer not null,
  balance integer not null,
  unit_price numeric(12, 2)
);
create index movements_operation_idx on public.movements (operation_id);
create index movements_product_idx on public.movements (product_id, id desc);

create table public.movement_costs (
  movement_id bigint primary key references public.movements (id),
  unit_cost numeric(14, 4) not null
);

-- ---------------------------------------------------------- Permissões

create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active)
$$;

create function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.active and p.role = 'dona')
$$;

create function private.require_member() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Seu acesso não está liberado.'; end if;
end $$;

create function private.require_owner() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_owner() then raise exception 'Somente a dona da loja pode fazer isso.'; end if;
end $$;

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.operations enable row level security;
alter table public.movements enable row level security;
alter table public.movement_costs enable row level security;

create policy "ver equipe" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_member()));
create policy "ver produtos" on public.products for select to authenticated
  using ((select private.is_member()));
create policy "ver custos" on public.product_costs for select to authenticated
  using ((select private.is_owner()));
create policy "ver operacoes" on public.operations for select to authenticated
  using ((select private.is_member()));
create policy "ver movimentos" on public.movements for select to authenticated
  using ((select private.is_member()));
create policy "ver custos dos movimentos" on public.movement_costs for select to authenticated
  using ((select private.is_owner()));

revoke all on public.profiles, public.products, public.product_costs,
  public.operations, public.movements, public.movement_costs from anon, authenticated;
grant select on public.profiles, public.products, public.product_costs,
  public.operations, public.movements, public.movement_costs to authenticated;

-- ------------------------------------------------------------- Usuários

-- A primeira conta criada vira a dona. As demais esperam liberação.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare first_user boolean;
begin
  perform pg_advisory_xact_lock(724501);
  select not exists (select 1 from public.profiles) into first_user;
  insert into public.profiles (id, name, email, role, active) values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1), 'Sem nome'),
    new.email,
    case when first_user then 'dona' else 'funcionario' end,
    first_user
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function public.set_member(p_id uuid, p_role text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_id = auth.uid() then raise exception 'Você não pode alterar o seu próprio acesso.'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_id;
  if not found then raise exception 'Pessoa não encontrada.'; end if;
end $$;

-- -------------------------------------------------------- Movimentações

-- Único lugar que altera saldo e custo médio. O chamador já travou o produto.
create function private.apply_movement(
  p_operation uuid, p_product uuid, p_delta integer, p_price numeric, p_cost numeric
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_product public.products;
  v_avg numeric;
  v_cost numeric;
  v_new numeric;
  v_movement bigint;
begin
  select * into v_product from public.products where id = p_product for update;
  if v_product.stock + p_delta < 0 then
    raise exception 'Estoque insuficiente de "%": há % em estoque.', v_product.name, v_product.stock;
  end if;
  select avg_cost into v_avg from public.product_costs where product_id = p_product;
  v_cost := coalesce(p_cost, v_avg);

  -- Custo médio ponderado. Sem custo informado, a média não muda.
  if p_cost is not null and p_delta <> 0 then
    if v_avg is null or v_product.stock = 0 then
      v_new := p_cost;
    elsif v_product.stock + p_delta = 0 then
      v_new := v_avg;
    else
      v_new := (v_product.stock * v_avg + p_delta * p_cost) / (v_product.stock + p_delta);
      if v_new < 0 then v_new := v_avg; end if;
    end if;
    insert into public.product_costs values (p_product, round(v_new, 4))
      on conflict (product_id) do update set avg_cost = excluded.avg_cost;
  end if;

  update public.products set stock = stock + p_delta, updated_at = now() where id = p_product;
  insert into public.movements (operation_id, product_id, delta, balance, unit_price)
    values (p_operation, p_product, p_delta, v_product.stock + p_delta, p_price)
    returning id into v_movement;
  if v_cost is not null then
    insert into public.movement_costs values (v_movement, v_cost);
  end if;
end $$;

-- p_id é gerado no aparelho: se a internet cair e o envio for repetido,
-- a mesma operação não é registrada duas vezes.
-- p_items: [{"product_id", "qty", "unit_price"?, "unit_cost"?}]
-- Em 'contagem', qty é a quantidade contada na prateleira.
create function public.register_operation(
  p_id uuid, p_type text, p_items jsonb, p_note text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_item record;
  v_product public.products;
  v_delta integer;
begin
  perform private.require_member();
  if p_type is null or p_type not in ('entrada', 'venda', 'perda', 'contagem') then
    raise exception 'Tipo de movimentação inválido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Adicione pelo menos um produto.';
  end if;

  insert into public.operations (id, type, note, user_id)
    values (p_id, p_type, nullif(trim(p_note), ''), auth.uid())
    on conflict (id) do nothing;
  if not found then
    if exists (select 1 from public.operations where id = p_id and user_id = auth.uid()) then
      return p_id;
    end if;
    raise exception 'Movimentação já registrada por outra pessoa.';
  end if;

  if (select count(*) <> count(distinct x.product_id)
      from jsonb_to_recordset(p_items) as x(product_id uuid)) then
    raise exception 'O mesmo produto aparece mais de uma vez.';
  end if;

  -- Ordem fixa evita que duas vendas simultâneas travem uma à outra.
  for v_item in
    select * from jsonb_to_recordset(p_items)
      as x(product_id uuid, qty integer, unit_price numeric, unit_cost numeric)
    order by x.product_id
  loop
    select * into v_product from public.products where id = v_item.product_id for update;
    if not found or not v_product.active then
      raise exception 'Produto não encontrado ou arquivado.';
    end if;
    if v_item.qty is null or v_item.qty < 0 or (v_item.qty = 0 and p_type <> 'contagem') then
      raise exception 'Quantidade inválida para "%".', v_product.name;
    end if;
    if v_item.unit_price < 0 or v_item.unit_cost < 0 then
      raise exception 'Valor inválido para "%".', v_product.name;
    end if;
    if v_item.unit_cost is not null then
      if p_type <> 'entrada' then raise exception 'Custo só pode ser informado em entradas.'; end if;
      perform private.require_owner();
    end if;
    v_delta := case p_type
      when 'entrada' then v_item.qty
      when 'contagem' then v_item.qty - v_product.stock
      else -v_item.qty end;
    perform private.apply_movement(p_id, v_product.id, v_delta,
      case when p_type = 'venda' then coalesce(v_item.unit_price, v_product.sale_price) end,
      v_item.unit_cost);
  end loop;
  return p_id;
end $$;

-- Cancelar não apaga: cria um estorno com os valores invertidos.
create function public.cancel_operation(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_op public.operations;
  v_mov record;
  v_new uuid := gen_random_uuid();
begin
  perform private.require_owner();
  select * into v_op from public.operations where id = p_id for update;
  if not found then raise exception 'Movimentação não encontrada.'; end if;
  if v_op.type = 'estorno' then raise exception 'Um estorno não pode ser cancelado.'; end if;
  if v_op.cancelled_at is not null then raise exception 'Esta movimentação já foi cancelada.'; end if;

  update public.operations set cancelled_at = now() where id = p_id;
  insert into public.operations (id, type, user_id, reverses)
    values (v_new, 'estorno', auth.uid(), p_id);
  for v_mov in
    select m.product_id, m.delta, m.unit_price, c.unit_cost
    from public.movements m left join public.movement_costs c on c.movement_id = m.id
    where m.operation_id = p_id order by m.product_id
  loop
    perform private.apply_movement(v_new, v_mov.product_id, -v_mov.delta, v_mov.unit_price, v_mov.unit_cost);
  end loop;
  return v_new;
end $$;

-- ------------------------------------------------------------- Produtos

create function public.save_product(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_cost numeric := (p ->> 'cost')::numeric;
  v_initial integer := coalesce((p ->> 'initial_stock')::integer, 0);
  v_op uuid := gen_random_uuid();
begin
  perform private.require_owner();
  if nullif(trim(p ->> 'name'), '') is null then raise exception 'Informe o nome do produto.'; end if;
  if v_cost < 0 or v_initial < 0 then raise exception 'Valores não podem ser negativos.'; end if;

  begin
    if v_new then
      insert into public.products (name, brand, category, barcode, sale_price, min_stock)
      values (trim(p ->> 'name'), nullif(trim(p ->> 'brand'), ''), nullif(trim(p ->> 'category'), ''),
        nullif(trim(p ->> 'barcode'), ''), coalesce((p ->> 'sale_price')::numeric, 0),
        coalesce((p ->> 'min_stock')::integer, 0))
      returning id into v_id;
    else
      update public.products set
        name = trim(p ->> 'name'), brand = nullif(trim(p ->> 'brand'), ''),
        category = nullif(trim(p ->> 'category'), ''), barcode = nullif(trim(p ->> 'barcode'), ''),
        sale_price = coalesce((p ->> 'sale_price')::numeric, 0),
        min_stock = coalesce((p ->> 'min_stock')::integer, 0),
        active = coalesce((p ->> 'active')::boolean, active), updated_at = now()
      where id = v_id;
      if not found then raise exception 'Produto não encontrado.'; end if;
    end if;
  exception when unique_violation then
    raise exception 'Já existe um produto com o código de barras %.', p ->> 'barcode';
  end;

  if v_cost is not null then
    insert into public.product_costs values (v_id, v_cost)
      on conflict (product_id) do update set avg_cost = excluded.avg_cost;
  elsif p ? 'cost' then
    delete from public.product_costs where product_id = v_id;
  end if;

  if v_new and v_initial > 0 then
    insert into public.operations (id, type, note, user_id) values (v_op, 'entrada', 'Estoque inicial', auth.uid());
    perform private.apply_movement(v_op, v_id, v_initial, null, v_cost);
  end if;
  return v_id;
end $$;

-- Importação de planilha. Produto existente (mesmo código, ou mesmo nome quando
-- não há código) tem o cadastro atualizado e o saldo preservado; a quantidade
-- só vale para produto novo. Assim, repetir a importação não duplica estoque.
create function public.import_products(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_id uuid;
  v_op uuid;
  v_created integer := 0;
  v_updated integer := 0;
begin
  perform private.require_owner();
  for r in
    select nullif(trim(x.name), '') as name, nullif(trim(x.brand), '') as brand,
      nullif(trim(x.category), '') as category, nullif(trim(x.barcode), '') as barcode,
      x.sale_price, x.cost, x.min_stock, x.stock
    from jsonb_to_recordset(p_rows) as x(name text, brand text, category text, barcode text,
      sale_price numeric, cost numeric, min_stock integer, stock integer)
  loop
    if r.name is null then raise exception 'Há uma linha sem nome de produto.'; end if;
    v_id := null;
    if r.barcode is not null then
      select id into v_id from public.products where barcode = r.barcode;
    end if;
    if v_id is null then
      select id into v_id from public.products
        where lower(name) = lower(r.name) and (r.barcode is null or barcode is null)
        order by active desc, created_at limit 1;
    end if;

    if v_id is null then
      insert into public.products (name, brand, category, barcode, sale_price, min_stock)
        values (r.name, r.brand, r.category, r.barcode, coalesce(r.sale_price, 0), coalesce(r.min_stock, 0))
        returning id into v_id;
      v_created := v_created + 1;
      if r.cost is not null then insert into public.product_costs values (v_id, r.cost); end if;
      if coalesce(r.stock, 0) > 0 then
        if v_op is null then
          v_op := gen_random_uuid();
          insert into public.operations (id, type, note, user_id)
            values (v_op, 'entrada', 'Importação de planilha', auth.uid());
        end if;
        perform private.apply_movement(v_op, v_id, r.stock, null, r.cost);
      end if;
    else
      update public.products set name = r.name, brand = coalesce(r.brand, brand),
        category = coalesce(r.category, category), barcode = coalesce(r.barcode, barcode),
        sale_price = coalesce(r.sale_price, sale_price), min_stock = coalesce(r.min_stock, min_stock),
        active = true, updated_at = now()
      where id = v_id;
      if r.cost is not null then
        insert into public.product_costs values (v_id, r.cost)
          on conflict (product_id) do update set avg_cost = excluded.avg_cost;
      end if;
      v_updated := v_updated + 1;
    end if;
  end loop;
  return jsonb_build_object('created', v_created, 'updated', v_updated);
end $$;

-- ----------------------------------------------------------- Relatórios

create function public.report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform private.require_owner();
  with mov as (
    select o.type, (o.created_at at time zone 'America/Sao_Paulo')::date as day,
      o.id as op, m.product_id, -m.delta as qty, m.unit_price, c.unit_cost
    from public.operations o
    join public.movements m on m.operation_id = o.id
    left join public.movement_costs c on c.movement_id = m.id
    where o.type in ('venda', 'perda') and o.cancelled_at is null
      and o.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo'
      and o.created_at < (p_to + 1)::timestamp at time zone 'America/Sao_Paulo'
  ), vendas as (select * from mov where type = 'venda')
  select jsonb_build_object(
    'revenue', coalesce((select sum(qty * unit_price) from vendas), 0),
    'units', coalesce((select sum(qty) from vendas), 0),
    'sales', (select count(distinct op) from vendas),
    -- Lucro considera só itens com custo conhecido; o resto é informado à parte.
    'profit', coalesce((select sum(qty * (unit_price - unit_cost)) from vendas where unit_cost is not null), 0),
    'revenue_without_cost', coalesce((select sum(qty * unit_price) from vendas where unit_cost is null), 0),
    'losses', coalesce((select sum(qty * unit_cost) from mov where type = 'perda'), 0),
    'loss_units', coalesce((select sum(qty) from mov where type = 'perda'), 0),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'revenue', d.revenue) order by d.day)
      from (select day, sum(qty * unit_price) as revenue from vendas group by day) d), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(to_jsonb(t) order by t.units desc, t.name) from (
      select p.id, p.name, sum(v.qty) as units, sum(v.qty * v.unit_price) as revenue,
        sum(v.qty * (v.unit_price - v.unit_cost)) as profit
      from vendas v join public.products p on p.id = v.product_id
      group by p.id, p.name order by units desc, p.name limit 15) t), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- ------------------------------------------------- Quem pode executar

revoke execute on all functions in schema private from public;
grant usage on schema private to authenticated;
grant execute on function private.is_member(), private.is_owner() to authenticated;

revoke execute on function public.set_member(uuid, text, boolean),
  public.register_operation(uuid, text, jsonb, text), public.cancel_operation(uuid),
  public.save_product(jsonb), public.import_products(jsonb), public.report(date, date)
  from public, anon;
grant execute on function public.set_member(uuid, text, boolean),
  public.register_operation(uuid, text, jsonb, text), public.cancel_operation(uuid),
  public.save_product(jsonb), public.import_products(jsonb), public.report(date, date)
  to authenticated;

-- Atualiza o estoque na hora nos outros aparelhos.
alter publication supabase_realtime add table public.products;
