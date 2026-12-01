// Evolução semana a semana de uma oferta em pré-escala (lida da aba
// Criativos, sem alterar nada).
import { useState, useEffect } from 'react'
import { ddmm } from '../../lib/periodo'
import { brl, xx } from './GestaoView'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

export default function PreEscalaSemanas({ oferta, fetcher }) {
  const [res, setRes] = useState(undefined) // undefined = carregando, null = sem correspondência
  useEffect(() => {
    let vivo = true
    setRes(undefined)
    Promise.resolve(fetcher?.(oferta.key)).then(r => { if (vivo) setRes(r ?? null) }).catch(() => { if (vivo) setRes(null) })
    return () => { vivo = false }
  }, [oferta.key, fetcher])

  if (res === undefined) return <p className={d.emptyHint}>Carregando semanas…</p>
  if (!res) return <p className={d.emptyHint}>Semana a semana: crie a oferta com o mesmo nome na aba Criativos e lance os dias para ver a evolução.</p>
  return (
    <div className={s.semanas}>
      <span className={s.semanasTitulo}>Semana a semana <span className={s.muted}>(aba Criativos: {res.nomes.join(', ')})</span></span>
      <div className={d.tableWrap}>
        <table className={`${d.table} ${s.tabelaCompacta}`}>
          <thead><tr><th>Semana</th><th className={s.num}>Gasto</th><th className={s.num}>Faturam.</th><th className={s.num}>Lucro</th><th className={s.num}>ROAS</th><th className={s.num}>Vendas</th></tr></thead>
          <tbody>
            {res.semanas.map(w => (
              <tr key={w.inicio} className={w.dias ? '' : s.semDados}>
                <td>{ddmm(w.inicio)}–{ddmm(w.fim)}</td>
                <td className={s.num}>{w.dias ? brl(w.gasto) : '—'}</td>
                <td className={s.num}>{w.dias ? brl(w.faturamento) : '—'}</td>
                <td className={`${s.num} ${w.lucro < 0 ? d.lossText : w.lucro > 0 ? d.profitText : ''}`}>{w.dias ? brl(w.lucro) : '—'}</td>
                <td className={`${s.num} ${w.roas != null && oferta.roasMin != null && w.roas >= oferta.roasMin ? d.profitText : ''}`}>{w.dias ? xx(w.roas) : '—'}</td>
                <td className={s.num}>{w.dias ? w.vendas : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className={s.muted}>ROAS em verde = acima do mínimo da meta ({xx(oferta.roasMin)}). O gasto da aba Criativos já inclui o acréscimo do cartão.</span>
    </div>
  )
}
