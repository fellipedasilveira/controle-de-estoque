import { useCallback, useEffect, useState } from 'react'
import { mensagem, rpc, sb, useDados } from '../dados'
import { useAviso } from '../ui'
import type { Perfil } from '../util'

export default function Equipe() {
  const { perfil } = useDados()
  const avisar = useAviso()
  const [gente, setGente] = useState<Perfil[] | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const carregar = useCallback(async () => {
    const { data, error } = await sb.from('profiles').select('id,name,email,role,active').order('active').order('name')
    if (error) setErro(mensagem(error)); else { setErro(''); setGente(data) }
  }, [])
  useEffect(() => { carregar() }, [carregar])
  async function mudar(p: Perfil, m: Partial<Perfil>) {
    const n = { ...p, ...m }
    setOcupado(true)
    try { await rpc('set_member', { p_id: p.id, p_role: n.role, p_active: n.active }); await carregar() } catch (e) { avisar(mensagem(e), true) }
    setOcupado(false)
  }
  return (
    <>
      <h1>Equipe</h1>
      <p className="nota">Cada pessoa cria a própria conta na tela de entrada e aparece aqui para você liberar. Funcionários movimentam o estoque, mas não veem relatórios e ganhos nem alteram cadastros.</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {!gente ? !erro && <p className="carregando">Carregando…</p> : <ul className="lista">{gente.map((p) => (
        <li key={p.id} className="pessoa"><div><strong>{p.name}{!p.active && <span className="selo atencao">Sem acesso</span>}</strong><small>{p.email}</small></div>
          {p.id === perfil.id ? <span className="selo">Você</span> : <div className="botoes">
            {p.active && <select aria-label={`Função de ${p.name}`} disabled={ocupado} value={p.role} onChange={(e) => mudar(p, { role: e.target.value as Perfil['role'] })}><option value="funcionario">Funcionário</option><option value="dona">Dona</option></select>}
            <button className={p.active ? '' : 'primario'} disabled={ocupado} onClick={() => mudar(p, { active: !p.active })}>{p.active ? 'Bloquear' : 'Liberar'}</button></div>}
        </li>))}</ul>}
    </>
  )
}
