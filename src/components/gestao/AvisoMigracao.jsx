// Shown while migration 024 hasn't run: the tab still shows the numbers
// from the spreadsheet, but can't save config, withdrawals, vaults or phases.
import { useState } from 'react'
import { AlertTriangle, Copy, Check, ChevronDown } from 'lucide-react'
import sql from '../../../supabase/migrations/024_gestao.sql?raw'
import { copiarTexto } from '../criativos/mudancas'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

export default function AvisoMigracao() {
  const [copiado, setCopiado] = useState(null)
  async function copiar() {
    const ok = await copiarTexto(sql)
    setCopiado(ok ? 'ok' : 'erro')
    setTimeout(() => setCopiado(null), 2500)
  }
  return (
    <div className={s.aviso} role="alert">
      <p><AlertTriangle size={15} /> <strong>Falta rodar a migration 024 no Supabase.</strong> Os números da planilha já aparecem, mas configurações, retiradas, reserva e fases só são salvos depois dela.</p>
      <p className={d.emptyHint}>Abra o Supabase › SQL Editor, cole o SQL e toque em Run. Depois recarregue o app.</p>
      <div className={s.avisoBtns}>
        <button type="button" className={d.syncBtn} onClick={copiar}>{copiado === 'ok' ? <><Check size={14} /> SQL copiado!</> : <><Copy size={14} /> Copiar SQL</>}</button>
        {copiado === 'erro' && <span className={d.lossText}>Não deu para copiar: selecione o texto abaixo.</span>}
      </div>
      <details className={s.recolhido}>
        <summary>Ver o SQL completo <ChevronDown size={14} /></summary>
        <pre className={s.sql}>{sql}</pre>
      </details>
    </div>
  )
}
