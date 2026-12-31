import { Check, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { mensagem, rpc, sb, useDados } from '../dados'
import { useAviso, Vazio } from '../ui'
import { dataHora, dia, num, reais, simplificar } from '../util'

type Pedido = {
  id: string; note: string | null; created_at: string; paid: boolean; checked_at: string | null
  user: { name: string } | null
  movements: { id: number; delta: number; unit_price: number | null; product: { name: string } }[]
}
const LIMITE = 500
const valor = (p: Pedido) => p.movements.reduce((s, m) => s - m.delta * (m.unit_price ?? 0), 0)
const soma = (ps: Pedido[]) => ps.reduce((s, p) => s + valor(p), 0)
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export default function Conferir({ inicial }: { inicial: string | null }) {
  const { produtos } = useDados()
  const avisar = useAviso()
  const [aba, setAba] = useState(inicial === 'receber' ? 'receber' : 'dia')
  const [data, setData] = useState(dia())
  const [texto, setTexto] = useState('')
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState<Set<string>>(new Set())
  const vez = useRef(0)
  const termos = simplificar(texto).replace(/[%_*\\]/g, ' ').split(/\s+/).filter(Boolean).join(' ')

  const carregar = useCallback(async () => {
    const n = ++vez.current
    setErro('')
    let q = sb.from('operations')
      .select('id,note,created_at,paid,checked_at,user:profiles(name),movements(id,delta,unit_price,product:products(name))')
      .eq('type', 'venda').is('cancelled_at', null).order('created_at', { ascending: !termos }).limit(LIMITE)
    if (termos) for (const t of termos.split(' ')) q = q.ilike('note_search', `%${t}%`)
    else if (aba === 'receber') q = q.eq('paid', false)
    else {
      const inicio = new Date(`${data}T00:00:00`), fim = new Date(inicio)
      fim.setDate(fim.getDate() + 1)
      q = q.gte('created_at', inicio.toISOString()).lt('created_at', fim.toISOString())
    }
    const { data: linhas, error } = await q
    if (n !== vez.current) return
    if (error) setErro(mensagem(error))
    else setPedidos(linhas as unknown as Pedido[])
  }, [aba, data, termos])
  useEffect(() => { ++vez.current; setPedidos(null) }, [aba, data, termos])
  // Toda venda mexe no estoque: quando os produtos mudam, a lista se atualiza sem piscar.
  useEffect(() => { const t = setTimeout(carregar, termos ? 300 : 0); return () => clearTimeout(t) }, [carregar, termos, produtos])

  async function marcar(p: Pedido, m: { p_checked?: boolean; p_paid?: boolean }) {
    ++vez.current // uma leitura em andamento traria o estado antigo
    setSalvando((s) => new Set(s).add(p.id))
    try {
      await rpc('mark_sale', { p_id: p.id, ...m })
      setPedidos((ps) => ps && ps.map((x) => x.id !== p.id ? x : { ...x,
        ...(m.p_checked !== undefined && { checked_at: m.p_checked ? new Date().toISOString() : null }),
        ...(m.p_paid !== undefined && { paid: m.p_paid }) }))
      if (m.p_paid !== undefined) avisar(m.p_paid ? 'Marcado como pago.' : 'Marcado como falta pagar.')
    } catch (e) { avisar(mensagem(e), true); carregar() }
    setSalvando((s) => { const n = new Set(s); n.delete(p.id); return n })
  }
  const andar = (d: number) => {
    const x = new Date(`${data}T12:00:00`); x.setDate(x.getDate() + d)
    setData([x.getFullYear(), String(x.getMonth() + 1).padStart(2, '0'), String(x.getDate()).padStart(2, '0')].join('-'))
  }

  const lista = pedidos ?? [], aberto = lista.filter((p) => !p.paid), conferidos = lista.filter((p) => p.checked_at).length
  const doDia = !termos && aba === 'dia'
  return (
    <>
      <h1>Conferir vendas</h1>
      <div className="busca grande"><Search />
        <input type="search" aria-label="Procurar cliente ou nota" placeholder="Procurar cliente ou nota" value={texto} onChange={(e) => setTexto(e.target.value)} /></div>
      {!termos && <div className="abas pagamento" role="group" aria-label="Quais vendas mostrar">
        <button aria-pressed={aba === 'dia'} onClick={() => setAba('dia')}>Vendas do dia</button>
        <button aria-pressed={aba === 'receber'} onClick={() => setAba('receber')}>A receber</button>
      </div>}
      {doDia && <div className="escolher-dia">
        <button aria-label="Dia anterior" onClick={() => andar(-1)}><ChevronLeft /></button>
        <input type="date" aria-label="Dia" value={data} max={dia()} onChange={(e) => e.target.value && setData(e.target.value)} />
        <button aria-label="Próximo dia" disabled={data >= dia()} onClick={() => andar(1)}><ChevronRight /></button>
      </div>}
      {erro ? <p className="erro" role="alert">{erro} <button onClick={carregar}>Tentar de novo</button></p>
        : !pedidos ? <p className="carregando">Carregando…</p>
        : !lista.length ? <Vazio titulo={termos ? 'Nenhuma venda com esse cliente ou nota' : aba === 'receber' ? 'Ninguém está devendo' : data === dia() ? 'Nenhuma venda hoje' : 'Nenhuma venda neste dia'} /> : <>
          <div className="cartao soma-vendas">
            <div className="total"><span>{num(lista.length)} {lista.length === 1 ? 'pedido' : 'pedidos'}</span><strong>{reais(aba === 'receber' && !termos ? soma(aberto) : soma(lista))}</strong></div>
            {(doDia || termos) && aberto.length > 0 && <div className="total receber"><span>Falta receber ({num(aberto.length)})</span><b>{reais(soma(aberto))}</b></div>}
            {doDia && <p>{conferidos === lista.length ? 'Tudo conferido.' : `Conferidos: ${num(conferidos)} de ${num(lista.length)}. Toque no quadrado do pedido que bateu com a nota.`}</p>}
            {lista.length === LIMITE && <p>Mostrando só {num(LIMITE)} pedidos.</p>}
          </div>
          <ul className="lista pedidos">{lista.map((p) => (
            <li key={p.id} className={p.checked_at ? 'conferido' : ''}>
              <button className="marcar" role="checkbox" aria-checked={!!p.checked_at} aria-label={`Conferido: ${p.note ?? 'sem nome'}, ${reais(valor(p))}`}
                disabled={salvando.has(p.id)} onClick={() => marcar(p, { p_checked: !p.checked_at })}><span>{p.checked_at && <Check />}</span></button>
              <details>
                <summary><div><strong>{p.note ?? 'Sem nome'}</strong>
                  <small>{doDia ? hora(p.created_at) : dataHora(p.created_at)} · {p.movements.length === 1 ? p.movements[0].product.name : `${num(p.movements.length)} produtos`}</small>
                  {!p.paid && <span className="selo atencao">Falta pagar</span>}</div>
                  <b className="fim">{reais(valor(p))}</b></summary>
                <ul>{p.movements.map((m) => <li key={m.id}><span>{num(-m.delta)} × {m.product.name}</span><span>{reais(-m.delta * (m.unit_price ?? 0))}</span></li>)}</ul>
                <p className="nota">Vendido por {p.user?.name}</p>
                <button className={p.paid ? '' : 'primario'} disabled={salvando.has(p.id)} onClick={() => marcar(p, { p_paid: !p.paid })}>{p.paid ? 'Mudar para falta pagar' : 'Já pagou'}</button>
              </details>
            </li>))}</ul></>}
    </>
  )
}
