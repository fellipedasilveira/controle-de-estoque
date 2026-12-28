import { Download, FileUp, ListChecks, Plus, ScanBarcode, Search } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import Leitor from '../Leitor'
import { Campo, Janela, useAviso, Vazio } from '../ui'
import { acabando, acharCodigo, baixar, buscar, CABECALHO, dia, gerarCsv, lerValor, mostrarValor, num, reais, type Produto } from '../util'
import Importar from './Importar'

export default function Produtos({ filtro }: { filtro: string | null }) {
  const { produtos, dona } = useDados()
  const [texto, setTexto] = useState('')
  const [categoria, setCategoria] = useState('')
  const [situacao, setSituacao] = useState(filtro === 'repor' ? 'repor' : 'ativos')
  const [limite, setLimite] = useState(60)
  const [editar, setEditar] = useState<Produto | 'novo' | null>(null)
  const [janela, setJanela] = useState<'importar' | 'leitor' | 'arquivar' | null>(null)
  // null = fora do modo de seleção. A seleção sobrevive à busca, para juntar produtos de várias buscas.
  const [marcados, setMarcados] = useState<Set<string> | null>(null)

  const categorias = useMemo(() => [...new Set(produtos.flatMap((p) => p.category ?? []))].sort((a, b) => a.localeCompare(b)), [produtos])
  const lista = useMemo(() => buscar(produtos, texto).filter((p) =>
    (situacao === 'arquivados' ? !p.active : p.active && (situacao !== 'repor' || acabando(p)))
    && (!categoria || p.category === categoria)), [produtos, texto, situacao, categoria])

  const total = useMemo(() => {
    const a = produtos.filter((p) => p.active)
    return { ativos: a.length, repor: a.filter(acabando).length, arquivados: produtos.length - a.length }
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
      <div className="titulo"><h1>Produtos</h1>
        <div className="botoes">
          <button onClick={exportar}><Download />Exportar</button>
          {dona && <><button onClick={() => setJanela('importar')}><FileUp />Importar</button>
            <button className="primario" onClick={() => setEditar('novo')}><Plus />Novo produto</button></>}
        </div>
      </div>
      <div className="filtros">
        <div className="busca"><Search />
          <input type="search" aria-label="Buscar produto" placeholder="Nome, marca ou código" value={texto} onChange={(e) => { setTexto(e.target.value); setLimite(60) }} />
          <button className="icone" aria-label="Ler código com a câmera" onClick={() => setJanela('leitor')}><ScanBarcode /></button></div>
        <select aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Todas as categorias</option>{categorias.map((c) => <option key={c}>{c}</option>)}</select>
        {dona && <button aria-pressed={!!marcados} disabled={!marcados && !lista.length} onClick={() => setMarcados(marcados ? null : new Set())}><ListChecks />{marcados ? 'Cancelar seleção' : 'Selecionar'}</button>}
      </div>
      <div className="abas" role="group" aria-label="Situação">
        {([['ativos', 'Ativos'], ['repor', 'Precisa repor'], ['arquivados', 'Arquivados']] as const).map(([k, t]) =>
          <button key={k} aria-pressed={situacao === k} onClick={() => trocarSituacao(k)}>{t} ({num(total[k])})</button>)}
      </div>
      <div className="com-barra">
      {!lista.length ? <Vazio titulo={situacao === 'arquivados' && !total.arquivados ? 'Nenhum produto arquivado' : produtos.length ? 'Nenhum produto encontrado' : 'Nenhum produto cadastrado'}>
        {!produtos.length && dona && <p>Cadastre um por um ou importe uma planilha com todos.</p>}</Vazio> : (
        <div className="tabela" role="table" aria-label="Produtos">
          <div role="row" className="cabeca"><span role="columnheader">Produto</span><span role="columnheader">Categoria</span><span role="columnheader">Venda</span><span role="columnheader">Estoque</span></div>
          {lista.slice(0, limite).map((p) => (
            <div role="row" key={p.id} className={marcados?.has(p.id) ? 'marcada' : ''}>
              <div role="cell">{marcados ? <label className="nome"><input type="checkbox" checked={marcados.has(p.id)} onChange={() => marcar(p.id)} />{p.name}</label>
                : <button className="nome" onClick={() => setEditar(p)}>{p.name}</button>}<small>{[p.brand, p.barcode ?? p.code].filter(Boolean).join(' · ')}</small></div>
              <span role="cell" className="so-pc">{p.category}</span>
              <span role="cell" className="valor preco">{reais(p.sale_price)}</span>
              <span role="cell" className="valor"><span className={`selo ${acabando(p) ? (p.stock ? 'atencao' : 'ruim') : ''}`}>{num(p.stock)}</span></span>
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
      {janela === 'importar' && <Importar fechar={() => setJanela(null)} />}
      {janela === 'leitor' && <Leitor aoLer={(c) => {
        setTexto(c.replace(/^0+/, ''))
        const p = acharCodigo(produtos, c)
        return p ? { ok: true, titulo: p.name, detalhe: c } : { ok: false, titulo: 'Código não cadastrado', detalhe: c }
      }} fechar={() => setJanela(null)} />}
    </>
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
        : 'Eles saem das listas, da busca de vendas e do valor do estoque. O histórico continua guardado, e você pode reativar na aba Arquivados.'}</p>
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
