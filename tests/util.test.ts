import { melhorCamera } from '../src/Leitor'
import { expect, test } from 'vitest'
import { buscar, CABECALHO, gerarCsv, interpretar, lerValor, mesmoCodigo, type Produto } from '../src/util'

test('lê valores em formato brasileiro', () => {
  expect(['1.234,56', 'R$ 12,90', '12.90', '1.500', '7', 3.5, '', null].map(lerValor)).toEqual([1234.56, 12.9, 12.9, 1500, 7, 3.5, null, null])
  expect(lerValor('abc')).toBeNaN()
})
test('código ignora zero à esquerda; busca ignora acento e ordem', () => {
  expect(mesmoCodigo('0789', '789')).toBe(true)
  expect(mesmoCodigo(null, '')).toBe(false)
  const p = { name: 'Sabonete Líquido', brand: 'Natura' } as Produto
  expect(buscar([p], 'natura liquido')).toEqual([p])
  expect(buscar([p], 'creme')).toEqual([])
})
test('planilha: aceita nomes de coluna variados e aponta a linha do erro', () => {
  const ok = interpretar([['Loja X'], ['PRODUTO', 'Código', 'Preço', 'Qtd'], ['Malbec', 7891234567895, '129,90', '4'], ['', '', '', '']])
  expect(ok.erros).toEqual([])
  expect(ok.linhas).toEqual([expect.objectContaining({ name: 'Malbec', barcode: '7891234567895', sale_price: 129.9, stock: 4 })])
  const ruim = interpretar([['Nome', 'Código', 'Quantidade'], ['A', '7,89E+12', '1,5'], ['', '1', '2'], ['B', '5', '-1'], ['C', '5', '']])
  expect(ruim.erros).toHaveLength(5)
  expect(ruim.erros.join()).toMatch(/Linha 2.*Linha 3.*Linha 4.*Linha 5/s)
  expect(interpretar([['x']]).erros[0]).toContain('"Nome"')
})
test('CSV exportado neutraliza fórmulas e pode ser reimportado', () => {
  const csv = gerarCsv([CABECALHO, ['=1+1', 'a;b', null, '789', 12.5, 0, 3]])
  expect(csv).toContain(`'=1+1;"a;b";;789;12,5;0;3`)
})

test('câmera: prefere a que troca de lente sozinha, em português ou inglês', () => {
  const id = (...labels: string[]) => melhorCamera(labels.map((label) => ({ label, deviceId: label })))?.label
  expect(id('Back Camera', 'Back Dual Wide Camera', 'Back Triple Camera')).toBe('Back Triple Camera')
  expect(id('Câmera Traseira', 'Câmera Dupla Grande-angular Traseira')).toBe('Câmera Dupla Grande-angular Traseira')
  expect(id('Back Camera', 'Back Dual Camera')).toBeUndefined()
})
