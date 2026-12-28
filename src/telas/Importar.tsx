import { useState } from 'react'
import { mensagem, rpc, useDados } from '../dados'
import { Janela, useAviso } from '../ui'
import { baixar, CABECALHO, gerarCsv, interpretar, num, reais, type LinhaImportada } from '../util'

async function lerArquivo(arquivo: File): Promise<unknown[][]> {
  if (/\.xlsx$/i.test(arquivo.name)) {
    const { readSheet } = await import('read-excel-file/browser')
    return readSheet(arquivo)
  }
  if (!/\.(csv|txt)$/i.test(arquivo.name)) throw new Error('Use um arquivo .xlsx ou .csv. Se for .xls, abra no Excel e salve como .xlsx.')
  const bytes = await arquivo.arrayBuffer()
  let texto: string
  // O Excel no Windows costuma salvar CSV em windows-1252, não em UTF-8.
  try { texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { texto = new TextDecoder('windows-1252').decode(bytes) }
  const Papa = (await import('papaparse')).default
  return Papa.parse<string[]>(texto, { skipEmptyLines: false }).data
}

export default function Importar({ fechar }: { fechar: () => void }) {
  const { recarregar } = useDados()
  const avisar = useAviso()
  const [r, setR] = useState<{ linhas: LinhaImportada[]; erros: string[] } | null>(null)
  const [feitas, setFeitas] = useState<number | null>(null)
  const [erro, setErro] = useState('')
  const [arquivo, setArquivo] = useState('')

  async function escolher(novo?: File) {
    if (!novo) return
    setArquivo(novo.name)
    setErro(''); setR(null)
    try { setR(interpretar(await lerArquivo(novo))) } catch (e) { setErro(mensagem(e)) }
  }
  async function importar() {
    if (!r) return
    setErro('')
    let criados = 0, atualizados = 0
    try {
      for (let i = 0; i < r.linhas.length; i += 300) {
        setFeitas(i)
        const x = await rpc<{ created: number; updated: number }>('import_products', { p_rows: r.linhas.slice(i, i + 300) })
        criados += x.created; atualizados += x.updated
      }
      await recarregar()
      avisar(`${num(criados)} produtos criados e ${num(atualizados)} atualizados.`)
      fechar()
    } catch (e) {
      setErro(`${mensagem(e)} Pode importar o mesmo arquivo de novo: o que já entrou não será duplicado.`)
      setFeitas(null); recarregar()
    }
  }
  return (
    <Janela titulo="Importar planilha" fechar={() => { if (feitas === null) fechar() }}>
      <p>A primeira linha deve ter os títulos das colunas. Só o nome é obrigatório.</p>
      <button className="link" onClick={() => baixar('modelo-produtos.csv', gerarCsv([CABECALHO,
        ['Perfume Exemplo 100ml', 'Marca', 'Perfumes', 'P001', '7891234567895', 129.9, 3, 12]]))}>Baixar planilha modelo</button>
      <label className="arquivo">{arquivo || 'Escolher arquivo (.xlsx ou .csv)'}
        <input type="file" accept=".xlsx,.csv,.txt" disabled={feitas !== null} onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = '' }} /></label>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {r && r.erros.length > 0 && <div className="erro" role="alert"><strong>Corrija na planilha e escolha o arquivo de novo:</strong>
        <ul>{r.erros.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>{r.erros.length > 10 && <p>E mais {num(r.erros.length - 10)}.</p>}</div>}
      {r && !r.erros.length && <>
        <h3>{num(r.linhas.length)} produtos prontos para importar</h3>
        <ul className="lista previa">{r.linhas.slice(0, 5).map((l, i) => <li key={i}><div><strong>{l.name}</strong><small>{[l.brand, l.barcode ?? l.code].filter(Boolean).join(' · ')}</small></div>
          <div className="fim"><span>{l.stock === null ? '–' : `${num(l.stock)} un.`}</span><small>{l.sale_price === null ? '' : reais(l.sale_price)}</small></div></li>)}</ul>
        <p className="nota">Produtos que já existem têm o cadastro atualizado, mas a quantidade em estoque deles não muda.</p>
        <button className="primario largo" disabled={feitas !== null} onClick={importar}>{feitas === null ? 'Importar' : `Importando… ${num(feitas)} de ${num(r.linhas.length)}`}</button>
      </>}
    </Janela>
  )
}
