import { useEffect, useRef, useState } from 'react'
import { Janela } from './ui'

/** Lê códigos com a câmera. Em modo contínuo, segue aberto entre um produto e outro. */
export default function Leitor({ aoLer, fechar, continuo }: {
  aoLer: (codigo: string) => string | void; fechar: () => void; continuo?: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState('')
  const [ultimo, setUltimo] = useState('')
  const aoLerRef = useRef(aoLer)
  aoLerRef.current = aoLer
  const fecharRef = useRef(fechar)
  fecharRef.current = fechar

  useEffect(() => {
    let parar: (() => void) | undefined
    let fim = false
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
            navigator.vibrate?.(60)
            const retorno = aoLerRef.current(codigo)
            if (continuo) setUltimo(retorno || codigo)
            else { fim = true; fecharRef.current() }
          },
        )
        parar = () => controles.stop()
        if (fim) parar()
      } catch (e) {
        setErro((e as Error).name === 'NotAllowedError'
          ? 'A câmera está bloqueada. Libere a câmera para este site nas configurações do navegador.'
          : 'Não consegui abrir a câmera deste aparelho. Digite o código no campo de busca.')
      }
    })()
    return () => { fim = true; parar?.() }
  }, [continuo])

  return (
    <Janela titulo="Ler código de barras" fechar={fechar}>
      {erro ? <p className="erro">{erro}</p> : (
        <div className="visor"><video ref={video} muted playsInline /><i /></div>
      )}
      <p className="leitura" aria-live="polite">{ultimo || (erro ? '' : 'Aponte para o código do produto.')}</p>
      {continuo && <button className="primario largo" onClick={fechar}>Concluir leitura</button>}
    </Janela>
  )
}
