import { useCallback, useEffect, useRef, useState } from 'react'
import { mensagem, rpc, sb, useDados } from '../dados'
import { Janela, useAviso, Vazio } from '../ui'
import { dataHora, NOMES, num, reais, type TipoOp } from '../util'

type Op = {
  id: string; type: TipoOp; note: string | null; created_at: string; cancelled_at: string | null; paid: boolean
  user: { name: string } | null
  movements: { id: number; delta: number; balance: number; unit_price: number | null; product: { name: string } }[]
}
const PAGINA = 30

export default function Historico({ produto }: { produto: string | null }) {
  const { dona, produtos, recarregar } = useDados()
  const avisar = useAviso()
  const [ops, setOps] = useState<Op[] | null>(null)
  const [mais, setMais] = useState(false)
  const [erro, setErro] = useState('')
  const [tipo, setTipo] = useState('')
  const [data, setData] = useState('')
  const [cancelar, setCancelar] = useState<Op | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const pedido = useRef(0)

  const carregar = useCallback(async (antes?: string) => {
    const n = ++pedido.current
    setErro('')
    let q = sb.from('operations')
      .select(`id,type,note,created_at,cancelled_at,paid,user:profiles(name),movements${produto ? '!inner' : ''}(id,delta,balance,unit_price,product:products(name))`)
      .order('created_at', { ascending: false }).limit(PAGINA)
    if (produto) q = q.eq('movements.product_id', produto)
    if (tipo) q = q.eq('type', tipo)
    if (data) {
      const inicio = new Date(`${data}T00:00:00`), fim = new Date(inicio)
      fim.setDate(fim.getDate() + 1)
      q = q.gte('created_at', inicio.toISOString()).lt('created_at', fim.toISOString())
    }
    if (antes) q = q.lt('created_at', antes)
    const { data: linhas, error } = await q
    if (n !== pedido.current) return
    if (error) return setErro(mensagem(error))
    const novas = linhas as unknown as Op[]
    setOps((a) => (antes ? [...(a ?? []), ...novas] : novas))
    setMais(novas.length === PAGINA)
  }, [produto, tipo, data])
  useEffect(() => { setOps(null); carregar() }, [carregar])

  async function confirmar() {
    if (!cancelar) return
    setOcupado(true)
    try {
      await rpc('cancel_operation', { p_id: cancelar.id })
      avisar('Movimentação cancelada e estoque corrigido.')
      await Promise.all([carregar(), recarregar()])
    } catch (e) { avisar(mensagem(e), true) }
    setOcupado(false); setCancelar(null)
  }
  const nome = produto && produtos.find((p) => p.id === produto)?.name
  return (
    <>
      <h1>Histórico</h1>
      {nome && <p className="faixa neutra">Só <strong>{nome}</strong> <a href="#historico">Ver tudo</a></p>}
      <div className="filtros">
        <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="">Todos os tipos</option>
          {Object.entries(NOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input type="date" aria-label="Dia" value={data} onChange={(e) => setData(e.target.value)} />
        {data && <button onClick={() => setData('')}>Todos os dias</button>}
      </div>
      {erro ? <p className="erro" role="alert">{erro} <button onClick={() => carregar()}>Tentar de novo</button></p>
        : !ops ? <p className="carregando">Carregando…</p>
        : !ops.length ? <Vazio titulo="Nenhuma movimentação encontrada" /> : (
          <div className="lista operacoes">{ops.map((o) => {
            const un = o.movements.reduce((s, m) => s + m.delta, 0)
            const total = o.type === 'venda' ? o.movements.reduce((s, m) => s - m.delta * (m.unit_price ?? 0), 0) : null
            return (
              <details key={o.id} className={o.cancelled_at ? 'cancelada' : ''}>
                <summary>
                  <div><strong>{NOMES[o.type]}{o.cancelled_at && <span className="selo ruim">Cancelada</span>}{!o.paid && !o.cancelled_at && <span className="selo atencao">Falta pagar</span>}</strong>
                    <span className="oque">{o.movements.length === 1 ? o.movements[0].product.name : `${num(o.movements.length)} produtos`}</span>
                    <small>{dataHora(o.created_at)} · {o.user?.name}{o.note && ` · ${o.note}`}</small></div>
                  <div className="fim"><span className={`delta ${un > 0 ? 'mais' : ''}`}>{un > 0 ? '+' : ''}{num(un)} un.</span>{total !== null && <small>{reais(total)}</small>}</div>
                </summary>
                <ul>{o.movements.map((m) => <li key={m.id}><span>{m.product.name}</span><span>{m.delta > 0 ? '+' : ''}{num(m.delta)}{m.unit_price !== null && ` × ${reais(m.unit_price)}`}</span><small>saldo {num(m.balance)}</small></li>)}</ul>
                {dona && o.type !== 'estorno' && !o.cancelled_at && <button onClick={() => setCancelar(o)}>Cancelar movimentação</button>}
              </details>)
          })}</div>)}
      {mais && ops && !erro && <button className="largo" onClick={() => carregar(ops.at(-1)!.created_at)}>Mostrar mais</button>}
      {cancelar && <Janela titulo="Cancelar movimentação?" fechar={() => { if (!ocupado) setCancelar(null) }}>
        <p>O estoque de todos os produtos desta {NOMES[cancelar.type].toLowerCase()} volta ao que era. O registro continua no histórico, marcado como cancelado.</p>
        <div className="rodape"><button disabled={ocupado} onClick={() => setCancelar(null)}>Voltar</button><button className="perigo" disabled={ocupado} onClick={confirmar}>Cancelar movimentação</button></div>
      </Janela>}
    </>
  )
}
