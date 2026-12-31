import { X } from 'lucide-react'
import { createContext, useContext, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'

export function Janela({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} className="janela" aria-label={titulo} onCancel={(e) => { e.preventDefault(); fechar() }}>
      <header>
        <h2>{titulo}</h2>
        <button type="button" className="icone" onClick={fechar} aria-label="Fechar"><X /></button>
      </header>
      <div className="janela-corpo">{children}</div>
    </dialog>
  )
}

export function Campo({ rotulo, dica, ...p }: { rotulo: string; dica?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} aria-describedby={dica ? id + 'd' : undefined} {...p} />
      {dica && <small id={id + 'd'}>{dica}</small>}
    </div>
  )
}

type Aviso = { texto: string; erro?: boolean }
const Avisar = createContext<(texto: string, erro?: boolean) => void>(() => {})
export const useAviso = () => useContext(Avisar)
export function Avisos({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null)
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(null), aviso.erro ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [aviso])
  return (
    <Avisar.Provider value={(texto, erro) => setAviso({ texto, erro })}>
      {children}
      <div role="status" className={`aviso ${aviso ? 'visivel' : ''} ${aviso?.erro ? 'ruim' : ''}`}>{aviso?.texto}</div>
    </Avisar.Provider>
  )
}

export const Vazio = ({ titulo, children }: { titulo: string; children?: ReactNode }) => (
  <div className="vazio"><strong>{titulo}</strong>{children}</div>
)

/** Identifica a venda e diz se já foi paga; usado nas duas telas que registram venda. */
export function DadosVenda({ nota, pago, ocupado, mudar }: { nota: string; pago: boolean; ocupado: boolean; mudar: (m: { nota?: string; pago?: boolean }) => void }) {
  return <>
    <label className="campo">Cliente ou nota<input value={nota} disabled={ocupado} placeholder="Ex.: Maria ou nota 123" autoComplete="off" onChange={(e) => mudar({ nota: e.target.value })} /></label>
    <div className="abas pagamento" role="group" aria-label="Pagamento">
      <button type="button" aria-pressed={pago} disabled={ocupado} onClick={() => mudar({ pago: true })}>Já pagou</button>
      <button type="button" aria-pressed={!pago} disabled={ocupado} onClick={() => mudar({ pago: false })}>Falta pagar</button>
    </div>
  </>
}
export const FALTA_NOME = 'Escreva o nome do cliente ou o número da nota, para saber de quem receber.'
