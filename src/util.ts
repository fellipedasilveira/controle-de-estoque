export type Tipo = 'entrada' | 'venda' | 'perda' | 'contagem'
export type TipoOp = Tipo | 'estorno'
export type Produto = {
  id: string; name: string; brand: string | null; category: string | null; barcode: string | null; code: string | null
  sale_price: number; min_stock: number; stock: number; active: boolean
}
export type Perfil = { id: string; name: string; email: string | null; role: 'dona' | 'funcionario'; active: boolean }

export const NOMES: Record<TipoOp, string> = {
  venda: 'Venda', entrada: 'Entrada', perda: 'Perda ou uso', contagem: 'Contagem', estorno: 'Estorno',
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const inteiro = new Intl.NumberFormat('pt-BR')
export const reais = (n: number) => moeda.format(n)
export const num = (n: number) => inteiro.format(n)
export const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
/** Data local como AAAA-MM-DD, deslocada em dias. */
export const dia = (desloc = 0) => {
  const d = new Date(); d.setDate(d.getDate() + desloc)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

/** Lê "1.234,56", "R$ 12,90", "12.90" ou número. Vazio = null; inválido = NaN. */
export function lerValor(v: unknown): number | null {
  if (v == null) return null
  if (typeof v === 'number') return v
  let s = String(v).replace(/R\$|\s/g, '')
  if (!s) return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}
export const mostrarValor = (n: number | null | undefined) =>
  n == null ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })

export const simplificar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Leitores divergem sobre o zero à esquerda (UPC × EAN-13). */
const codigo = (s: string) => s.trim().replace(/^0+/, '')
export const mesmoCodigo = (a: string | null, b: string) => !!a && codigo(a) !== '' && codigo(a) === codigo(b)
/** O código da embalagem tem prioridade sobre o interno. */
export const acharCodigo = (ps: Produto[], c: string) =>
  ps.find((p) => mesmoCodigo(p.barcode, c)) ?? ps.find((p) => mesmoCodigo(p.code, c))

export function buscar(produtos: Produto[], texto: string) {
  const termos = simplificar(texto).split(/\s+/).filter(Boolean)
  if (!termos.length) return produtos
  return produtos.filter((p) => {
    const alvo = simplificar(`${p.name} ${p.brand ?? ''} ${p.category ?? ''} ${p.barcode ?? ''} ${p.code ?? ''}`)
    return termos.every((t) => alvo.includes(t))
  })
}

export const acabando = (p: Produto) => p.stock <= p.min_stock && (p.min_stock > 0 || p.stock === 0)

// ------------------------------------------------------------ Planilhas

export type LinhaImportada = {
  name: string; brand: string | null; category: string | null; barcode: string | null; code: string | null
  sale_price: number | null; min_stock: number | null; stock: number | null
}
const COLUNAS: Record<keyof LinhaImportada, string[]> = {
  name: ['nome', 'produto', 'descricao', 'nome do produto', 'item'],
  brand: ['marca', 'fabricante'],
  category: ['categoria', 'tipo', 'grupo'],
  barcode: ['codigo de barras', 'ean', 'gtin', 'cod barras', 'cod. barras'],
  code: ['codigo interno', 'codigo', 'cod', 'referencia', 'sku'],
  sale_price: ['preco de venda', 'preco', 'venda', 'valor', 'preco venda', 'valor de venda', 'valor unit.', 'valor unitario'],
  min_stock: ['estoque minimo', 'minimo'],
  stock: ['quantidade', 'estoque', 'qtd', 'qtde', 'saldo', 'estoque atual'],
}
export const CABECALHO = ['Nome', 'Marca', 'Categoria', 'Código interno', 'Código de barras', 'Preço de venda', 'Estoque mínimo', 'Quantidade']

export function interpretar(tabela: unknown[][]): { linhas: LinhaImportada[]; erros: string[] } {
  const erros: string[] = []
  const texto = (v: unknown) => (v == null ? '' : String(v).trim())
  const inicio = tabela.findIndex((l) => l.some((c) => COLUNAS.name.includes(simplificar(texto(c)))))
  if (inicio < 0) return { linhas: [], erros: ['Não encontrei a coluna "Nome". A primeira linha precisa ter os títulos das colunas.'] }
  const titulos = tabela[inicio].map((c) => simplificar(texto(c)).replace(/\s+/g, ' '))
  const col = Object.fromEntries(
    Object.entries(COLUNAS).map(([k, nomes]) => [k, nomes.map((n) => titulos.indexOf(n)).find((i) => i >= 0) ?? -1]),
  ) as Record<keyof LinhaImportada, number>

  const linhas: LinhaImportada[] = []
  const vistos = new Map<string, number>()
  tabela.slice(inicio + 1).forEach((l, i) => {
    const n = inicio + i + 2
    if (l.every((c) => texto(c) === '')) return
    const t = (k: keyof LinhaImportada) => texto(l[col[k]]) || null
    const valor = (k: 'sale_price' | 'min_stock' | 'stock', inteiro = false) => {
      const v = lerValor(l[col[k]])
      if (v !== null && (Number.isNaN(v) || v < 0 || (inteiro && !Number.isInteger(v)))) {
        erros.push(`Linha ${n}: "${texto(l[col[k]])}" não é um valor válido para ${titulos[col[k]]}.`)
        return null
      }
      return v
    }
    const name = t('name')
    if (!name) { erros.push(`Linha ${n}: falta o nome do produto.`); return }
    let barcode = t('barcode'), code = t('code')
    // "Código" sozinho é ambíguo: 8 a 14 dígitos é código de barras.
    if (!barcode && code && titulos[col.code] === 'codigo' && /^(\d{8,14}|\d.*e\+.*)$/i.test(code)) { barcode = code; code = null }
    if (barcode && /e\+/i.test(barcode))
      erros.push(`Linha ${n}: o código de barras virou "${barcode}". No Excel, formate a coluna como Número sem casas decimais.`)
    const chave = barcode ? `c:${barcode}` : code ? `i:${code}` : `n:${name.toLowerCase()}`
    if (vistos.has(chave)) erros.push(`Linha ${n}: repete o produto da linha ${vistos.get(chave)}.`)
    else vistos.set(chave, n)
    linhas.push({
      name, barcode, code, brand: t('brand'), category: t('category'),
      sale_price: valor('sale_price'), min_stock: valor('min_stock', true), stock: valor('stock', true),
    })
  })
  if (!linhas.length && !erros.length) erros.push('A planilha não tem produtos.')
  return { linhas, erros }
}

/** CSV que o Excel em português abre certo; o apóstrofo impede que texto vire fórmula. */
export function gerarCsv(linhas: (string | number | null)[][]) {
  const cel = (v: string | number | null) => {
    if (typeof v === 'number') return String(v).replace('.', ',')
    let s = v ?? ''
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '\ufeff' + linhas.map((l) => l.map(cel).join(';')).join('\r\n')
}
export function baixar(nome: string, conteudo: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([conteudo], { type: 'text/csv;charset=utf-8' }))
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
