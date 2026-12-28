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
