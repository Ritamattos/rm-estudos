// 8. Diagnóstico da empresa: nota 0–100, semáforo e as verificações.
import { useEffect } from 'react'
import { X } from 'lucide-react'
import s from './Gestao.module.css'

const ICONE = { ok: '✅', warn: '⚠️', bad: '❌' }
const SEMAFORO = { verde: '🟢', amarelo: '🟡', vermelho: '🔴' }

export default function DiagnosticoPainel({ diag, mes, onClose }) {
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  return (
    <div className={s.overlay} onClick={onClose}>
      <aside className={s.diag} role="dialog" aria-modal="true" aria-label="Diagnóstico da empresa" onClick={e => e.stopPropagation()}>
        <header className={s.diagHead}>
          <div>
            <h2 className={s.diagTitulo}>Diagnóstico da empresa</h2>
            <span className={s.muted}>{mes} · regras fixas, sem IA</span>
          </div>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </header>
        <div className={`${s.nota} ${s[`nota_${diag.cor}`]}`}>
          <span className={s.notaNum}>{SEMAFORO[diag.cor]} {diag.nota}<small>/100</small></span>
          <p className={s.notaFrase}>{diag.frase}</p>
        </div>
        <ol className={s.regras}>
          {diag.regras.map(r => (
            <li key={r.id} className={`${s.regra} ${s[`regra_${r.nivel}`]}`}>
              <div className={s.regraHead}>
                <span className={s.regraIcone}>{ICONE[r.nivel]}</span>
                <strong>{r.titulo}</strong>
                <span className={s.regraPeso}>{r.peso ? `${Math.round(r.pontos * 10) / 10}/${r.peso} pts` : 'informativo'}</span>
              </div>
              <p>{r.texto}</p>
              <p className={s.regraFazer}><b>O que fazer:</b> {r.fazer}</p>
            </li>
          ))}
        </ol>
        <p className={s.muted}>✅ vale os pontos inteiros, ⚠️ metade, ❌ nenhum. 🟢 75 ou mais · 🟡 50 a 74 · 🔴 abaixo de 50.</p>
      </aside>
    </div>
  )
}
