// Small pieces shared by the Esteira screens.
import { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Star, X, ExternalLink, Copy, Check, AlertTriangle, ChevronDown, ImagePlus, TrendingUp, TrendingDown, ArrowRight } from 'lucide-react'
import { STATUS_LABEL, linkCompleto } from '../../lib/esteira'
import { copiarTexto } from '../criativos/mudancas'
import sql025 from '../../../supabase/migrations/025_esteira.sql?raw'
import s from './Esteira.module.css'

// Niche picker: tap to add or remove. The first one chosen is the main niche
// (cover color). With `multiplo` false (migration 028 missing) it picks one.
export function SeletorNichos({ nichos, valor, onChange, multiplo = true }) {
  const alternar = id => {
    if (!multiplo) return onChange(valor[0] === id ? [] : [id])
    onChange(valor.includes(id) ? valor.filter(x => x !== id) : [...valor, id])
  }
  return (
    <div className={s.nichosChips} role="group" aria-label="Nichos">
      {nichos.map(n => {
        const pos = valor.indexOf(n.id)
        return (
          <button key={n.id} type="button" aria-pressed={pos >= 0} onClick={() => alternar(n.id)}
            className={`${s.nichoChip} ${pos >= 0 ? s.nichoChipAtivo : ''}`}
            title={pos === 0 && valor.length > 1 ? 'Nicho principal (cor da capa)' : undefined}>
            {pos >= 0 && <Check size={12} />} {n.nome}{pos === 0 && valor.length > 1 && <em>principal</em>}
          </button>
        )
      })}
    </div>
  )
}

export function StatusChip({ status }) {
  return <span className={`${s.status} ${s[`status_${status}`]}`}>{STATUS_LABEL[status] || status}</span>
}

export function Estrelas({ valor, onChange, size = 15 }) {
  const [hover, setHover] = useState(null)
  const v = hover ?? valor ?? 0
  if (!onChange) {
    return valor ? (
      <span className={s.estrelas} aria-label={`Nota ${valor} de 5`}>
        {[1, 2, 3, 4, 5].map(i => <Star key={i} size={size} className={i <= valor ? s.estrelaOn : s.estrelaOff} />)}
      </span>
    ) : null
  }
  return (
    <span className={s.estrelas} role="radiogroup" aria-label="Nota de potencial" onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map(i => (
        <button key={i} type="button" role="radio" aria-checked={valor === i} aria-label={`${i} estrela${i > 1 ? 's' : ''}`}
          className={s.estrelaBtn} onMouseEnter={() => setHover(i)}
          onClick={() => onChange(valor === i ? null : i)} title={valor === i ? 'Tocar de novo para tirar a nota' : `${i} de 5`}>
          <Star size={size} className={i <= v ? s.estrelaOn : s.estrelaOff} />
        </button>
      ))}
    </span>
  )
}

export function LinkAbrir({ url, children }) {
  const u = linkCompleto(url)
  if (!u) return null
  return (
    <a className={s.abrir} href={u} target="_blank" rel="noopener noreferrer" title={u}>
      <ExternalLink size={13} /> {children || 'Abrir'}
    </a>
  )
}

// Image files from a paste or drop event.
export const imagensDe = dt => [...(dt?.files || [])].filter(f => f.type.startsWith('image/'))
export const arquivosDe = dt => [...(dt?.files || [])]

// Ctrl+V anywhere while `ativo`: calls onFiles with the pasted image(s).
// Pasting into a text field that has text keeps the normal paste.
export function useColarPrint(ativo, onFiles) {
  const cb = useRef(onFiles)
  cb.current = onFiles
  useEffect(() => {
    if (!ativo) return
    const h = e => {
      const files = [...(e.clipboardData?.items || [])]
        .filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean)
      if (!files.length) return
      e.preventDefault()
      cb.current(files.map((f, k) => (f.name && f.name !== 'image.png' ? f : new File([f], `print-${Date.now()}${k ? `-${k}` : ''}.png`, { type: f.type }))))
    }
    window.addEventListener('paste', h)
    return () => window.removeEventListener('paste', h)
  }, [ativo])
}

// Drop zone + file picker. `accept` and `multiple` like an <input type=file>.
export function SoltarArquivos({ onFiles, accept = 'image/*', multiple = true, children, compacto }) {
  const [arrastando, setArrastando] = useState(false)
  const input = useRef(null)
  return (
    <div
      className={`${s.soltar} ${arrastando ? s.soltarOn : ''} ${compacto ? s.soltarCompacto : ''}`}
      role="button" tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }}
      onDragOver={e => { e.preventDefault(); setArrastando(true) }}
      onDragLeave={() => setArrastando(false)}
      onDrop={e => { e.preventDefault(); setArrastando(false); const f = arquivosDe(e.dataTransfer); if (f.length) onFiles(f) }}
    >
      <ImagePlus size={compacto ? 16 : 22} />
      <span>{children}</span>
      <input ref={input} type="file" accept={accept} multiple={multiple} hidden
        onChange={e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f) }} />
    </div>
  )
}

// Enlarged view of an image (Esc / click outside closes, arrows navigate).
export function Ampliar({ itens, indice, onClose, onMudar }) {
  const item = itens[indice]
  useEffect(() => {
    const h = e => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight' && indice < itens.length - 1) onMudar(indice + 1)
      if (e.key === 'ArrowLeft' && indice > 0) onMudar(indice - 1)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [indice, itens.length, onClose, onMudar])
  if (!item) return null
  return createPortal(
    <div className={s.lightbox} onClick={onClose} role="dialog" aria-modal="true" aria-label="Imagem ampliada">
      <img src={item.url} alt={item.nome || ''} onClick={e => e.stopPropagation()} />
      <div className={s.lightboxBar} onClick={e => e.stopPropagation()}>
        <span>{item.nome}{itens.length > 1 ? ` · ${indice + 1} de ${itens.length}` : ''}</span>
        <a href={item.url} target="_blank" rel="noopener noreferrer" className={s.abrir}><ExternalLink size={13} /> Abrir original</a>
        <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Fechar"><X size={18} /></button>
      </div>
    </div>,
    document.body,
  )
}

export function AvisoMigracao({ numero = '025', sql = sql025, texto = 'Sem ela a Esteira não consegue salvar ofertas.' }) {
  const [copiado, setCopiado] = useState(null)
  async function copiar() {
    const ok = await copiarTexto(sql)
    setCopiado(ok ? 'ok' : 'erro')
    setTimeout(() => setCopiado(null), 2500)
  }
  return (
    <div className={s.aviso} role="alert">
      <p><AlertTriangle size={15} /> <strong>Falta rodar a migration {numero} no Supabase.</strong> {texto}</p>
      <p className={s.muted}>Abra o Supabase › SQL Editor, cole o SQL e toque em Run. Depois recarregue o app.</p>
      <div className={s.linha}>
        <button type="button" className={s.btnPrim} onClick={copiar}>{copiado === 'ok' ? <><Check size={14} /> SQL copiado!</> : <><Copy size={14} /> Copiar SQL</>}</button>
        {copiado === 'erro' && <span className={s.erro}>Não deu para copiar: selecione o texto abaixo.</span>}
      </div>
      <details className={s.recolhido}>
        <summary>Ver o SQL completo <ChevronDown size={14} /></summary>
        <pre className={s.sql}>{sql}</pre>
      </details>
    </div>
  )
}

// Arrow: last check vs the one before.
const SETA = { subindo: { Icon: TrendingUp, txt: 'subindo' }, caindo: { Icon: TrendingDown, txt: 'caindo' }, estavel: { Icon: ArrowRight, txt: 'estável' } }
export function Tendencia({ t }) {
  if (!t) return null
  const { Icon, txt } = SETA[t]
  return <span className={`${s.tend} ${s[`tend_${t}`]}`} title={`Anúncios ${txt} desde a verificação anterior`}><Icon size={13} /></span>
}
