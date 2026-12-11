// Curva de retenção em SVG feito à mão (mesmo jeito dos gráficos do RM).
// pontos: [{ segundo, pessoas, total }] — % = pessoas ÷ total.
import { useState, useRef } from 'react'
import { mmss, inteiro } from './vsl'
import v from './Vsl.module.css'

const W = 100, H = 50

export default function CurvaRetencao({ pontos, duracao, pitch }) {
  const [foco, setFoco] = useState(null)
  const svg = useRef(null)
  const total = pontos[0]?.total ? Number(pontos[0].total) : 0

  if (!pontos.length || !total) {
    return <p className={v.vazio}>Ainda não há ninguém que ativou o som nesse filtro.</p>
  }

  const dur = Math.max(duracao, pontos[pontos.length - 1].segundo, 1)
  const xy = pontos.map(p => ({
    x: (p.segundo / dur) * W,
    y: H - (Number(p.pessoas) / total) * H,
    p,
  }))
  const linha = xy.map(c => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')
  const area = `0,${H} ${linha} ${xy[xy.length - 1].x.toFixed(2)},${H}`

  function mover(e) {
    const r = svg.current.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * W
    let melhor = 0
    for (let i = 1; i < xy.length; i++) if (Math.abs(xy[i].x - x) < Math.abs(xy[melhor].x - x)) melhor = i
    setFoco(melhor)
  }

  const f = foco !== null ? xy[foco] : null
  const marcas = [0, 0.25, 0.5, 0.75, 1].map(k => Math.round(k * dur))

  return (
    <div className={v.curva}>
      <div className={v.curvaEixoY}><span>100%</span><span>50%</span><span>0%</span></div>
      <div className={v.curvaArea}>
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={v.curvaSvg}
          onPointerMove={mover} onPointerDown={mover} onPointerLeave={() => setFoco(null)}>
          {[0.25, 0.5, 0.75].map(k => (
            <line key={k} x1="0" x2={W} y1={H * k} y2={H * k} className={v.grade} vectorEffect="non-scaling-stroke" />
          ))}
          {pitch !== null && pitch <= dur && (
            <line x1={(pitch / dur) * W} x2={(pitch / dur) * W} y1="0" y2={H} className={v.linhaPitch} vectorEffect="non-scaling-stroke" />
          )}
          <polygon points={area} className={v.curvaPreench} />
          <polyline points={linha} fill="none" className={v.curvaLinha} vectorEffect="non-scaling-stroke" />
          {f && <line x1={f.x} x2={f.x} y1="0" y2={H} className={v.linhaFoco} vectorEffect="non-scaling-stroke" />}
        </svg>
        {f && (
          <div className={v.balao} style={{ left: `${Math.min(Math.max(f.x, 12), 88)}%` }}>
            <strong>{mmss(f.p.segundo)}</strong> · {((Number(f.p.pessoas) / total) * 100).toFixed(1).replace('.', ',')}%
            <small>{inteiro(Number(f.p.pessoas))} de {inteiro(total)} pessoas</small>
          </div>
        )}
        {pitch !== null && pitch <= dur && (
          <span className={v.rotuloPitch} style={{ left: `${(pitch / dur) * 100}%` }}>pitch {mmss(pitch)}</span>
        )}
        <div className={v.curvaEixoX}>{marcas.map((s, i) => <span key={i}>{mmss(s)}</span>)}</div>
      </div>
    </div>
  )
}
