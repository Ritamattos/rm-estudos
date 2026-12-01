// 9. Gráficos simples: resultado após pró-labore (barras), margem bruta com
// a linha da meta e saldo da reserva. Clicar num mês seleciona o mês.
import { brl, pct } from './GestaoView'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

function Barras({ serie, mes, onPick }) {
  const max = Math.max(1, ...serie.map(p => Math.abs(p.resultadoPL)))
  const temNeg = serie.some(p => p.resultadoPL < 0)
  const temPos = serie.some(p => p.resultadoPL > 0)
  // Zero line: middle when there are both signs.
  const zero = temNeg && temPos ? 50 : temNeg ? 0 : 100
  return (
    <div className={s.grafCard}>
      <span className={s.grafTitulo}>Resultado após pró-labore</span>
      <div className={s.barras}>
        {serie.map(p => {
          const h = (Math.abs(p.resultadoPL) / max) * (temNeg && temPos ? 50 : 100)
          const neg = p.resultadoPL < 0
          return (
            <button type="button" key={p.mes} className={`${s.barraCol} ${p.mes === mes ? s.barraColAtiva : ''}`} onClick={() => onPick(p.mes)} title={`${p.nome}: ${brl(p.resultadoPL)}`}>
              <span className={s.barraArea}>
                <span
                  className={`${s.barraV} ${neg ? s.barraNeg : ''}`}
                  style={neg ? { top: `${100 - zero}%`, height: `${Math.max(1.5, h)}%` } : { bottom: `${zero}%`, height: `${Math.max(1.5, h)}%` }}
                />
                {temNeg && temPos && <span className={s.zeroLinha} style={{ bottom: `${zero}%` }} />}
              </span>
              <span className={d.barLabel}>{p.nome.slice(0, 3)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Linha({ titulo, serie, campo, fmt, meta, mes, onPick, cor = 'var(--accent)' }) {
  const vals = serie.map(p => p[campo]).filter(v => v != null)
  if (!vals.length) return <div className={s.grafCard}><span className={s.grafTitulo}>{titulo}</span><p className={d.emptyHint}>Sem dados.</p></div>
  const lo = Math.min(...vals, meta ?? Infinity, 0), hi = Math.max(...vals, meta ?? -Infinity)
  const range = hi - lo || 1
  const W = 100, H = 60
  const x = i => (serie.length > 1 ? (i / (serie.length - 1)) * W : W / 2)
  const y = v => H - ((v - lo) / range) * H
  const pts = serie.map((p, i) => (p[campo] == null ? null : `${x(i)},${y(p[campo])}`)).filter(Boolean).join(' ')
  const ult = [...serie].reverse().find(p => p.mes === mes) || serie[serie.length - 1]
  return (
    <div className={s.grafCard}>
      <div className={s.grafHead}><span className={s.grafTitulo}>{titulo}</span><span className={s.grafValor}>{fmt(ult[campo])}</span></div>
      <svg viewBox={`-3 -6 ${W + 6} ${H + 12}`} preserveAspectRatio="none" className={s.grafSvg}>
        {meta != null && <line x1={0} x2={W} y1={y(meta)} y2={y(meta)} className={s.metaLinha} vectorEffect="non-scaling-stroke" />}
        <polyline points={pts} fill="none" style={{ stroke: cor }} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {serie.map((p, i) => p[campo] != null && (
          <circle key={p.mes} cx={x(i)} cy={y(p[campo])} r={p.mes === mes ? 2.6 : 1.8} style={{ fill: cor }} className={s.ponto} onClick={() => onPick(p.mes)}>
            <title>{`${p.nome}: ${fmt(p[campo])}`}</title>
          </circle>
        ))}
      </svg>
      <div className={s.grafLabels}>{serie.map(p => <span key={p.mes}>{p.nome.slice(0, 3)}</span>)}</div>
      {meta != null && <span className={s.grafLegenda}><i className={s.metaLeg} /> meta {fmt(meta)}</span>}
    </div>
  )
}

export default function Graficos({ serie, mes, meta, onPick }) {
  if (serie.length < 2) return <p className={d.emptyHint}>Os gráficos aparecem com 2 ou mais meses sincronizados.</p>
  return (
    <div className={s.grafGrid}>
      <Barras serie={serie} mes={mes} onPick={onPick} />
      <Linha titulo="Margem bruta geral" serie={serie} campo="margemBruta" fmt={v => pct(v)} meta={meta} mes={mes} onPick={onPick} />
      <Linha titulo="Saldo da reserva" serie={serie} campo="reserva" fmt={brl} mes={mes} onPick={onPick} cor="#60a5fa" />
    </div>
  )
}
