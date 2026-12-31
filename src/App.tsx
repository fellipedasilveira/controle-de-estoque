import { ArrowLeftRight, ChartColumn, ClipboardList, History, House, LogOut, Menu, Package, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { configurado, mensagem, Provedor, sb, useDados, useSessao } from './dados'
import Conferir from './telas/Conferir'
import Entrar from './telas/Entrar'
import Equipe from './telas/Equipe'
import Historico from './telas/Historico'
import Inicio from './telas/Inicio'
import Movimentar from './telas/Movimentar'
import Produtos from './telas/Produtos'
import Relatorios from './telas/Relatorios'
import type { Perfil } from './util'

export default function App() {
  const sessao = useSessao()
  const uid = sessao?.user.id
  const [perfil, setPerfil] = useState<Perfil | null>()
  const [erro, setErro] = useState('')
  const verificar = useCallback(async () => {
    if (!uid) return
    const { data, error } = await sb.from('profiles').select('id,name,email,role,active').eq('id', uid).maybeSingle()
    if (error) setErro(mensagem(error))
    else { setErro(''); setPerfil(data) }
  }, [uid])
  useEffect(() => { setPerfil(undefined); verificar() }, [verificar])

  if (!configurado) return <Aviso titulo="Falta conectar o banco de dados"><p>Preencha as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_KEY, como explica o README.</p></Aviso>
  if (sessao === null) return <Entrar />
  if (erro) return <Aviso titulo="Não foi possível abrir"><p>{erro}</p><button className="primario" onClick={verificar}>Tentar de novo</button></Aviso>
  if (sessao === undefined || perfil === undefined) return <Aviso titulo="Carregando…" />
  if (!perfil?.active) return (
    <Aviso titulo="Falta liberar o seu acesso">
      <p>Peça para a dona da loja abrir a tela Equipe e liberar {perfil?.email ?? 'a sua conta'}.</p>
      <button className="primario" onClick={verificar}>Já fui liberado</button>
      <button onClick={() => sb.auth.signOut()}>Sair</button>
    </Aviso>
  )
  return <Provedor key={perfil.id + perfil.role} perfil={perfil}><Casca /></Provedor>
}

const Aviso = ({ titulo, children }: { titulo: string; children?: React.ReactNode }) => (
  <main className="central"><div className="cartao"><h1>{titulo}</h1>{children}</div></main>
)

export function useRota() {
  const ler = () => {
    const [tela, q] = location.hash.slice(1).split('?')
    return { tela: tela || 'inicio', q: new URLSearchParams(q) }
  }
  const [rota, setRota] = useState(ler)
  useEffect(() => {
    const f = () => { setRota(ler()); scrollTo(0, 0) }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return rota
}

function Casca() {
  const { dona, perfil, carregado, erro, recarregar } = useDados()
  const { tela, q } = useRota()
  const itens = [
    ['inicio', 'Início', House], ['produtos', 'Produtos', Package], ['movimentar', 'Movimentar', ArrowLeftRight],
    ['historico', 'Histórico', History], ['conferir', 'Conferir vendas', ClipboardList],
    ...(dona ? [['relatorios', 'Relatórios', ChartColumn], ['equipe', 'Equipe', Users]] as const : []),
  ] as const
  const extra = tela === 'mais' || tela === 'conferir' || tela === 'relatorios' || tela === 'equipe'
  return (
    <div className="casca">
      <nav aria-label="Principal">
        <div className="marca"><img src="/icone.svg" alt="" />Estoque</div>
        {itens.map(([id, nome, Icone], i) => (
          <a key={id} href={`#${id}`} className={i > 3 ? 'so-pc' : ''} aria-current={tela === id ? 'page' : undefined}><Icone />{nome}</a>
        ))}
        <a href="#mais" className="so-celular" aria-current={extra ? 'page' : undefined}><Menu />Mais</a>
        <div className="quem so-pc"><span>{perfil.name}</span>
          <button className="icone" onClick={() => sb.auth.signOut()} aria-label="Sair" title="Sair"><LogOut /></button></div>
      </nav>
      <main>
        {erro && <div className="faixa" role="alert">{erro} <button onClick={recarregar}>Tentar de novo</button></div>}
        {!carregado ? (!erro && <p className="carregando">Carregando produtos…</p>)
          : tela === 'produtos' ? <Produtos key={q.toString()} filtro={q.get('filtro')} />
          : tela === 'movimentar' ? <Movimentar tipoInicial={q.get('tipo')} />
          : tela === 'historico' ? <Historico key={q.toString()} produto={q.get('produto')} />
          : tela === 'conferir' ? <Conferir key={q.toString()} inicial={q.get('ver')} />
          : tela === 'relatorios' && dona ? <Relatorios />
          : tela === 'equipe' && dona ? <Equipe />
          : tela === 'mais' ? (
            <><h1>Mais</h1><div className="lista menu">
              <a href="#conferir"><ClipboardList />Conferir vendas</a>
              {dona && <><a href="#relatorios"><ChartColumn />Relatórios</a><a href="#equipe"><Users />Equipe</a></>}
              <button onClick={() => sb.auth.signOut()}><LogOut />Sair ({perfil.name})</button>
            </div></>)
          : <Inicio />}
      </main>
    </div>
  )
}
