import { useState, type FormEvent } from 'react'
import { mensagem, sb } from '../dados'
import { Campo } from '../ui'

export default function Entrar() {
  const [novo, setNovo] = useState(false)
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [info, setInfo] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(''); setInfo(''); setOcupado(true)
    try {
      const { data, error } = novo
        ? await sb.auth.signUp({ email: email.trim(), password: senha, options: { data: { name: nome.trim() } } })
        : await sb.auth.signInWithPassword({ email: email.trim(), password: senha })
      if (error) throw error
      if (!data.session) setInfo('Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre.')
    } catch (x) { setErro(mensagem(x)) } finally { setOcupado(false) }
  }
  return (
    <main className="central">
      <form className="cartao" onSubmit={enviar}>
        <img src="/icone.svg" alt="" className="logo" />
        <h1>{novo ? 'Criar conta' : 'Controle de Estoque'}</h1>
        {novo && <Campo rotulo="Nome" value={nome} onChange={(e) => setNome(e.target.value)} required autoComplete="name" />}
        <Campo rotulo="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <Campo rotulo="Senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required minLength={novo ? 8 : undefined}
          dica={novo ? 'Pelo menos 8 caracteres.' : undefined} autoComplete={novo ? 'new-password' : 'current-password'} />
        {erro && <p className="erro" role="alert">{erro}</p>}
        {info && <p role="status">{info}</p>}
        <button className="primario" disabled={ocupado}>{novo ? 'Criar conta' : 'Entrar'}</button>
        <button type="button" className="link" onClick={() => { setNovo(!novo); setErro('') }}>{novo ? 'Já tenho conta' : 'Criar uma conta'}</button>
      </form>
    </main>
  )
}
