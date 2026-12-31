import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'

let db: PGlite
let dona: string, func: string, estranho: string

async function como(user: string | null) {
  await db.exec('reset role')
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ''])
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`)
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows
const produto = async (p: object) => (await q('select save_product($1) id', [p]))[0].id as string
const op = (type: string, items: object[], id = crypto.randomUUID() as string) =>
  q('select register_operation($1,$2,$3) id', [id, type, JSON.stringify(items)]).then((r) => r[0].id as string)
const saldo = async (id: string) => (await q('select stock from products where id=$1', [id]))[0].stock
const custo = async (id: string) =>
  Number((await q('select avg_cost from product_costs where product_id=$1', [id]))[0]?.avg_cost)
const hoje = `(now() at time zone 'America/Sao_Paulo')::date`

// Migra uma vez e copia: cada teste parte de um banco limpo sem repetir a criação.
let base: PGlite
beforeAll(async () => {
  base = new PGlite()
  await base.exec(readFileSync('tests/stub.sql', 'utf8'))
  for (const f of readdirSync('supabase/migrations').sort())
    await base.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'))
})
afterEach(() => db.close())
beforeEach(async () => {
  db = (await base.clone()) as PGlite
  const novo = async (n: string) =>
    (await q('insert into auth.users(email, raw_user_meta_data) values ($1,$2) returning id', [`${n}@x.com`, { name: n }]))[0].id
  dona = await novo('dona'); func = await novo('func'); estranho = await novo('estranho')
  await como(dona)
  await q(`select set_member($1,'funcionario',true)`, [func])
})

test('só a primeira conta entra liberada, como dona', async () => {
  const r = await q('select name, role, active from profiles order by name')
  expect(r).toEqual([
    { name: 'dona', role: 'dona', active: true },
    { name: 'estranho', role: 'funcionario', active: false },
    { name: 'func', role: 'funcionario', active: true },
  ])
})

test('conta não liberada e visitante não veem nem gravam nada', async () => {
  const p = await produto({ name: 'A', initial_stock: 5 })
  await como(estranho)
  expect(await q('select * from products')).toEqual([])
  expect(await q('select * from operations')).toEqual([])
  await expect(op('venda', [{ product_id: p, qty: 1 }])).rejects.toThrow('não está liberado')
  await expect(q(`select set_member($1,'dona',true)`, [estranho])).rejects.toThrow('Somente a dona')
  await como(null)
  await expect(q('select * from products')).rejects.toThrow('permission denied')
  await expect(op('venda', [{ product_id: p, qty: 1 }])).rejects.toThrow('permission denied')
})

test('funcionário movimenta, mas não vê custo, não cadastra e não cancela', async () => {
  const p = await produto({ name: 'A', cost: 10, sale_price: 25, initial_stock: 5 })
  await como(func)
  const id = await op('venda', [{ product_id: p, qty: 2 }])
  expect(await saldo(p)).toBe(3)
  expect(await q('select * from product_costs')).toEqual([])
  expect(await q('select * from movement_costs')).toEqual([])
  for (const sql of [`save_product('{"name":"B"}')`, `import_products('[{"name":"B"}]')`,
    `cancel_operation('${id}')`, `report(current_date,current_date)`])
    await expect(q(`select ${sql}`)).rejects.toThrow('Somente a dona')
  await expect(op('entrada', [{ product_id: p, qty: 1, unit_cost: 1 }])).rejects.toThrow('Somente a dona')
  await expect(q('update products set stock = 999')).rejects.toThrow('permission denied')
  await expect(q(`select private.apply_movement(null,$1,9,null,null)`, [p])).rejects.toThrow('permission denied')
})

test('venda sem estoque desfaz a operação inteira', async () => {
  const a = await produto({ name: 'A', initial_stock: 5 })
  const b = await produto({ name: 'B', initial_stock: 1 })
  await expect(op('venda', [{ product_id: a, qty: 2 }, { product_id: b, qty: 2 }]))
    .rejects.toThrow('Estoque insuficiente de "B": há 1')
  expect(await saldo(a)).toBe(5)
  expect(await q(`select * from operations where type='venda'`)).toEqual([])
})

test('reenvio da mesma operação não duplica', async () => {
  const p = await produto({ name: 'A', initial_stock: 5 })
  const id = crypto.randomUUID()
  await op('venda', [{ product_id: p, qty: 2 }], id)
  await op('venda', [{ product_id: p, qty: 2 }], id)
  expect(await saldo(p)).toBe(3)
})

test('custo médio ponderado, com e sem custo na entrada, e estorno', async () => {
  const p = await produto({ name: 'A', cost: 10, initial_stock: 10 })
  const e = await op('entrada', [{ product_id: p, qty: 10, unit_cost: 20 }])
  expect(await custo(p)).toBe(15)
  await op('entrada', [{ product_id: p, qty: 5 }])
  expect(await custo(p)).toBe(15)
  await q('select cancel_operation($1)', [e])
  expect(await saldo(p)).toBe(15)
  expect(await custo(p)).toBeCloseTo(11.6667, 3) // 25×15 − 10×20 = 175 em 15 un.
  await expect(q('select cancel_operation($1)', [e])).rejects.toThrow('já foi cancelada')
})

test('contagem ajusta para o valor contado, inclusive zero', async () => {
  const p = await produto({ name: 'A', initial_stock: 10 })
  await op('contagem', [{ product_id: p, qty: 7 }])
  expect(await saldo(p)).toBe(7)
  await op('contagem', [{ product_id: p, qty: 0 }])
  expect(await saldo(p)).toBe(0)
})

test('quantidade inválida, item repetido e operação vazia são recusados', async () => {
  const p = await produto({ name: 'A', initial_stock: 10 })
  await expect(op('venda', [{ product_id: p, qty: -3 }])).rejects.toThrow('Quantidade inválida')
  await expect(op('entrada', [{ product_id: p, qty: 0 }])).rejects.toThrow('Quantidade inválida')
  await expect(op('venda', [{ product_id: p, qty: 1 }, { product_id: p, qty: 1 }])).rejects.toThrow('mais de uma vez')
  await expect(op('venda', [])).rejects.toThrow('pelo menos um')
  await expect(op('estorno', [{ product_id: p, qty: 1 }])).rejects.toThrow('inválido')
})

test('importar duas vezes não duplica produto nem estoque', async () => {
  const rows = JSON.stringify([
    { name: 'Malbec', barcode: '789', cost: 50, sale_price: 120, stock: 4 },
    { name: 'Shampoo', stock: 10 },
  ])
  expect((await q('select import_products($1) r', [rows]))[0].r).toEqual({ created: 2, updated: 0 })
  expect((await q('select import_products($1) r', [rows]))[0].r).toEqual({ created: 0, updated: 2 })
  expect((await q('select sum(stock)::int s, count(*)::int c from products'))[0]).toEqual({ s: 14, c: 2 })
  await q('select import_products($1)', [JSON.stringify([{ name: 'Malbec', barcode: '789' }])])
  expect(Number((await q(`select sale_price from products where barcode='789'`))[0].sale_price)).toBe(120)
})

test('código de barras repetido tem mensagem clara', async () => {
  await produto({ name: 'A', barcode: '789' })
  await expect(produto({ name: 'B', barcode: '789' })).rejects.toThrow('Já existe um produto com o código de barras 789')
})

test('relatório: ganho é 10% do vendido, sem depender de custo, e ignora canceladas', async () => {
  const a = await produto({ name: 'A', cost: 10, sale_price: 25, initial_stock: 10 })
  const b = await produto({ name: 'B', sale_price: 59.99, initial_stock: 10 })
  await op('venda', [{ product_id: a, qty: 2, unit_price: 20 }, { product_id: b, qty: 1 }])
  const x = await op('venda', [{ product_id: a, qty: 3 }])
  await q('select cancel_operation($1)', [x])
  await op('perda', [{ product_id: b, qty: 1 }])
  const [{ r }] = await q(`select report(${hoje},${hoje}) r`)
  expect(r).toMatchObject({ revenue: 99.99, units: 3, sales: 1, profit: 10, losses: 59.99, loss_units: 1 })
  expect(r.days).toHaveLength(1)
  expect(r.top[0]).toMatchObject({ name: 'A', units: 2, revenue: 40, profit: 4 })
})

test('código interno: reimportar reconhece o produto mesmo depois de ganhar código de barras', async () => {
  const linha = JSON.stringify([{ name: 'Malbec', code: 'like_1', sale_price: 50, stock: 4 }])
  await q('select import_products($1)', [linha])
  const [{ id }] = await q(`select id from products where code='like_1'`)
  await q('select save_product($1)', [JSON.stringify({ id, name: 'Malbec Novo', barcode: '789', sale_price: 50 })])
  expect((await q('select import_products($1) r', [linha]))[0].r).toEqual({ created: 0, updated: 1 })
  expect(await q(`select code, barcode, stock from products where id=$1`, [id])).toEqual([{ code: 'like_1', barcode: '789', stock: 4 }])
  await expect(produto({ name: 'B', code: 'like_1' })).rejects.toThrow('Já existe um produto com o código interno like_1')
})

test('arquivar vários: só a dona, sem mexer no saldo', async () => {
  const a = await produto({ name: 'A', initial_stock: 5 }), b = await produto({ name: 'B' })
  expect((await q('select set_products_active($1,false) n', [[a, b]]))[0].n).toBe(2)
  expect(await saldo(a)).toBe(5)
  expect(await q('select 1 from products where active')).toEqual([])
  expect((await q('select set_products_active($1,true) n', [[a]]))[0].n).toBe(1)
  await como(func)
  await expect(q('select set_products_active($1,false)', [[a]])).rejects.toThrow('Somente a dona')
  await como(null)
  await expect(q('select set_products_active($1,false)', [[a]])).rejects.toThrow('permission denied')
})

test('venda com cliente: a receber, conferida, busca sem acento e reenvio', async () => {
  const p = await produto({ name: 'A', sale_price: 10, initial_stock: 5 }), id = crypto.randomUUID()
  const vender = (paid: boolean, i: string = id) => q('select register_sale($1,$2,$3,$4)', [i, JSON.stringify([{ product_id: p, qty: 2 }]), ' João ', paid])
  const ver = async () => (await q('select note, note_search, paid, checked_at is not null conferida from operations where id=$1', [id]))[0]
  await como(func)
  await vender(false)
  expect(await ver()).toEqual({ note: 'João', note_search: 'joao', paid: false, conferida: false })
  await q('select mark_sale($1, p_checked => true)', [id])
  expect(await ver()).toMatchObject({ paid: false, conferida: true })
  await q('select mark_sale($1, p_paid => true)', [id])
  await vender(false)
  expect(await ver()).toMatchObject({ paid: true, conferida: true })
  expect(await saldo(p)).toBe(3)
  await q('select mark_sale($1, p_checked => false)', [id])
  expect(await ver()).toMatchObject({ paid: true, conferida: false })
  const entrada = await op('entrada', [{ product_id: p, qty: 1 }])
  await expect(q('select mark_sale($1, true)', [entrada])).rejects.toThrow('não encontrada')
  await como(dona)
  await q('select cancel_operation($1)', [id])
  await expect(q('select mark_sale($1, true)', [id])).rejects.toThrow('cancelada')
  await como(estranho)
  await expect(vender(true, crypto.randomUUID())).rejects.toThrow()
  await expect(q('select mark_sale($1, true)', [id])).rejects.toThrow()
  await como(null)
  await expect(q('select mark_sale($1, true)', [id])).rejects.toThrow('permission denied')
  await expect(vender(true)).rejects.toThrow('permission denied')
})
