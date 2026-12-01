// "Visualizar aqui": a saved sales page inside the app, full screen, in an
// <iframe sandbox> without allow-same-origin (the competitor's scripts run
// in an opaque origin and can't reach the session or the app's data).
// srcdoc holds the decoded text, so no blob URL needs to be freed.
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Download, ExternalLink } from 'lucide-react'
import { SANDBOX } from '../../lib/esteiraArquivos'
import s from './Esteira.module.css'

export default function VisualizarPagina({ nome, html, onClose, onBaixar, onNovaAba }) {
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = overflow }
  }, [onClose])

  return createPortal(
    <div className={s.visor} role="dialog" aria-modal="true" aria-label={`Página salva: ${nome}`}>
      <div className={s.visorBarra}>
        <span className={s.visorNome} title={nome}>{nome}</span>
        <span className={s.visorAcoes}>
          <button type="button" className={s.btnSm} onClick={onNovaAba}><ExternalLink size={13} /> Nova aba</button>
          <button type="button" className={s.btnSm} onClick={onBaixar}><Download size={13} /> Baixar</button>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Fechar visualização" title="Fechar (Esc)"><X size={18} /></button>
        </span>
      </div>
      <iframe className={s.visorFrame} title={nome} sandbox={SANDBOX} referrerPolicy="no-referrer" srcDoc={html} />
      <span className={s.visorNota}>Visualização isolada: os scripts da página não acessam o app nem a sua sessão.</span>
    </div>,
    document.body,
  )
}
