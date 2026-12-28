import { Download, FileUp, Plus, ScanBarcode, Search } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import Leitor from '../Leitor'
import { Campo, Janela, useAviso, Vazio } from '../ui'
import { acabando, baixar, buscar, CABECALHO, dia, gerarCsv, lerValor, mostrarValor, num, reais, type Produto } from '../util'
import Importar from './Importar'

export default function Produtos({ filtro }: { filtro: string | null }) {
  const { produtos, custos, dona } = useDados()
  const [texto, setTexto] = useState('')
  const [categoria, setCategoria] = useState('')
  const [situacao, setSituacao] = useState(filtro === 'repor' ? 'repor' : 'ativos')
  const [limite, setLimite] = useState(60)
  const [editar, setEditar] = useState<Produto | 'novo' | null>(null)
  const [janela, setJanela] = useState<'importar' | 'leitor' | null>(null)

  const categorias = useMemo(() => [...new Set(produtos.flatMap((p) => p.category ?? []))].sort((a, b) => a.localeCompare(b)), [produtos])
  const lista = useMemo(() => buscar(produtos, texto).filter((p) =>
    (situacao === 'arquivados' ? !p.active : p.active && (situacao !== 'repor' || acabando(p)))
    && (!categoria || p.category === categoria)), [produtos, texto, situacao, categoria])

  const exportar = () => baixar(`estoque-${dia()}.csv`, gerarCsv([
    dona ? CABECALHO : CABECALHO.filter((c) => c !== 'Custo'),
    ...produtos.filter((p) => p.active).map((p) => [p.name, p.brand, p.category, p.barcode, p.sale_price,
      ...(dona ? [custos.get(p.id) ?? null] : []), p.min_stock, p.stock]),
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
        <select aria-label="Situação" value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="ativos">Todos os produtos</option><option value="repor">Precisa repor</option><option value="arquivados">Arquivados</option></select>
      </div>
      {!lista.length ? <Vazio titulo={produtos.length ? 'Nenhum produto encontrado' : 'Nenhum produto cadastrado'}>
        {!produtos.length && dona && <p>Cadastre um por um ou importe uma planilha com todos.</p>}</Vazio> : (
        <div className={`tabela produtos ${dona ? 'com-custo' : ''}`} role="table" aria-label="Produtos">
          <div role="row" className="cabeca"><span role="columnheader">Produto</span><span role="columnheader">Categoria</span>
            {dona && <span role="columnheader">Custo médio</span>}<span role="columnheader">Venda</span><span role="columnheader">Estoque</span></div>
          {lista.slice(0, limite).map((p) => (
            <div role="row" key={p.id}>
              <div role="cell"><button className="nome" onClick={() => setEditar(p)}>{p.name}</button><small>{[p.brand, p.barcode].filter(Boolean).join(' · ')}</small></div>
              <span role="cell" className="so-pc">{p.category}</span>
              {dona && <span role="cell" className="so-pc valor">{custos.has(p.id) ? reais(custos.get(p.id)!) : '–'}</span>}
              <span role="cell" className="valor preco">{reais(p.sale_price)}</span>
              <span role="cell" className="valor"><span className={`selo ${acabando(p) ? (p.stock ? 'atencao' : 'ruim') : ''}`}>{num(p.stock)}</span></span>
            </div>
          ))}
        </div>)}
      {lista.length > limite && <button className="largo" onClick={() => setLimite(limite + 100)}>Mostrar mais ({num(lista.length - limite)})</button>}
      {editar && <Ficha produto={editar === 'novo' ? null : editar} categorias={categorias} fechar={() => setEditar(null)} />}
      {janela === 'importar' && <Importar fechar={() => setJanela(null)} />}
      {janela === 'leitor' && <Leitor aoLer={(c) => setTexto(c.replace(/^0+/, ''))} fechar={() => setJanela(null)} />}
    </>
  )
}

function Ficha({ produto: p, categorias, fechar }: { produto: Produto | null; categorias: string[]; fechar: () => void }) {
  const { dona, custos, recarregar } = useDados()
  const avisar = useAviso()
  const custo = p ? custos.get(p.id) : undefined
  const [f, setF] = useState({
    name: p?.name ?? '', brand: p?.brand ?? '', category: p?.category ?? '', barcode: p?.barcode ?? '',
    sale_price: mostrarValor(p?.sale_price), cost: mostrarValor(custo),
    min_stock: p ? String(p.min_stock) : '', initial_stock: '',
  })
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [lendo, setLendo] = useState(false)
  const campo = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }), disabled: !dona })

  async function salvar(ativo?: boolean) {
    const venda = lerValor(f.sale_price), novoCusto = lerValor(f.cost)
    if ([venda, novoCusto].some((v) => v !== null && (Number.isNaN(v) || v < 0))) return setErro('Confira o preço e o custo. Exemplo: 129,90')
    setOcupado(true); setErro('')
    try {
      await rpc('save_product', { p: {
        ...(p && { id: p.id }), name: f.name, brand: f.brand, category: f.category, barcode: f.barcode,
        sale_price: venda, min_stock: Number(f.min_stock) || 0, initial_stock: Number(f.initial_stock) || 0,
        // Só manda o custo se foi mexido: o campo mostra 2 casas e a média guarda 4.
        ...(f.cost !== mostrarValor(custo) && { cost: novoCusto }),
        ...(ativo !== undefined && { active: ativo }),
      } })
      await recarregar()
      avisar(ativo === false ? 'Produto arquivado.' : 'Produto salvo.')
      fechar()
    } catch (e) { setErro(mensagem(e)); setOcupado(false) }
  }
  const venda = lerValor(f.sale_price), c = lerValor(f.cost)
  return (
    <Janela titulo={p ? (dona ? 'Editar produto' : 'Produto') : 'Novo produto'} fechar={fechar}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); salvar() }}>
        <Campo rotulo="Nome" {...campo('name')} required autoFocus={!p} />
        <div className="com-botao"><Campo rotulo="Código de barras" {...campo('barcode')} inputMode="numeric"
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() /* leitor USB envia Enter */ }} />
          {dona && <button type="button" className="icone" aria-label="Ler código com a câmera" onClick={() => setLendo(true)}><ScanBarcode /></button>}</div>
        <div className="dupla"><Campo rotulo="Marca" {...campo('brand')} /><Campo rotulo="Categoria" {...campo('category')} list="categorias" /></div>
        <datalist id="categorias">{categorias.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="dupla">
          {dona && <Campo rotulo={p ? 'Custo médio (R$)' : 'Custo (R$)'} {...campo('cost')} inputMode="decimal" />}
          <Campo rotulo="Preço de venda (R$)" {...campo('sale_price')} inputMode="decimal" />
        </div>
        {dona && venda! > 0 && c !== null && c >= 0 && <p className="nota">Lucro por unidade: {reais(venda! - c)} ({num(Math.round(((venda! - c) / venda!) * 100))}% do preço)</p>}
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
