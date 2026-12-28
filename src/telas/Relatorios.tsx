import { useEffect, useState } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import { Vazio } from '../ui'
import { dia, num, reais } from '../util'

type R = {
  revenue: number; units: number; sales: number; profit: number; revenue_without_cost: number; losses: number; loss_units: number
  days: { day: string; revenue: number }[]
  top: { id: string; name: string; units: number; revenue: number; profit: number | null }[]
}
const curta = (d: string) => d.slice(8) + '/' + d.slice(5, 7)

export default function Relatorios() {
  const { produtos } = useDados()
  const atalhos: [string, string, string][] = [['Hoje', dia(), dia()], ['7 dias', dia(-6), dia()], ['30 dias', dia(-29), dia()], ['Este mês', dia().slice(0, 8) + '01', dia()]]
  const [de, setDe] = useState(dia(-29))
  const [ate, setAte] = useState(dia())
  const [r, setR] = useState<R | null>(null)
  const [erro, setErro] = useState('')
  useEffect(() => {
    if (!de || !ate || de > ate) return
    let vale = true
    setErro('')
    rpc<R>('report', { p_from: de, p_to: ate }).then((x) => vale && setR(x), (e) => vale && setErro(mensagem(e)))
    return () => { vale = false }
  }, [de, ate, produtos])

  return (
    <>
      <h1>Relatórios</h1>
      <div className="filtros">
        <div className="abas">{atalhos.map(([n, a, b]) => <button key={n} aria-pressed={de === a && ate === b} onClick={() => { setDe(a); setAte(b) }}>{n}</button>)}</div>
        <div className="periodo"><input type="date" aria-label="De" value={de} max={ate} onChange={(e) => setDe(e.target.value)} /> até <input type="date" aria-label="Até" value={ate} min={de} onChange={(e) => setAte(e.target.value)} /></div>
      </div>
      {de > ate && <p className="erro">A data inicial precisa vir antes da final.</p>}
      {erro ? <p className="erro" role="alert">{erro}</p> : !r ? <p className="carregando">Carregando…</p> : <>
        <dl className="numeros">
          <div><dt>Vendas</dt><dd>{reais(r.revenue)}</dd><small>{num(r.sales)} {r.sales === 1 ? 'venda' : 'vendas'}, {num(r.units)} un.</small></div>
          <div><dt>Lucro bruto</dt><dd>{reais(r.profit)}</dd><small>venda menos custo do produto</small></div>
          <div><dt>Perdas e uso</dt><dd>{reais(r.losses)}</dd><small>{num(r.loss_units)} un. pelo custo</small></div>
        </dl>
        {r.revenue_without_cost > 0 && <p className="faixa neutra">{reais(r.revenue_without_cost)} em vendas ficaram fora do lucro porque os produtos não tinham custo informado.</p>}
        {!r.sales ? <Vazio titulo="Nenhuma venda no período" /> : <>
          <Barras dados={r.days} de={de} ate={ate} />
          <section><h2>Mais vendidos</h2>
            <div className="rolar"><table><thead><tr><th>Produto</th><th>Unidades</th><th>Vendas</th><th>Lucro</th></tr></thead>
              <tbody>{r.top.map((t) => <tr key={t.id}><td>{t.name}</td><td>{num(t.units)}</td><td>{reais(t.revenue)}</td><td>{t.profit === null ? '–' : reais(t.profit)}</td></tr>)}</tbody></table></div>
          </section></>}
      </>}
    </>
  )
}

function Barras({ dados, de, ate }: { dados: R['days']; de: string; ate: string }) {
  const [foco, setFoco] = useState<number | null>(null)
  const porDia = new Map(dados.map((d) => [d.day, d.revenue]))
  const dias: { chave: string; rotulo: string; valor: number }[] = []
  for (const d = new Date(`${de}T12:00:00Z`); d.toISOString().slice(0, 10) <= ate && dias.length < 3700; d.setUTCDate(d.getUTCDate() + 1)) {
    const k = d.toISOString().slice(0, 10)
    dias.push({ chave: k, rotulo: curta(k), valor: porDia.get(k) ?? 0 })
  }
  // Períodos longos são somados por mês para as barras continuarem legíveis.
  const mensal = dias.length > 62
  const barras = !mensal ? dias : [...dias.reduce((m, d) => m.set(d.chave.slice(0, 7), (m.get(d.chave.slice(0, 7)) ?? 0) + d.valor), new Map<string, number>())]
    .map(([k, valor]) => ({ chave: k, rotulo: `${k.slice(5)}/${k.slice(2, 4)}`, valor }))
  if (barras.length < 2) return null
  const max = Math.max(...barras.map((b) => b.valor)) || 1
  const passo = Math.ceil(barras.length / 6)
  const f = foco === null ? null : barras[foco]
  return (
    <section><div className="titulo"><h2>Vendas por {mensal ? 'mês' : 'dia'}</h2><span className="nota" aria-live="polite">{f ? `${f.rotulo}: ${reais(f.valor)}` : `Maior: ${reais(max)}`}</span></div>
      <div className="barras" onPointerLeave={() => setFoco(null)}>
        {barras.map((b, i) => <button key={b.chave} aria-label={`${b.rotulo}: ${reais(b.valor)}`} onPointerEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onBlur={() => setFoco(null)}>
          <i style={{ height: `${(b.valor / max) * 100}%` }} /><span>{i % passo === 0 ? b.rotulo : ''}</span></button>)}
      </div>
      <details className="ver-tabela"><summary>Ver em tabela</summary><table><tbody>{barras.filter((b) => b.valor).map((b) => <tr key={b.chave}><td>{b.rotulo}</td><td>{reais(b.valor)}</td></tr>)}</tbody></table></details>
    </section>
  )
}
