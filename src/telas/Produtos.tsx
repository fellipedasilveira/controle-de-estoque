import { Archive, ArrowLeft, ClipboardCheck, Download, FileUp, History, ListChecks, Menu, Minus, PackagePlus, Pencil, Plus, ScanBarcode, Search, ShoppingBag } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import Leitor from '../Leitor'
import { DadosVenda, FALTA_NOME, Campo, Janela, useAviso, Vazio } from '../ui'
import { acabando, acharCodigo, baixar, buscar, CABECALHO, dia, gerarCsv, lerValor, mostrarValor, num, reais, type Produto } from '../util'
import Importar from './Importar'

export default function Produtos({ filtro }: { filtro: string | null }) {
  const { produtos, dona } = useDados()
  const [texto, setTexto] = useState('')
  const [categoria, setCategoria] = useState('')
  const [situacao, setSituacao] = useState(filtro === 'repor' ? 'repor' : 'estoque')
  const [limite, setLimite] = useState(60)
  const [editar, setEditar] = useState<Produto | 'novo' | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [janela, setJanela] = useState<'importar' | 'leitor' | 'arquivar' | 'opcoes' | null>(null)
  // null = fora do modo de seleção. A seleção sobrevive à busca, para juntar produtos de várias buscas.
  const [marcados, setMarcados] = useState<Set<string> | null>(null)

  const categorias = useMemo(() => [...new Set(produtos.flatMap((p) => p.category ?? []))].sort((a, b) => a.localeCompare(b)), [produtos])
  const achados = useMemo(() => buscar(produtos, texto).filter((p) => !categoria || p.category === categoria), [produtos, texto, categoria])
  const lista = useMemo(() => achados.filter((p) => situacao === 'arquivados' ? !p.active
    : p.active && (situacao === 'todos' || (situacao === 'repor' ? acabando(p) : p.stock > 0))), [achados, situacao])
  const unidades = lista.reduce((s, p) => s + p.stock, 0)
  const emOutraAba = situacao === 'arquivados' || situacao === 'todos' ? 0 : achados.filter((p) => p.active).length
  const total = useMemo(() => {
    const a = produtos.filter((p) => p.active)
    return { estoque: a.filter((p) => p.stock > 0).length, todos: a.length, repor: a.filter(acabando).length, arquivados: produtos.length - a.length }
  }, [produtos])
  const trocarSituacao = (s: string) => { setSituacao(s); setLimite(60); setMarcados(null) }
  const marcar = (id: string) => setMarcados((m) => { const n = new Set(m); if (!n.delete(id)) n.add(id); return n })
  const todosMarcados = !!marcados && lista.length > 0 && lista.every((p) => marcados.has(p.id))
  const marcarTodos = () => setMarcados((m) => {
    const n = new Set(m)
    for (const p of lista) if (todosMarcados) n.delete(p.id); else n.add(p.id)
    return n
  })

  const exportar = () => baixar(`estoque-${dia()}.csv`, gerarCsv([
    CABECALHO,
    ...produtos.filter((p) => p.active).map((p) => [p.name, p.brand, p.category, p.code, p.barcode, p.sale_price, p.min_stock, p.stock]),
  ]))

  return (
    <>
      <div className="titulo"><h1>{situacao === 'arquivados' ? 'Arquivados' : 'Produtos'}</h1>
        {situacao === 'arquivados' ? <button onClick={() => trocarSituacao('estoque')}><ArrowLeft />Voltar</button>
          : dona && <button className="primario" onClick={() => setEditar('novo')}><Plus />Novo produto</button>}
      </div>
      <div className="filtros">
        <div className="busca grande"><Search />
          <input type="search" aria-label="Buscar produto" placeholder="Procurar produto" value={texto} onChange={(e) => { setTexto(e.target.value); setLimite(60) }} />
          <button className="icone" aria-label="Ler código com a câmera" onClick={() => setJanela('leitor')}><ScanBarcode /></button></div>
        <select aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas as categorias</option>{categorias.map((c) => <option key={c}>{c}</option>)}</select>
        {marcados ? <button onClick={() => setMarcados(null)}>Cancelar seleção</button>
          : <button onClick={() => setJanela('opcoes')}><Menu />Mais opções</button>}
      </div>
      {situacao !== 'arquivados' && <div className="abas situacao" role="group" aria-label="Quais produtos mostrar">
        {([['estoque', 'Em estoque'], ['repor', 'Precisa repor'], ['todos', 'Todos']] as const).map(([k, t]) =>
          <button key={k} aria-pressed={situacao === k} onClick={() => trocarSituacao(k)}><span>{t}</span><small>{num(total[k])}</small></button>)}
      </div>}
      <div className="com-barra">
      {lista.length > 0 && <p className="nota">{num(lista.length)} {lista.length === 1 ? 'produto' : 'produtos'}, {num(unidades)} {unidades === 1 ? 'unidade' : 'unidades'}{marcados ? '. Toque nos que quer marcar.' : '. Toque em um para vender, dar entrada ou corrigir.'}</p>}
      {!lista.length ? <Vazio titulo={!produtos.length ? 'Nenhum produto cadastrado' : texto || categoria ? 'Nenhum produto encontrado aqui'
        : situacao === 'arquivados' ? 'Nenhum produto arquivado' : situacao === 'repor' ? 'Nada para repor' : 'Nenhum produto em estoque'}>
        {!produtos.length && dona && <p>Toque em Novo produto, ou importe uma planilha em Mais opções.</p>}
        {emOutraAba > 0 && <button onClick={() => trocarSituacao('todos')}>Ver em Todos ({num(emOutraAba)})</button>}</Vazio> : (
        <div className="tabela" role="table" aria-label="Produtos">
          <div role="row" className="cabeca"><span role="columnheader">Produto</span><span role="columnheader">Categoria</span><span role="columnheader">Preço</span><span role="columnheader">Estoque</span></div>
          {lista.slice(0, limite).map((p) => (
            <div role="row" key={p.id} className={marcados?.has(p.id) ? 'marcada' : ''}>
              <div role="cell">{marcados ? <label className="nome"><input type="checkbox" checked={marcados.has(p.id)} onChange={() => marcar(p.id)} />{p.name}</label>
                : <button className="nome" onClick={() => (p.active ? setAberto(p.id) : setEditar(p))}>{p.name}</button>}
                <small className="so-celular">{reais(p.sale_price)}</small><small className="so-pc">{[p.brand, p.barcode ?? p.code].filter(Boolean).join(' · ')}</small></div>
              <span role="cell" className="so-pc">{p.category}</span>
              <span role="cell" className="so-pc valor">{reais(p.sale_price)}</span>
              <span role="cell" className="valor"><span className={`selo grande ${acabando(p) ? (p.stock ? 'atencao' : 'ruim') : ''}`}>{p.stock ? `${num(p.stock)} un.` : 'Acabou'}</span></span>
            </div>
          ))}
        </div>)}
      {lista.length > limite && <button className="largo" onClick={() => setLimite(limite + 100)}>Mostrar mais ({num(lista.length - limite)})</button>}
      {marcados && <div className="barra-selecao">
        <strong aria-live="polite">{num(marcados.size)} {marcados.size === 1 ? 'selecionado' : 'selecionados'}</strong>
        <button disabled={!lista.length} onClick={marcarTodos}>{todosMarcados ? 'Desmarcar todos' : `Marcar todos (${num(lista.length)})`}</button>
        <button className="primario" disabled={!marcados.size} onClick={() => setJanela('arquivar')}>{situacao === 'arquivados' ? 'Reativar' : 'Arquivar'}</button>
      </div>}
      </div>
      {janela === 'arquivar' && marcados && <Arquivar produtos={produtos.filter((p) => marcados.has(p.id))} reativar={situacao === 'arquivados'}
        fechar={(feito) => { setJanela(null); if (feito) setMarcados(null) }} />}
      {editar && <Ficha produto={editar === 'novo' ? null : editar} categorias={categorias} fechar={() => setEditar(null)} />}
      {aberto && produtos.some((p) => p.id === aberto) && <Detalhe produto={produtos.find((p) => p.id === aberto)!} fechar={() => setAberto(null)}
        editar={(p) => { setAberto(null); setEditar(p) }} />}
      {janela === 'opcoes' && <Janela titulo="Mais opções" fechar={() => setJanela(null)}>
        <div className="lista menu">
          {situacao !== 'arquivados' && <button onClick={() => { trocarSituacao('arquivados'); setJanela(null) }}><Archive />Ver arquivados ({num(total.arquivados)})</button>}
          {dona && <button disabled={!lista.length} onClick={() => { setMarcados(new Set()); setJanela(null) }}><ListChecks />{situacao === 'arquivados' ? 'Reativar vários produtos' : 'Arquivar vários produtos'}</button>}
          {dona && <button onClick={() => setJanela('importar')}><FileUp />Importar planilha</button>}
          <button onClick={() => { exportar(); setJanela(null) }}><Download />Exportar planilha</button>
        </div></Janela>}
      {janela === 'importar' && <Importar fechar={() => setJanela(null)} />}
      {janela === 'leitor' && <Leitor aoLer={(c) => {
        setTexto(c.replace(/^0+/, ''))
        const p = acharCodigo(produtos, c)
        return p ? { ok: true, titulo: p.name, detalhe: c } : { ok: false, titulo: 'Código não cadastrado', detalhe: c }
      }} fechar={() => setJanela(null)} />}
    </>
  )
}

const ACOES = {
  venda: { nome: 'Registrar venda', pergunta: 'Quantos você vendeu?', feito: 'Venda registrada.' },
  entrada: { nome: 'Dar entrada', pergunta: 'Quantos chegaram?', feito: 'Entrada registrada.' },
  contagem: { nome: 'Corrigir quantidade', pergunta: 'Quantos tem na prateleira?', feito: 'Quantidade corrigida.' },
}

/** O dia a dia de um produto só, sem passar pela lista de Movimentar nem mexer no rascunho dela. */
function Detalhe({ produto: p, fechar, editar }: { produto: Produto; fechar: () => void; editar: (p: Produto) => void }) {
  const { dona, recarregar } = useDados()
  const avisar = useAviso()
  const [acao, setAcao] = useState<keyof typeof ACOES | null>(null)
  // Muda a quantidade, muda o id: só o reenvio idêntico é tratado como repetição.
  // Saldo de quando a ação abriu: se a resposta se perder, o saldo novo não pode impedir o reenvio.
  const [tinha, setTinha] = useState(p.stock)
  const [pedido, setPedido] = useState<{ id: string; qtd: number | null }>({ id: '', qtd: null })
  const [venda, setVenda] = useState({ nota: '', pago: true })
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const qtd = pedido.qtd ?? 0
  const mudar = (q: number | null) => { setErro(''); setPedido({ id: crypto.randomUUID(), qtd: q }) }
  const abrir = (a: keyof typeof ACOES | null) => { setAcao(a); setTinha(p.stock); mudar(a === 'contagem' ? 0 : 1) }
  const fica = acao === 'venda' ? tinha - qtd : acao === 'entrada' ? tinha + qtd : qtd
  const pode = pedido.qtd !== null && fica >= 0 && (qtd > 0 || acao === 'contagem')

  async function confirmar() {
    if (!acao || !pode) return
    if (acao === 'venda' && !venda.pago && !venda.nota.trim()) return setErro(FALTA_NOME)
    setOcupado(true); setErro('')
    try {
      const item = { product_id: p.id, qty: qtd }
      if (acao === 'venda') await rpc('register_sale', { p_id: pedido.id, p_items: [{ ...item, unit_price: p.sale_price }], p_note: venda.nota, p_paid: venda.pago })
      else await rpc('register_operation', { p_id: pedido.id, p_type: acao, p_note: '', p_items: [item] })
      avisar(ACOES[acao].feito)
      fechar()
      recarregar()
    } catch (e) { setErro(mensagem(e)); setOcupado(false); recarregar() }
  }

  if (!acao) return (
    <Janela titulo={p.name} fechar={fechar}>
      <div className="situacao-produto"><div><strong className={p.stock ? '' : 'ruim'}>{p.stock ? num(p.stock) : 'Acabou'}</strong><span>{p.stock ? 'em estoque' : 'nenhum em estoque'}</span></div>
        <div><strong>{reais(p.sale_price)}</strong><span>preço</span></div></div>
      <div className="lista menu grandes">
        <button disabled={!p.stock} onClick={() => abrir('venda')}><ShoppingBag /><span>Registrar venda<small>Tira do estoque</small></span></button>
        <button onClick={() => abrir('entrada')}><PackagePlus /><span>Dar entrada<small>Chegaram mais unidades</small></span></button>
        <button onClick={() => abrir('contagem')}><ClipboardCheck /><span>Corrigir quantidade<small>Contei e está diferente</small></span></button>
      </div>
      <div className="rodape">
        <a className="botao" href={`#historico?produto=${p.id}`}><History />Histórico</a>
        <button onClick={() => editar(p)}><Pencil />{dona ? 'Editar' : 'Ver cadastro'}</button>
      </div>
    </Janela>
  )
  return (
    <Janela titulo={ACOES[acao].nome} fechar={() => { if (!ocupado) fechar() }}>
      <p><strong>{p.name}</strong></p>
      <label className="pergunta" htmlFor="quantos">{ACOES[acao].pergunta}</label>
      <div className="passos enormes">
        <button aria-label="Diminuir" disabled={ocupado || qtd <= (acao === 'contagem' ? 0 : 1)} onClick={() => mudar(qtd - 1)}><Minus /></button>
        <input id="quantos" inputMode="numeric" disabled={ocupado} value={pedido.qtd ?? ''} onFocus={(e) => e.target.select()}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 7); mudar(d ? Number(d) : null) }} />
        <button aria-label="Aumentar" disabled={ocupado || (acao === 'venda' && qtd >= tinha)} onClick={() => mudar(qtd + 1)}><Plus /></button>
      </div>
      <p className="resultado" aria-live="polite">{fica < 0 ? `Só há ${num(tinha)} em estoque.`
        : <>Tinha {num(tinha)}. Vai ficar com <strong>{num(fica)}</strong>.{acao === 'venda' && <> Total: <strong>{reais(qtd * p.sale_price)}</strong></>}</>}</p>
      {acao === 'venda' && <DadosVenda {...venda} ocupado={ocupado} mudar={(m) => { setVenda({ ...venda, ...m }); mudar(pedido.qtd) }} />}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="rodape"><button disabled={ocupado} onClick={() => setAcao(null)}><ArrowLeft />Voltar</button>
        <button className="primario" disabled={ocupado || !pode} onClick={confirmar}>{ocupado ? 'Salvando…' : 'Confirmar'}</button></div>
    </Janela>
  )
}

function Arquivar({ produtos, reativar, fechar }: { produtos: Produto[]; reativar: boolean; fechar: (feito?: boolean) => void }) {
  const { recarregar } = useDados()
  const avisar = useAviso()
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const n = produtos.length, quantos = `${num(n)} ${n === 1 ? 'produto' : 'produtos'}`
  const comEstoque = produtos.filter((p) => p.stock > 0)
  async function confirmar() {
    setOcupado(true); setErro('')
    try {
      await rpc('set_products_active', { p_ids: produtos.map((p) => p.id), p_active: reativar })
      await recarregar()
      avisar(`${quantos} ${reativar ? (n === 1 ? 'reativado' : 'reativados') : (n === 1 ? 'arquivado' : 'arquivados')}.`)
      fechar(true)
    } catch (e) { setErro(mensagem(e)); setOcupado(false) }
  }
  return (
    <Janela titulo={`${reativar ? 'Reativar' : 'Arquivar'} ${quantos}?`} fechar={() => { if (!ocupado) fechar() }}>
      <p>{reativar ? 'Eles voltam para a lista de ativos, com o mesmo estoque de antes.'
        : 'Eles saem das listas, da busca de vendas e do valor do estoque. O histórico continua guardado, e você pode reativar em Mais opções, Ver arquivados.'}</p>
      {!reativar && comEstoque.length > 0 && <div className="faixa"><strong>{num(comEstoque.length)} {comEstoque.length === 1 ? 'ainda tem' : 'ainda têm'} estoque:</strong>
        <ul>{comEstoque.slice(0, 5).map((p) => <li key={p.id}>{p.name} ({num(p.stock)} un.)</li>)}</ul>{comEstoque.length > 5 && <p>E mais {num(comEstoque.length - 5)}.</p>}</div>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="rodape"><button disabled={ocupado} onClick={() => fechar()}>Cancelar</button>
        <button className="primario" disabled={ocupado} onClick={confirmar}>{ocupado ? 'Salvando…' : reativar ? 'Reativar' : 'Arquivar'}</button></div>
    </Janela>
  )
}

export function Ficha({ produto: p, categorias, fechar }: { produto: Produto | null; categorias: string[]; fechar: () => void }) {
  const { dona, recarregar } = useDados()
  const avisar = useAviso()
  const [f, setF] = useState({
    name: p?.name ?? '', brand: p?.brand ?? '', category: p?.category ?? '', barcode: p?.barcode ?? '', code: p?.code ?? '',
    sale_price: mostrarValor(p?.sale_price),
    min_stock: p ? String(p.min_stock) : '', initial_stock: '',
  })
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [lendo, setLendo] = useState(false)
  const campo = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }), disabled: !dona })

  async function salvar(ativo?: boolean) {
    const venda = lerValor(f.sale_price)
    if (venda !== null && (Number.isNaN(venda) || venda < 0)) return setErro('Confira o preço. Exemplo: 129,90')
    setOcupado(true); setErro('')
    try {
      await rpc('save_product', { p: {
        ...(p && { id: p.id }), name: f.name, brand: f.brand, category: f.category, barcode: f.barcode, code: f.code,
        sale_price: venda, min_stock: Number(f.min_stock) || 0, initial_stock: Number(f.initial_stock) || 0,
        ...(ativo !== undefined && { active: ativo }),
      } })
      await recarregar()
      avisar(ativo === false ? 'Produto arquivado.' : 'Produto salvo.')
      fechar()
    } catch (e) { setErro(mensagem(e)); setOcupado(false) }
  }
  return (
    <Janela titulo={p ? (dona ? 'Editar produto' : 'Produto') : 'Novo produto'} fechar={fechar}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); salvar() }}>
        <Campo rotulo="Nome" {...campo('name')} required autoFocus={!p} />
        <div className="com-botao"><Campo rotulo="Código de barras" {...campo('barcode')} inputMode="numeric"
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() /* leitor USB envia Enter */ }} />
          {dona && <button type="button" className="icone" aria-label="Ler código com a câmera" onClick={() => setLendo(true)}><ScanBarcode /></button>}</div>
        <div className="dupla"><Campo rotulo="Categoria" {...campo('category')} list="categorias" /><Campo rotulo="Marca" {...campo('brand')} /></div>
        <datalist id="categorias">{categorias.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="dupla"><Campo rotulo="Preço de venda (R$)" {...campo('sale_price')} inputMode="decimal" /><Campo rotulo="Código interno" {...campo('code')} /></div>
        <div className="dupla">
          <Campo rotulo="Estoque mínimo" {...campo('min_stock')} type="number" min={0} step={1} inputMode="numeric" dica="Avisa quando chegar nesse número." />
          {p ? <div className="campo"><label>Em estoque</label><output>{num(p.stock)}</output><small>Muda só por movimentação.</small></div>
            : <Campo rotulo="Quantidade atual" {...campo('initial_stock')} type="number" min={0} step={1} inputMode="numeric" />}
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="rodape">
          {p && <a className="botao" href={`#historico?produto=${p.id}`}>Ver histórico</a>}
          {p && dona && <button type="button" disabled={ocupado} onClick={() => salvar(!p.active)}>{p.active ? 'Arquivar' : 'Reativar'}</button>}
          {dona && <button className="primario" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>}
        </div>
      </form>
      {lendo && <Leitor aoLer={(x) => setF((a) => ({ ...a, barcode: x }))} fechar={() => setLendo(false)} />}
    </Janela>
  )
}
