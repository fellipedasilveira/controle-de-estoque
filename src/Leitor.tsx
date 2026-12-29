import { Check, Flashlight, FlashlightOff, SwitchCamera, X, ZoomIn } from 'lucide-react'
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

/**
 * No iPhone com várias lentes, a câmera principal não foca de perto e o navegador não troca de lente
 * sozinho. A câmera "tripla" ou "dupla grande-angular" troca; por isso tem preferência.
 */
export function melhorCamera(cs: { deviceId: string; label: string }[]) {
  return cs.find((c) => /tripl/i.test(c.label))
    ?? cs.find((c) => /dual|dupla/i.test(c.label) && /wide|angular/i.test(c.label))
}
const TAMANHO = { width: { ideal: 1920 }, height: { ideal: 1080 } }
const abrirCamera = (id?: string | null) => navigator.mediaDevices.getUserMedia({ video: {
  ...(id ? { deviceId: { exact: id } } : { facingMode: 'environment' }), ...TAMANHO } })
const desligar = (s?: MediaStream) => s?.getTracks().forEach((f) => f.stop())
const guardado = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* só perde a preferência */ } }
type Extras = MediaTrackCapabilities & { zoom?: { min: number; max: number }; focusMode?: string[]; torch?: boolean }
const recursos = (f?: MediaStreamTrack) => (f?.getCapabilities?.() ?? {}) as Extras
/** Cada applyConstraints substitui o anterior: sem reenviar tudo, ligar o flash desfaria o zoom. */
const ajustes = new WeakMap<MediaStreamTrack, object>()
async function ajustar(f: MediaStreamTrack, c: object) {
  const tudo = { ...ajustes.get(f), ...c }
  await f.applyConstraints({ ...TAMANHO, advanced: [tudo as MediaTrackConstraintSet] })
  ajustes.set(f, tudo)
}

/** Lê códigos com a câmera. Em modo contínuo, segue aberto entre um produto e outro. */
export default function Leitor({ aoLer, fechar, continuo }: {
  aoLer: (codigo: string) => Leitura | void; fechar: () => void; continuo?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState('')
  const [ultima, setUltima] = useState<Leitura & { n: number } | null>(null)
  const fluxoRef = useRef<MediaStream>(undefined)
  const [aberta, setAberta] = useState(false)
  const [flash, setFlash] = useState<'desligado' | 'ligado' | 'indisponivel'>('desligado')
  const [cameras, setCameras] = useState<string[]>([])
  const [camera, setCamera] = useState<string | null>(null)
  const [zoom, setZoom] = useState<{ atual: number; niveis: number[] } | null>(null)
  const aoLerRef = useRef(aoLer)
  aoLerRef.current = aoLer
  const fecharRef = useRef(fechar)
  fecharRef.current = fechar

  useEffect(() => {
    let parar: (() => void) | undefined
    let fluxo: MediaStream | undefined
    let fim = false
    let espera: ReturnType<typeof setTimeout> | undefined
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
        let id = camera ?? guardado('camera')
        try { fluxo = await abrirCamera(id) } catch (e) {
          // A câmera guardada pode não existir mais; sem permissão, não adianta insistir.
          if (!id || (e as Error).name === 'NotAllowedError') throw e
          id = null
          fluxo = await abrirCamera()
        }
        // Os nomes das câmeras só aparecem depois da permissão.
        const traseiras = (await navigator.mediaDevices.enumerateDevices())
          .filter((d) => d.kind === 'videoinput' && !/front|user|selfie/i.test(d.label))
        const melhor = id ? undefined : melhorCamera(traseiras)
        if (melhor && !fim && melhor.deviceId !== fluxo.getVideoTracks()[0].getSettings().deviceId) {
          desligar(fluxo) // o iPhone não abre duas câmeras ao mesmo tempo
          fluxo = await abrirCamera(melhor.deviceId).catch(() => abrirCamera())
        }
        if (fim) return desligar(fluxo)
        const faixa = fluxo.getVideoTracks()[0], pode = recursos(faixa)
        if (traseiras.some((d) => d.label)) guardar('camera', faixa.getSettings().deviceId ?? '')
        setCameras(traseiras.map((d) => d.deviceId))
        if (pode.focusMode?.includes('continuous')) await ajustar(faixa, { focusMode: 'continuous' }).catch(() => {})
        // Com zoom, o código preenche a tela sem chegar perto demais para o foco.
        const niveis = [1, 2, 3].filter((z) => pode.zoom && z >= pode.zoom.min && z <= pode.zoom.max)
        const inicial = niveis.find((z) => z === Number(guardado('zoom') ?? 2)) ?? niveis[0]
        if (niveis.length > 1) await ajustar(faixa, { zoom: inicial }).then(() => setZoom({ atual: inicial, niveis }), () => {})
        if (fim) return desligar(fluxo)
        const controles = await leitor.decodeFromStream(
          fluxo,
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
            setUltima({ ...leitura, n: Date.now() })
            // Leitura única: mostra a confirmação antes de fechar.
            if (!continuo) { fim = true; espera = setTimeout(() => fecharRef.current(), 900) }
          },
        )
        parar = () => controles.stop()
        fluxoRef.current = fluxo
        if (fim && !espera) { parar(); desligar(fluxo) }
        else setAberta(true)
      } catch (e) {
        desligar(fluxo)
        if (!fim) setErro((e as Error).name === 'NotAllowedError'
          ? 'A câmera está bloqueada. Libere a câmera para este site nas configurações do navegador.'
          : 'Não consegui abrir a câmera deste aparelho. Digite o código no campo de busca.')
      }
    })()
    return () => { fim = true; clearTimeout(espera); parar?.(); desligar(fluxo); audio?.close().catch(() => {}) }
  }, [continuo, camera])

  async function alternarFlash() {
    const faixa = fluxoRef.current?.getVideoTracks()[0]
    const ligar = flash !== 'ligado'
    try {
      // Sem suporte, applyConstraints ignora o pedido em silêncio; por isso a checagem.
      if (!faixa || !('torch' in recursos(faixa))) throw new Error()
      await ajustar(faixa, { torch: ligar })
      setFlash(ligar ? 'ligado' : 'desligado')
    } catch { setFlash('indisponivel') }
  }
  async function mudarZoom() {
    const faixa = fluxoRef.current?.getVideoTracks()[0]
    if (!zoom || !faixa) return
    const atual = zoom.niveis[(zoom.niveis.indexOf(zoom.atual) + 1) % zoom.niveis.length]
    try { await ajustar(faixa, { zoom: atual }); setZoom({ ...zoom, atual }); guardar('zoom', String(atual)) } catch { /* mantém o atual */ }
  }
  function trocarCamera() {
    const atual = fluxoRef.current?.getVideoTracks()[0]?.getSettings().deviceId ?? ''
    setAberta(false); setFlash('desligado'); setZoom(null)
    setCamera(cameras[(cameras.indexOf(atual) + 1) % cameras.length])
  }

  return (
    <Janela titulo="Ler código de barras" fechar={fechar}>
      {erro ? <p className="erro">{erro}</p> : (
        <div className="visor"><video ref={video} muted playsInline /><i />
          {ultima && <div key={ultima.n} className={`sinal ${ultima.ok ? 'bom' : 'ruim'}`} aria-hidden="true"><span>{ultima.ok ? <Check /> : <X />}</span></div>}
          {aberta && <div className="controles">
            {cameras.length > 1 && <button type="button" onClick={trocarCamera} aria-label="Trocar câmera"><SwitchCamera />Trocar</button>}
            {zoom && <button type="button" onClick={mudarZoom} aria-label={`Zoom ${zoom.atual}x. Mudar`}><ZoomIn />{zoom.atual}x</button>}
            {flash !== 'indisponivel' && <button type="button" className="flash" aria-pressed={flash === 'ligado'} aria-label={flash === 'ligado' ? 'Desligar flash' : 'Ligar flash'} onClick={alternarFlash}>
              {flash === 'ligado' ? <FlashlightOff /> : <Flashlight />}Flash</button>}
          </div>}
        </div>
      )}
      {flash === 'indisponivel' && <p className="nota">Este aparelho ou navegador não deixa ligar o flash por aqui.</p>}
      <div aria-live="polite">
        {ultima ? <div key={ultima.n} className={`leitura ${ultima.ok ? 'bom' : 'ruim'}`}>{ultima.ok ? <Check /> : <X />}
          <div><strong>{ultima.titulo}</strong>{ultima.detalhe && <span>{ultima.detalhe}</span>}</div></div>
          : !erro && <p className="leitura">Segure a um palmo do código. Se embaçar, afaste um pouco{cameras.length > 1 ? ' ou toque em Trocar' : ''}.</p>}
      </div>
      {continuo && <button className="primario largo" onClick={fechar}>Concluir leitura</button>}
    </Janela>
  )
}
