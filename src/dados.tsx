import { createClient, type Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Perfil, Produto } from './util'

const url = import.meta.env.VITE_SUPABASE_URL
const chave = import.meta.env.VITE_SUPABASE_KEY
export const configurado = !!url && !!chave
export const sb = createClient(url || 'http://localhost', chave || 'x')

export function mensagem(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (/fetch|network|load failed/i.test(m)) return 'Sem conexão com a internet. Nada foi perdido: tente de novo.'
  if (/invalid login/i.test(m)) return 'E-mail ou senha incorretos.'
  if (/already registered/i.test(m)) return 'Já existe uma conta com esse e-mail.'
  if (/not confirmed/i.test(m)) return 'Confirme o seu e-mail antes de entrar.'
  if (/password should/i.test(m)) return 'A senha é muito curta ou fraca.'
  if (/rate limit|security purposes/i.test(m)) return 'Muitas tentativas. Espere um pouco e tente de novo.'
  return m
}

/** Chama uma função do banco e transforma falha em exceção. */
export async function rpc<T = unknown>(nome: string, args: object): Promise<T> {
  const { data, error } = await sb.rpc(nome, args)
  if (error) throw error
  return data as T
}

/** O Supabase devolve no máximo 1000 linhas por vez. */
async function tudo<T>(tabela: string, colunas: string, ordem: string[]): Promise<T[]> {
  const saida: T[] = []
  for (;;) {
    let q = sb.from(tabela).select(colunas)
    for (const o of ordem) q = q.order(o)
    const { data, error } = await q.range(saida.length, saida.length + 999)
    if (error) throw error
    saida.push(...(data as T[]))
    if (data.length < 1000) return saida
  }
}

type Dados = {
  perfil: Perfil; dona: boolean
  produtos: Produto[]; custos: Map<string, number>
  carregado: boolean; erro: string; recarregar: () => Promise<void>
}
const Contexto = createContext<Dados>(null!)
export const useDados = () => useContext(Contexto)

export function Provedor({ perfil, children }: { perfil: Perfil; children: ReactNode }) {
  const dona = perfil.role === 'dona'
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [custos, setCustos] = useState(new Map<string, number>())
  const [carregado, setCarregado] = useState(false)
  const [erro, setErro] = useState('')
  const pedido = useRef(0)

  const recarregar = useCallback(async () => {
    const n = ++pedido.current
    try {
      const [p, c] = await Promise.all([
        tudo<Produto>('products', 'id,name,brand,category,barcode,sale_price,min_stock,stock,active', ['name', 'id']),
        dona ? tudo<{ product_id: string; avg_cost: number }>('product_costs', 'product_id,avg_cost', ['product_id']) : [],
      ])
      if (n !== pedido.current) return
      setProdutos(p)
      setCustos(new Map(c.map((x) => [x.product_id, x.avg_cost])))
      setErro('')
      setCarregado(true)
    } catch (e) {
      if (n === pedido.current) setErro(mensagem(e))
    }
  }, [dona])

  useEffect(() => {
    recarregar()
    let espera: number | undefined
    const logo = () => { clearTimeout(espera); espera = window.setTimeout(recarregar, 500) }
    const canal = sb.channel('estoque')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, logo).subscribe()
    const voltou = () => { if (!document.hidden) logo() }
    document.addEventListener('visibilitychange', voltou)
    window.addEventListener('online', logo)
    return () => {
      clearTimeout(espera)
      sb.removeChannel(canal)
      document.removeEventListener('visibilitychange', voltou)
      window.removeEventListener('online', logo)
    }
  }, [recarregar])

  const valor = useMemo(
    () => ({ perfil, dona, produtos, custos, carregado, erro, recarregar }),
    [perfil, dona, produtos, custos, carregado, erro, recarregar],
  )
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useSessao() {
  const [sessao, setSessao] = useState<Session | null | undefined>()
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [])
  return sessao
}
