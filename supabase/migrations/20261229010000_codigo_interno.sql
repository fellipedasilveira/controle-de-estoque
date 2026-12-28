-- Código interno (o do fornecedor/sistema antigo), separado do código de barras
-- da embalagem. Trocar um não apaga o outro, e reimportar a planilha continua
-- reconhecendo o produto pelo código interno.

alter table public.products add column code text;
create unique index products_code_key on public.products (code) where code is not null;

create or replace function public.save_product(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_new boolean := v_id is null;
  v_cost numeric := (p ->> 'cost')::numeric;
  v_initial integer := coalesce((p ->> 'initial_stock')::integer, 0);
  v_op uuid := gen_random_uuid();
  v_constraint text;
begin
  perform private.require_owner();
  if nullif(trim(p ->> 'name'), '') is null then raise exception 'Informe o nome do produto.'; end if;
  if v_cost < 0 or v_initial < 0 then raise exception 'Valores não podem ser negativos.'; end if;

  begin
    if v_new then
      insert into public.products (name, brand, category, barcode, code, sale_price, min_stock)
      values (trim(p ->> 'name'), nullif(trim(p ->> 'brand'), ''), nullif(trim(p ->> 'category'), ''),
        nullif(trim(p ->> 'barcode'), ''), nullif(trim(p ->> 'code'), ''), coalesce((p ->> 'sale_price')::numeric, 0),
        coalesce((p ->> 'min_stock')::integer, 0))
      returning id into v_id;
    else
      update public.products set
        name = trim(p ->> 'name'), brand = nullif(trim(p ->> 'brand'), ''),
        category = nullif(trim(p ->> 'category'), ''), barcode = nullif(trim(p ->> 'barcode'), ''),
        code = case when p ? 'code' then nullif(trim(p ->> 'code'), '') else code end,
        sale_price = coalesce((p ->> 'sale_price')::numeric, 0),
        min_stock = coalesce((p ->> 'min_stock')::integer, 0),
        active = coalesce((p ->> 'active')::boolean, active), updated_at = now()
      where id = v_id;
      if not found then raise exception 'Produto não encontrado.'; end if;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'products_code_key' then
      raise exception 'Já existe um produto com o código interno %.', p ->> 'code';
    end if;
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

create or replace function public.import_products(p_rows jsonb) returns jsonb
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
      nullif(trim(x.code), '') as code,
      x.sale_price, x.cost, x.min_stock, x.stock
    from jsonb_to_recordset(p_rows) as x(name text, brand text, category text, barcode text, code text,
      sale_price numeric, cost numeric, min_stock integer, stock integer)
  loop
    if r.name is null then raise exception 'Há uma linha sem nome de produto.'; end if;
    v_id := null;
    if r.barcode is not null then
      select id into v_id from public.products where barcode = r.barcode;
    end if;
    if v_id is null and r.code is not null then
      select id into v_id from public.products where code = r.code;
    end if;
    if v_id is null then
      select id into v_id from public.products
        where lower(name) = lower(r.name) and (r.barcode is null or barcode is null)
          and (r.code is null or code is null)
        order by active desc, created_at limit 1;
    end if;

    if v_id is null then
      insert into public.products (name, brand, category, barcode, code, sale_price, min_stock)
        values (r.name, r.brand, r.category, r.barcode, r.code, coalesce(r.sale_price, 0), coalesce(r.min_stock, 0))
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
        code = coalesce(r.code, code),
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
exception when unique_violation then
  raise exception 'O código de "%" já pertence a outro produto.', r.name;
end $$;
