import { ClipboardCheck, ClipboardList, PackageMinus, PackagePlus, ShoppingBag } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { rpc, useDados } from '../dados'
import { Vazio } from '../ui'
import { acabando, dia, num, reais } from '../util'

export default function Inicio() {
  const { produtos, dona, perfil } = useDados()
  const [hoje, setHoje] = useState<{ revenue: number; sales: number; profit: number } | null>(null)
  useEffect(() => {
    if (dona) rpc<{ revenue: number; sales: number; profit: number }>('report', { p_from: dia(), p_to: dia() }).then(setHoje, () => {})
  }, [dona, produtos])

  const ativos = useMemo(() => produtos.filter((p) => p.active), [produtos])
  const baixos = useMemo(() => ativos.filter(acabando).sort((a, b) => a.stock - a.min_stock - (b.stock - b.min_stock)), [ativos])
  const valor = ativos.reduce((s, p) => s + p.stock * p.sale_price, 0)

  return (
    <>
      <h1>Olá, {perfil.name.split(' ')[0]}</h1>
      <div className="acoes">
        <a href="#movimentar?tipo=venda" className="destaque"><ShoppingBag />Registrar venda</a>
        <a href="#movimentar?tipo=entrada"><PackagePlus />Dar entrada</a>
        <a href="#movimentar?tipo=perda"><PackageMinus />Perda ou uso</a>
        <a href="#movimentar?tipo=contagem"><ClipboardCheck />Contar estoque</a>
        <a href="#conferir" className="inteira"><ClipboardList />Conferir vendas do dia</a>
      </div>
      <dl className="numeros">
        {dona && <div><dt>Vendas hoje</dt><dd>{hoje ? reais(hoje.revenue) : '–'}</dd><small>{hoje ? `${num(hoje.sales)} ${hoje.sales === 1 ? 'venda' : 'vendas'}` : ''}</small></div>}
        {dona && <div><dt>Ganho hoje</dt><dd>{hoje ? reais(hoje.profit) : '–'}</dd><small>10% das vendas</small></div>}
        <div><dt>Unidades em estoque</dt><dd>{num(ativos.reduce((s, p) => s + p.stock, 0))}</dd><small>{num(ativos.length)} produtos</small></div>
        {dona && <div><dt>Valor do estoque</dt><dd>{reais(valor)}</dd><small>pelo preço de venda</small></div>}
      </dl>
      <section>
        <div className="titulo"><h2>Precisa repor{baixos.length ? ` (${num(baixos.length)})` : ''}</h2>
          {baixos.length > 8 && <a href="#produtos?filtro=repor">Ver todos</a>}</div>
        {!ativos.length ? (
          <Vazio titulo="Nenhum produto cadastrado">{dona && <a className="botao primario" href="#produtos">Cadastrar ou importar produtos</a>}</Vazio>
        ) : !baixos.length ? <Vazio titulo="Tudo acima do estoque mínimo" /> : (
          <ul className="lista">
            {baixos.slice(0, 8).map((p) => (
              <li key={p.id}><div><strong>{p.name}</strong><small>{p.brand}</small></div>
                <div className="fim"><span className={p.stock ? 'selo atencao' : 'selo ruim'}>{p.stock ? `${num(p.stock)} un.` : 'Zerado'}</span><small>mínimo {num(p.min_stock)}</small></div></li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
