// Side-by-side preview: original page | translated page. The translated side
// is the original render + the same covers and lines the PDF will get
// (same fonts, metrics and positions), so what you see is what you download.
// Click a block to edit it.
import { useEffect, useRef } from 'react'
import { renderizar } from '../../../lib/tradutorPdf/pdf'
import { fontePronta, metricas } from '../../../lib/tradutorPdf/fontes'
import { linhasPosicionadas, retangulosCobertura, usaRemendo } from '../../../lib/tradutorPdf/exportar'
import { rgbCss } from '../../../lib/tradutorPdf/cores'
import s from './Tradutor.module.css'

function PaginaCanvas({ pdf, indice, zoom }) {
  const ref = useRef(null)
  useEffect(() => {
    let vivo = true
    const ctrl = new AbortController()
    ;(async () => {
      const pagina = await pdf.getPage(indice + 1)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const { canvas } = await renderizar(pagina, zoom * dpr, ctrl.signal).catch(() => ({}))
      if (!vivo || !canvas || !ref.current) return
      const alvo = ref.current
      alvo.width = canvas.width; alvo.height = canvas.height
      alvo.getContext('2d').drawImage(canvas, 0, 0)
    })()
    return () => { vivo = false; ctrl.abort() }
  }, [pdf, indice, zoom])
  return <canvas ref={ref} className={s.canvas} />
}

// Covers of every block first, then texts: a neighbor's cover never hides a
// translated line that grew into its area (same order as the PDF).
function Coberturas({ pagina, derivados, zoom }) {
  return pagina.blocos.map(b => {
    const d = derivados.get(b.id)
    if (!d || b.manter) return null
    if (usaRemendo(b)) {
      return <img key={b.id} src={b.remendo.url} alt="" className={s.cobertura} style={{ left: b.remendo.x * zoom, top: b.remendo.y * zoom, width: b.remendo.w * zoom, height: b.remendo.h * zoom }} />
    }
    return retangulosCobertura({ ...b, ...d.bloco }).map((r, i) => (
      <div key={`${b.id}-${i}`} className={s.cobertura} style={{ left: r.x * zoom, top: r.y * zoom, width: r.w * zoom, height: r.h * zoom, background: rgbCss(b.fundo, r.opacidade) }} />
    ))
  })
}

function Blocos({ pagina, derivados, zoom, selecionado, onSelecionar }) {
  return pagina.blocos.map(b => {
    const d = derivados.get(b.id)
    const ativo = selecionado === b.id
    const caixa = { left: (b.x - 2) * zoom, top: (b.y - 2) * zoom, width: (b.w + 4) * zoom, height: (b.h + 4) * zoom }
    const pendente = b.ocr && b.revisar
    return (
      <div key={b.id} className={s.blocoGrupo}>
        {d && !b.manter && (() => {
          const f = fontePronta(d.bloco.fonteEfetiva, b.negrito)
          if (!f) return null
          const { ascent, descent } = metricas(f)
          return linhasPosicionadas({ ...b, ...d.bloco }, d.layout).map((l, i) => (
            <div key={i} className={s.linha} style={{
              left: l.x * zoom, top: (l.base - ascent * l.tamanho) * zoom,
              fontFamily: `"${f.familia}"`, fontSize: l.tamanho * zoom, lineHeight: `${(ascent + descent) * l.tamanho * zoom}px`,
              color: rgbCss(b.cor),
            }}>{l.texto}</div>
          ))
        })()}
        <button
          type="button"
          className={`${s.alvo} ${ativo ? s.alvoAtivo : ''} ${pendente ? s.alvoOcr : ''} ${d?.layout && !d.layout.cabe ? s.alvoAperto : ''}`}
          style={caixa}
          onClick={() => onSelecionar(b.id)}
          title={`${b.ocr ? 'OCR · ' : ''}${b.texto.slice(0, 80)}`}
          aria-label={`Editar bloco: ${b.texto.slice(0, 60)}`}
        >
          {pendente && <span className={s.etiquetaOcr}>OCR</span>}
        </button>
      </div>
    )
  })
}

export default function Previa({ pdf, pagina, derivados, zoom, selecionado, onSelecionar }) {
  const tamanho = { width: pagina.largura * zoom, height: pagina.altura * zoom }
  return (
    <div className={s.previa}>
      <figure className={s.lado}>
        <figcaption>Original</figcaption>
        <div className={s.folha} style={tamanho}><PaginaCanvas pdf={pdf} indice={pagina.indice} zoom={zoom} /></div>
      </figure>
      <figure className={s.lado}>
        <figcaption>Traduzido <span>· clique num bloco para editar</span></figcaption>
        <div className={s.folha} style={tamanho}>
          <PaginaCanvas pdf={pdf} indice={pagina.indice} zoom={zoom} />
          <div className={s.camada}>
            <Coberturas pagina={pagina} derivados={derivados} zoom={zoom} />
            <Blocos pagina={pagina} derivados={derivados} zoom={zoom} selecionado={selecionado} onSelecionar={onSelecionar} />
          </div>
        </div>
      </figure>
    </div>
  )
}
