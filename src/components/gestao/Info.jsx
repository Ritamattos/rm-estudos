// ⓘ of the Gestão tab: what it is, what it's for, how it's calculated and
// the goal. The popover renders in <body> so tables and cards never cover it.
import { useState, useEffect, useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { Info as InfoIcon } from 'lucide-react'
import { INFO } from '../../lib/gestao'
import styles from './Gestao.module.css'

export default function Info({ id, title = '' }) {
  const data = typeof id === 'string' ? INFO[id] : id
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const uid = useId()

  useEffect(() => {
    if (!pos) return
    const close = e => { if (!btn.current?.contains(e.target) && !e.target.closest?.(`[data-tip="${uid}"]`)) setPos(null) }
    const esc = e => { if (e.key === 'Escape') setPos(null) }
    const off = () => setPos(null)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    window.addEventListener('scroll', off, true)
    window.addEventListener('resize', off)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', off, true)
      window.removeEventListener('resize', off)
    }
  }, [pos, uid])

  if (!data) return null
  function toggle(e) {
    e.preventDefault(); e.stopPropagation()
    if (pos) return setPos(null)
    const r = btn.current.getBoundingClientRect()
    const width = Math.min(300, window.innerWidth - 24)
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12))
    const below = r.bottom + 8
    const top = below + 260 > window.innerHeight && r.top > 280 ? null : below
    setPos({ left, width, top, bottom: top == null ? window.innerHeight - r.top + 8 : null })
  }

  return (
    <>
      <button
        type="button"
        ref={btn}
        className={styles.infoBtn}
        onClick={toggle}
        aria-label={`O que é ${title || 'esta métrica'}?`}
        aria-expanded={!!pos}
      >
        <InfoIcon size={13} />
      </button>
      {pos && createPortal(
        <div
          data-tip={uid}
          role="tooltip"
          className={styles.infoPop}
          style={{ left: pos.left, width: pos.width, top: pos.top ?? 'auto', bottom: pos.bottom ?? 'auto' }}
          onClick={e => e.stopPropagation()}
        >
          {title && <strong className={styles.infoTitle}>{title}</strong>}
          <p><b>O que é:</b> {data.oque}</p>
          <p><b>Para que serve:</b> {data.serve}</p>
          <p><b>Como é calculado:</b> {data.calculo}</p>
          <p><b>Meta / ideal:</b> {data.meta}</p>
        </div>,
        document.body,
      )}
    </>
  )
}
