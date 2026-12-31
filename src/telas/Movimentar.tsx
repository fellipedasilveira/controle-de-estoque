import { Minus, Pencil, Plus, ScanBarcode, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import Leitor, { type Leitura } from '../Leitor'
import { DadosVenda, FALTA_NOME, useAviso, Vazio } from '../ui'
import { buscar, lerValor, acharCodigo, mostrarValor, NOMES, num, reais, type Produto, type Tipo } from '../util'
import { Ficha } from './Produtos'

type Item = { id: string; qtd: number | null; valor: string }
type Rascunho = { op: string; tipo: Tipo; itens: Item[]; nota: string; pago?: boolean }
const TIPOS: Tipo[] = ['venda', 'entrada', 'perda', 'contagem']
const CONFIRMAR: Record<Tipo, string> = {
  venda: 'Confirmar venda', entrada: 'Confirmar entrada', perda: 'Confirmar saída', contagem: 'Confirmar contagem',
}
const novoId = () => crypto.randomUUID()

export default function Movimentar({ tipoInicial }: { tipoInicial: string | null }) {
  const { produtos, dona, perfil, recarregar } = useDados()
  const avisar = useAviso()
  const [erro, setErro] = useState('')
  const chave = `rascunho:${perfil.id}`
  const [r, setR] = useState<Rascunho>(() => {
    let salvo: Rascunho | null = null
    try { salvo = JSON.parse(localStorage.getItem(chave)!) } catch { /* rascunho ilegível: começa vazio */ }
    if (salvo?.tipo === 'contagem') salvo.itens = salvo.itens.map((i) => ({ ...i, qtd: i.qtd ?? 0 }))
    return salvo ?? { op: novoId(), tipo: 'venda', itens: [], nota: '' }
  })
  useEffect(() => localStorage.setItem(chave, JSON.stringify(r)), [r, chave])
  // Mudou o conteúdo, muda o id: só o reenvio idêntico é tratado como repetição.
  const mudar = (f: (r: Rascunho) => Partial<Rascunho>) => { setErro(''); setR((a) => ({ ...a, ...f(a), op: novoId() })) }
  const trocarTipo = (tipo: Tipo) => setR((a) => a.tipo === tipo ? a
    : { ...a, op: novoId(), tipo, itens: a.itens.map((i) => ({ ...i, valor: '', qtd: tipo === 'contagem' ? 0 : i.qtd || 1 })) })
  useEffect(() => { if (TIPOS.includes(tipoInicial as Tipo)) trocarTipo(tipoInicial as Tipo) }, [tipoInicial])

  const [texto, setTexto] = useState('')
  const [camera, setCamera] = useState(false)
  const [editar, setEditar] = useState<Produto | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const busca = useRef<HTMLInputElement>(null)
  const ativos = useMemo(() => produtos.filter((p) => p.active), [produtos])
  const porId = useMemo(() => new Map(ativos.map((p) => [p.id, p])), [ativos])
  const achados = useMemo(() => (texto.trim() ? buscar(ativos, texto).slice(0, 8) : []), [ativos, texto])
  const categorias = useMemo(() => [...new Set(produtos.flatMap((p) => p.category ?? []))].sort((a, b) => a.localeCompare(b)), [produtos])
  const itens = r.itens.flatMap((i) => { const p = porId.get(i.id); return p ? [{ ...i, p }] : [] })

  function adicionar(p: Produto, lido = false) {
    mudar((a) => {
      const ja = a.itens.find((i) => i.id === p.id)
      if (ja) return { itens: a.itens.map((i) => (i === ja && (lido || a.tipo !== 'contagem') ? { ...i, qtd: (i.qtd ?? 0) + 1 } : i)) }
      return { itens: [{ id: p.id, qtd: a.tipo === 'contagem' && !lido ? 0 : 1, valor: '' }, ...a.itens] }
    })
    setTexto('')
  }
  function ler(codigo: string): Leitura {
    const p = acharCodigo(ativos, codigo)
    if (!p) return { ok: false, titulo: 'Código não cadastrado', detalhe: `${codigo}. Nada foi adicionado.` }
    adicionar(p, true)
    const qtd = (r.itens.find((i) => i.id === p.id)?.qtd ?? 0) + 1
    const passou = (r.tipo === 'venda' || r.tipo === 'perda') && qtd > p.stock
    return { ok: true, titulo: p.name, detalhe: `Adicionado. Quantidade: ${num(qtd)}${passou ? ` (só há ${num(p.stock)} em estoque)` : ''}` }
  }
  function enter() {
    const t = texto.trim()
    if (!t) return
    const exato = acharCodigo(ativos, t)
    if (exato) adicionar(exato, true)
    else if (achados.length === 1) adicionar(achados[0])
    else if (/^\d{8,14}$/.test(t)) { avisar(`Código ${t} não está cadastrado.`, true); setTexto('') }
  }
  const alterar = (id: string, m: Partial<Item>) => mudar((a) => ({ itens: a.itens.map((i) => (i.id === id ? { ...i, ...m } : i)) }))

  const usaValor = r.tipo === 'venda'
  const valorDe = (i: { valor: string; p: Produto }) => lerValor(i.valor) ?? i.p.sale_price
  const falta = (i: { qtd: number | null; p: Produto }) => (r.tipo === 'venda' || r.tipo === 'perda') && (i.qtd ?? 0) > i.p.stock
  const unidades = itens.reduce((s, i) => s + (i.qtd ?? 0), 0)
  const total = itens.reduce((s, i) => s + (i.qtd ?? 0) * (valorDe(i) || 0), 0)

  // Se a resposta se perdeu, a saída pode já ter entrado: o reenvio idêntico não checa o saldo de novo.
  const tentado = useRef('')
  async function confirmar() {
    for (const i of itens) {
      if (i.qtd === null || (i.qtd === 0 && r.tipo !== 'contagem')) return setErro(`Informe a quantidade de "${i.p.name}".`)
      if (falta(i) && tentado.current !== r.op) return setErro(`Só há ${num(i.p.stock)} de "${i.p.name}" em estoque.`)
      const v = valorDe(i)
      if (usaValor && (Number.isNaN(v) || v < 0)) return setErro(`Confira o valor de "${i.p.name}". Exemplo: 129,90`)
    }
    const pago = r.pago !== false
    if (r.tipo === 'venda' && !pago && !r.nota.trim()) return setErro(FALTA_NOME)
    setErro(''); setOcupado(true); tentado.current = r.op
    try {
      const p_items = itens.map((i) => ({ product_id: i.id, qty: i.qtd, ...(r.tipo === 'venda' && { unit_price: valorDe(i) }) }))
      if (r.tipo === 'venda') await rpc('register_sale', { p_id: r.op, p_items, p_note: r.nota, p_paid: pago })
      else await rpc('register_operation', { p_id: r.op, p_type: r.tipo, p_note: r.nota, p_items })
      avisar(`${NOMES[r.tipo]} registrada.`)
      setR({ op: novoId(), tipo: r.tipo, itens: [], nota: '' })
      busca.current?.focus({ preventScroll: true })
    } catch (e) { setErro(mensagem(e)) }
    await recarregar()
    setOcupado(false)
  }

  return (
    <>
      <h1>Movimentar</h1>
      <div className="abas" role="group" aria-label="Tipo de movimentação">
        {TIPOS.map((t) => <button key={t} aria-pressed={r.tipo === t} disabled={ocupado} onClick={() => { trocarTipo(t); setErro('') }}>{NOMES[t]}</button>)}
      </div>
      <div className="mover">
        <div>
          <div className="busca grande"><Search />
            <input ref={busca} type="search" aria-label="Adicionar produto" placeholder="Bipe o código ou digite o nome" value={texto} disabled={ocupado}
              autoFocus={matchMedia('(pointer: fine)').matches} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enter() } }} />
            <button className="icone" aria-label="Ler código com a câmera" disabled={ocupado} onClick={() => setCamera(true)}><ScanBarcode /></button></div>
          {texto.trim() && <ul className="lista achados">
            {achados.map((p) => <li key={p.id}><button onClick={() => { adicionar(p); busca.current?.focus() }}><div><strong>{p.name}</strong><small>{p.brand}</small></div><span className="fim">{num(p.stock)} un.</span></button></li>)}
            {!achados.length && <li><span>Nenhum produto encontrado.{!dona && ' Peça para a dona cadastrar.'}</span>{dona && <a href="#produtos">Cadastrar</a>}</li>}
          </ul>}
          {!itens.length ? <Vazio titulo="Nenhum produto adicionado"><p>{r.tipo === 'contagem' ? 'Adicione os produtos que você vai contar na prateleira.' : 'Use a câmera, um leitor de código ou a busca.'}</p></Vazio> : (
            <ul className="lista itens">
              {itens.map((i) => (
                <li key={i.id} className={falta(i) ? 'falta' : ''}>
                  <div className="cima"><div><strong>{i.p.name}</strong><small>{falta(i) ? `Só há ${num(i.p.stock)} em estoque` : r.tipo === 'contagem' && i.qtd === 0 && i.p.stock > 0 ? `No sistema: ${num(i.p.stock)} · confirmar assim zera o estoque`
                    : r.tipo === 'contagem' && i.qtd !== null
                    ? `No sistema: ${num(i.p.stock)} · diferença ${i.qtd - i.p.stock > 0 ? '+' : ''}${num(i.qtd - i.p.stock)}` : `Em estoque: ${num(i.p.stock)}`}</small></div>
                    <div className="icones">
                    {dona && <button className="icone" disabled={ocupado} aria-label={`Editar ${i.p.name}`} onClick={() => setEditar(i.p)}><Pencil /></button>}
                    <button className="icone" disabled={ocupado} aria-label={`Remover ${i.p.name}`} onClick={() => mudar((a) => ({ itens: a.itens.filter((x) => x.id !== i.id) }))}><Trash2 /></button></div></div>
                  <div className="baixo">
                    <div className="passos">
                      <button aria-label="Diminuir" disabled={ocupado || !i.qtd || (i.qtd === 1 && r.tipo !== 'contagem')} onClick={() => alterar(i.id, { qtd: (i.qtd ?? 0) - 1 })}><Minus /></button>
                      <input aria-label={`Quantidade de ${i.p.name}`} inputMode="numeric" disabled={ocupado} placeholder="0" value={i.qtd ?? ''} onFocus={(e) => e.target.select()}
                        onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 7); alterar(i.id, { qtd: d ? Number(d) : null }) }} />
                      <button aria-label="Aumentar" disabled={ocupado} onClick={() => alterar(i.id, { qtd: (i.qtd ?? 0) + 1 })}><Plus /></button>
                    </div>
                    {usaValor && <label className="unitario">Preço un.
                      <input inputMode="decimal" disabled={ocupado} value={i.valor} placeholder={mostrarValor(i.p.sale_price)} onChange={(e) => alterar(i.id, { valor: e.target.value })} /></label>}
                  </div>
                </li>))}
            </ul>)}
        </div>
        {itens.length > 0 && <aside className="cartao resumo">
          {r.tipo === 'venda' ? <DadosVenda nota={r.nota} pago={r.pago !== false} ocupado={ocupado} mudar={(m) => mudar(() => m)} />
            : <label className="campo">Observação<input value={r.nota} disabled={ocupado} placeholder={r.tipo === 'entrada' ? 'Fornecedor, nota fiscal…' : r.tipo === 'perda' ? 'Quebrou, venceu, mostruário…' : 'Opcional'} onChange={(e) => mudar(() => ({ nota: e.target.value }))} /></label>}
          <div className="total"><span>{num(itens.length)} {itens.length === 1 ? 'produto' : 'produtos'}, {num(unidades)} un.</span>{usaValor && <strong>{reais(total)}</strong>}</div>
          {erro && <p className="erro" role="alert">{erro}</p>}
          <button className="primario largo" disabled={ocupado} onClick={confirmar}>{ocupado ? 'Registrando…' : CONFIRMAR[r.tipo]}</button>
        </aside>}
      </div>
      {camera && <Leitor continuo aoLer={ler} fechar={() => setCamera(false)} />}
      {editar && <Ficha produto={editar} categorias={categorias} fechar={() => setEditar(null)} />}
    </>
  )
}
