import { Check, Flashlight, FlashlightOff, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Janela } from './ui'

export type Leitura = { ok: boolean; titulo: string; detalhe?: string }

/** Agudo = leu e reconheceu; dois graves = não reconheceu. No iPhone não há vibração, só som. */
function apitar(ctx: AudioContext | null, ok: boolean) {
  if (!ctx) return
  for (const [inicio, hz] of ok ? [[0, 1400]] : [[0, 300], [0.2, 300]]) {
    const som = ctx.createOscillator(), volume = ctx.createGain(), t = ctx.currentTime + inicio
    som.frequency.value = hz
    volume.gain.setValueAtTime(0.25, t)
    volume.gain.exponentialRampToValueAtTime(0.001, t + 0.15)
    som.connect(volume).connect(ctx.destination)
    som.start(t); som.stop(t + 0.15)
  }
}

/** Lê códigos com a câmera. Em modo contínuo, segue aberto entre um produto e outro. */
export default function Leitor({ aoLer, fechar, continuo }: {
  aoLer: (codigo: string) => Leitura | void; fechar: () => void; continuo?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState('')
  const [ultima, setUltima] = useState<Leitura & { n: number } | null>(null)
  const [aberta, setAberta] = useState(false)
  const [flash, setFlash] = useState<'desligado' | 'ligado' | 'indisponivel'>('desligado')
  const aoLerRef = useRef(aoLer)
  aoLerRef.current = aoLer
  const fecharRef = useRef(fechar)
  fecharRef.current = fechar

  useEffect(() => {
    let parar: (() => void) | undefined
    let fim = false
    let espera: ReturnType<typeof setTimeout> | undefined
    let n = 0
    let audio: AudioContext | null = null
    try { audio = new AudioContext(); audio.resume().catch(() => {}) } catch { /* sem som */ }
    let visto = { codigo: '', quando: 0 }
    ;(async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([import('@zxing/browser'), import('@zxing/library')])
        const leitor = new BrowserMultiFormatReader(new Map<number, unknown>([
          [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
            BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF]],
          [DecodeHintType.TRY_HARDER, true],
        ]), { delayBetweenScanAttempts: 120, delayBetweenScanSuccess: 300 })
        if (fim) return
        const controles = await leitor.decodeFromConstraints(
          { video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } },
          video.current!,
          (r) => {
            if (!r || fim) return
            const codigo = r.getText(), agora = Date.now()
            // O mesmo código parado na frente da câmera conta uma vez só.
            const repetido = codigo === visto.codigo && agora - visto.quando < 1500
            visto = { codigo, quando: agora }
            if (repetido) return
            const leitura = aoLerRef.current(codigo) || { ok: true, titulo: 'Código lido', detalhe: codigo }
            navigator.vibrate?.(leitura.ok ? 60 : [80, 80, 80])
            apitar(audio, leitura.ok)
            setUltima({ ...leitura, n: ++n })
            // Leitura única: mostra a confirmação antes de fechar.
            if (!continuo) { fim = true; espera = setTimeout(() => fecharRef.current(), 900) }
          },
        )
        parar = () => controles.stop()
        if (fim && !espera) parar()
        else setAberta(true)
      } catch (e) {
        setErro((e as Error).name === 'NotAllowedError'
          ? 'A câmera está bloqueada. Libere a câmera para este site nas configurações do navegador.'
          : 'Não consegui abrir a câmera deste aparelho. Digite o código no campo de busca.')
      }
    })()
    return () => { fim = true; clearTimeout(espera); parar?.(); audio?.close().catch(() => {}) }
  }, [continuo])

  async function alternarFlash() {
    const faixa = (video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0]
    const ligar = flash !== 'ligado'
    try {
      // Sem suporte, applyConstraints ignora o pedido em silêncio; por isso a checagem.
      if (!faixa || !('torch' in (faixa.getCapabilities?.() ?? {}))) throw new Error()
      await faixa.applyConstraints({ advanced: [{ torch: ligar } as MediaTrackConstraintSet] })
      setFlash(ligar ? 'ligado' : 'desligado')
    } catch { setFlash('indisponivel') }
  }

  return (
    <Janela titulo="Ler código de barras" fechar={fechar}>
      {erro ? <p className="erro">{erro}</p> : (
        <div className="visor"><video ref={video} muted playsInline /><i />
          {ultima && <div key={ultima.n} className={`sinal ${ultima.ok ? 'bom' : 'ruim'}`} aria-hidden="true"><span>{ultima.ok ? <Check /> : <X />}</span></div>}
          {aberta && flash !== 'indisponivel' && <button type="button" className="flash" aria-pressed={flash === 'ligado'} onClick={alternarFlash}>
            {flash === 'ligado' ? <FlashlightOff /> : <Flashlight />}{flash === 'ligado' ? 'Desligar flash' : 'Ligar flash'}</button>}
        </div>
      )}
      {flash === 'indisponivel' && <p className="nota">Este aparelho ou navegador não deixa ligar o flash por aqui.</p>}
      <div aria-live="polite">
        {ultima ? <div key={ultima.n} className={`leitura ${ultima.ok ? 'bom' : 'ruim'}`}>{ultima.ok ? <Check /> : <X />}
          <div><strong>{ultima.titulo}</strong>{ultima.detalhe && <span>{ultima.detalhe}</span>}</div></div>
          : !erro && <p className="leitura">Aponte para o código do produto.</p>}
      </div>
      {continuo && <button className="primario largo" onClick={fechar}>Concluir leitura</button>}
    </Janela>
  )
}
