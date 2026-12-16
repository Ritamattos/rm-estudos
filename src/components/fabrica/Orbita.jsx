// Órbita dos agentes da Fábrica: o orquestrador no centro e cada agente em
// volta. Agente com ofertas esperando o seu OK acende e mostra a fila.
import { AGENTES } from '../../lib/fabrica'
import s from './Fabrica.module.css'

const W = 640, H = 380, CX = W / 2, CY = H / 2, RX = 250, RY = 140

export default function Orbita({ fila, selecionado, onSelecionar }) {
  const pos = AGENTES.map((a, i) => {
    const ang = -Math.PI / 2 + (i / AGENTES.length) * Math.PI * 2
    return { ...a, x: CX + RX * Math.cos(ang), y: CY + RY * Math.sin(ang), n: fila[a.id] || 0 }
  })
  const ativos = pos.filter(p => p.n > 0).length

  return (
    <div className={s.orbitaWrap}>
      <svg viewBox={`0 0 ${W} ${H}`} className={s.orbita} role="img" aria-label="Agentes da Fábrica">
        <defs>
          <radialGradient id="fabCentro" cx="50%" cy="45%" r="60%">
            <stop offset="0%" style={{ stopColor: "rgba(var(--accent-rgb),0.55)" }} />
            <stop offset="70%" style={{ stopColor: "rgba(var(--accent-rgb),0.12)" }} />
            <stop offset="100%" style={{ stopColor: "rgba(var(--accent-rgb),0)" }} />
          </radialGradient>
          <pattern id="fabPontos" width="7" height="7" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.1" style={{ fill: "var(--text2)" }} opacity="0.55" />
          </pattern>
          <clipPath id="fabGlobo"><circle cx={CX} cy={CY} r="34" /></clipPath>
        </defs>

        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} className={s.orbitaAnel} />
        <ellipse cx={CX} cy={CY} rx={RX * 0.62} ry={RY * 0.62} className={s.orbitaAnel} opacity="0.5" />

        {pos.map(p => (
          <line key={`l-${p.id}`} x1={CX} y1={CY} x2={p.x} y2={p.y}
            className={p.n > 0 ? s.linhaAtiva : s.linha} style={{ stroke: p.n > 0 ? p.cor : undefined }} />
        ))}

        <circle cx={CX} cy={CY} r="70" fill="url(#fabCentro)" />
        <circle cx={CX} cy={CY} r="34" className={s.globo} />
        <rect x={CX - 34} y={CY - 34} width="68" height="68" fill="url(#fabPontos)" clipPath="url(#fabGlobo)" className={s.globoPontos} />
        <text x={CX} y={CY + 52} className={s.rotuloCentro}>ORQUESTRADOR</text>

        {pos.map(p => {
          const sel = selecionado === p.id
          return (
            <g key={p.id} className={`${s.no} ${p.n > 0 ? s.noAtivo : ''} ${sel ? s.noSel : ''}`}
              transform={`translate(${p.x},${p.y})`} style={{ '--cor': p.cor }}
              onClick={() => onSelecionar(sel ? null : p.id)} role="button" tabIndex={0}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelecionar(sel ? null : p.id) } }}>
              <title>{`${p.nome}: ${p.papel}${p.n ? ` · ${p.n} esperando o seu OK` : ''}`}</title>
              {p.n > 0 && <circle r="22" className={s.pulso} />}
              <circle r="14" className={s.noCirculo} />
              <circle r="5" className={s.noMiolo} />
              <text y="30" className={s.rotulo}>{p.nome}</text>
              {p.n > 0 && (
                <g transform="translate(12,-14)">
                  <circle r="9" className={s.badgeCirc} />
                  <text y="3.5" className={s.badgeTxt}>{p.n}</text>
                </g>
              )}
            </g>
          )
        })}
      </svg>
      <div className={s.orbitaLegenda}>
        {ativos > 0
          ? <span className={s.pill}><span className={s.ponto} /> {ativos} {ativos === 1 ? 'agente esperando' : 'agentes esperando'} o seu OK</span>
          : <span className={s.pillApagada}>Nenhum agente esperando. Comece com /nova-oferta no Claude Code.</span>}
      </div>
    </div>
  )
}
