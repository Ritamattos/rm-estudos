// Órbita dos agentes da Fábrica (canvas animado): o orquestrador no centro,
// um globo pontilhado girando; os agentes giram devagar em duas órbitas, cada
// um como uma esfera pontilhada com brilho da sua cor. Agente com ofertas
// esperando o seu OK acende, ganha a linha curva até o centro com um
// brilho que sai dele e chega ao orquestrador, e mostra a fila num selo.
import { useEffect, useRef } from 'react'
import { AGENTES } from '../../lib/fabrica'
import s from './Fabrica.module.css'

const TAU = Math.PI * 2
// Sempre em movimento (também com "reduzir movimento" ligado no sistema:
// é o que a Rita quer ver). Uma volta em ~2 min por fora, ~1,5 min por dentro.
const VEL_FORA = 0.05, VEL_DENTRO = 0.07 // rad/s

// "#rrggbb" → "r,g,b"
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}` }

// Esfera escura com malha de pontos girando (projeção ortográfica simples).
function esfera(ctx, x, y, r, giro, { pontos = 'rgba(226,232,240,', cores = null, passoLat = 15, passoLon = 18 } = {}) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r)
  g.addColorStop(0, '#1a1f2b'); g.addColorStop(0.7, '#07090e'); g.addColorStop(1, '#020305')
  ctx.fillStyle = g
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill()
  const raio = Math.max(0.55, Math.min(r * 0.045, 1.5))
  let k = 0
  for (let lat = -75; lat <= 75; lat += passoLat) {
    const la = lat * Math.PI / 180, cl = Math.cos(la), sl = Math.sin(la)
    for (let lon = 0; lon < 360; lon += passoLon) {
      k++
      const lo = lon * Math.PI / 180 + giro
      const z = cl * Math.cos(lo)
      if (z <= 0.02) continue
      const px = x + r * 0.93 * cl * Math.sin(lo), py = y - r * 0.93 * sl
      const cor = cores && cores(k)
      ctx.fillStyle = cor ? `rgba(${cor},${0.55 + 0.45 * z})` : `${pontos}${0.12 + 0.6 * z})`
      ctx.beginPath(); ctx.arc(px, py, raio * (cor ? 1.5 : 0.6 + 0.6 * z), 0, TAU); ctx.fill()
    }
  }
  ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.lineWidth = 1
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke()
}

function brilho(ctx, x, y, r, cor, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, `rgba(${cor},${a})`); g.addColorStop(0.45, `rgba(${cor},${a * 0.45})`); g.addColorStop(1, `rgba(${cor},0)`)
  ctx.fillStyle = g
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill()
}

// Ponto na curva (quadrática) do centro até o agente.
const naCurva = (a, c, b, t) => ({
  x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
})

export default function Orbita({ fila, selecionado, onSelecionar }) {
  const canvasRef = useRef(null)
  const estado = useRef({ fila, selecionado, nos: [] })
  estado.current.fila = fila
  estado.current.selecionado = selecionado
  const clique = useRef(onSelecionar)
  clique.current = onSelecionar

  useEffect(() => {
    const cv = canvasRef.current
    const ctx = cv.getContext('2d')
    let w = 0, h = 0, dpr = 1, raf = 0, inicio = performance.now()
    const estrelas = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 0.9 + 0.2, f: Math.random() * TAU, v: 0.6 + Math.random() * 1.6 }))
    const agentes = AGENTES.map((a, i) => ({ ...a, c: rgb(a.cor), anel: i % 2 === 0 ? 'fora' : 'dentro', base: -Math.PI / 2 + (i / AGENTES.length) * TAU, fase: i * 0.37 }))
    // Poucos pontos do globo central na cor dos agentes (um a cada 47).
    const centroMapa = k => (k % 47 === 19 ? agentes[(k / 47 | 0) % agentes.length].c : null)

    function medir() {
      const box = cv.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = box.width; h = box.height
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
    }
    medir()
    const ro = new ResizeObserver(medir); ro.observe(cv)

    function quadro(agora) {
      const t = (agora - inicio) / 1000
      const { fila: f, selecionado: sel } = estado.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cx = w / 2, cy = h / 2, m = Math.min(w, h * 1.6)
      const fora = { rx: Math.min(w * 0.44, m * 0.46), ry: h * 0.40 }
      const dentro = { rx: fora.rx * 0.6, ry: fora.ry * 0.6 }

      // Fundo: preto com o brilho azul elíptico no meio e estrelas.
      ctx.fillStyle = '#010208'; ctx.fillRect(0, 0, w, h)
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, (h * 0.85) / (w * 0.9))
      const fundo = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.55)
      fundo.addColorStop(0, 'rgba(37,78,170,0.55)'); fundo.addColorStop(0.35, 'rgba(18,42,105,0.42)')
      fundo.addColorStop(0.7, 'rgba(8,18,48,0.25)'); fundo.addColorStop(1, 'rgba(1,2,8,0)')
      ctx.fillStyle = fundo; ctx.beginPath(); ctx.arc(0, 0, w * 0.55, 0, TAU); ctx.fill()
      ctx.restore()
      for (const e of estrelas) {
        ctx.fillStyle = `rgba(203,213,225,${0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * e.v + e.f))})`
        ctx.fillRect(e.x * w, e.y * h, e.r, e.r)
      }

      // Órbitas pontilhadas.
      ctx.setLineDash([1.5, 7]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(148,163,184,0.28)'
      for (const o of [fora, dentro]) { ctx.beginPath(); ctx.ellipse(cx, cy, o.rx, o.ry, 0, 0, TAU); ctx.stroke() }
      ctx.setLineDash([])

      const R = Math.max(26, Math.min(w, h) * 0.1)
      const r = Math.max(9, Math.min(w, h) * 0.034)
      const nos = agentes.map(a => {
        const o = a.anel === 'fora' ? fora : dentro
        const ang = a.base + t * (a.anel === 'fora' ? VEL_FORA : VEL_DENTRO)
        return { ...a, x: cx + o.rx * Math.cos(ang), y: cy + o.ry * Math.sin(ang), n: f[a.id] || 0 }
      })
      estado.current.nos = nos.map(n => ({ id: n.id, x: n.x, y: n.y, r }))

      // Linhas curvas + cometas dos agentes ativos (atrás das esferas).
      for (const n of nos) {
        if (!n.n) continue
        const a = { x: cx, y: cy }, b = { x: n.x, y: n.y }
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1
        const c = { x: (a.x + b.x) / 2 - (dy / d) * d * 0.22, y: (a.y + b.y) / 2 + (dx / d) * d * 0.22 }
        const ini = naCurva(a, c, b, R / d)
        ctx.strokeStyle = `rgba(${n.c},0.55)`; ctx.lineWidth = 1.3
        ctx.beginPath(); ctx.moveTo(ini.x, ini.y); ctx.quadraticCurveTo(c.x, c.y, b.x, b.y); ctx.stroke()
        // O brilho sai do agente e chega ao orquestrador (levando a informação),
        // com um rastro atrás; depois recomeça.
        const ciclo = (t * 0.45 + n.fase) % 1
        const p = 1 - (ciclo < 0.5 ? 2 * ciclo * ciclo : 1 - Math.pow(-2 * ciclo + 2, 2) / 2)
        for (let k = 8; k >= 0; k--) {
          const q = Math.min(1, Math.max(0, p + k * 0.014))
          const pt = naCurva(a, c, b, R / d + (1 - R / d - r / d) * q)
          brilho(ctx, pt.x, pt.y, k === 0 ? 10 : 6 - k * 0.5, n.c, k === 0 ? 0.95 : 0.3 - k * 0.03)
          if (k === 0) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(pt.x, pt.y, 1.7, 0, TAU); ctx.fill() }
        }
      }

      // Centro: halo azul, anel e globo pontilhado girando.
      brilho(ctx, cx, cy, R * 2.7, '59,130,246', 0.42)
      ctx.strokeStyle = 'rgba(96,165,250,0.45)'; ctx.lineWidth = 1.2
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.13, 0, TAU); ctx.stroke()
      esfera(ctx, cx, cy, R, t * 0.25, { cores: centroMapa, passoLat: 11, passoLon: 13 })
      ctx.font = `600 ${Math.max(9, R * 0.17)}px Outfit, sans-serif`
      ctx.letterSpacing = '3px'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(148,163,184,0.75)'
      ctx.fillText('ORQUESTRADOR', cx, cy + R * 1.13 + 18)
      ctx.letterSpacing = '0px'

      // Agentes.
      ctx.font = `500 ${Math.max(10, r * 0.62)}px Outfit, sans-serif`
      for (const n of nos) {
        const ativo = n.n > 0, eSel = sel === n.id
        const pulso = ativo ? 0.85 + 0.15 * Math.sin(t * 2.4 + n.fase * 9) : 1
        brilho(ctx, n.x, n.y, r * (ativo ? 3.4 : 2.5) * pulso, n.c, ativo ? 0.5 : 0.2)
        if (ativo || eSel) {
          ctx.strokeStyle = eSel ? 'rgba(255,255,255,0.85)' : `rgba(${n.c},0.55)`; ctx.lineWidth = eSel ? 1.8 : 1.1
          ctx.beginPath(); ctx.arc(n.x, n.y, r * 1.45, 0, TAU); ctx.stroke()
        }
        esfera(ctx, n.x, n.y, r, t * 0.6 + n.fase)
        ctx.fillStyle = ativo || eSel ? 'rgba(241,245,249,0.95)' : 'rgba(148,163,184,0.62)'
        ctx.fillText(n.nome, n.x, n.y + r * 1.45 + 13)
        if (ativo) {
          const bx = n.x + r * 0.95, by = n.y - r * 0.95
          ctx.fillStyle = n.cor; ctx.beginPath(); ctx.arc(bx, by, 8.5, 0, TAU); ctx.fill()
          ctx.fillStyle = '#0b0b10'; ctx.font = '700 10px Outfit, sans-serif'
          ctx.fillText(String(n.n), bx, by + 3.5)
          ctx.font = `500 ${Math.max(10, r * 0.62)}px Outfit, sans-serif`
        }
      }
      raf = requestAnimationFrame(quadro)
    }
    raf = requestAnimationFrame(quadro)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [])

  function noEm(ev) {
    const box = canvasRef.current.getBoundingClientRect()
    const x = ev.clientX - box.left, y = ev.clientY - box.top
    return estado.current.nos.find(n => Math.hypot(n.x - x, n.y - y) < n.r * 2)
  }

  const ativos = AGENTES.filter(a => fila[a.id] > 0).length
  return (
    <div className={s.orbitaWrap}>
      <canvas ref={canvasRef} className={s.orbita} role="img"
        aria-label={`Agentes da Fábrica. ${AGENTES.map(a => `${a.nome}${fila[a.id] ? `: ${fila[a.id]} esperando` : ''}`).join(', ')}`}
        onClick={ev => { const n = noEm(ev); if (n) clique.current(estado.current.selecionado === n.id ? null : n.id) }}
        onMouseMove={ev => { ev.currentTarget.style.cursor = noEm(ev) ? 'pointer' : 'default' }} />
      <div className={s.orbitaLegenda}>
        {ativos > 0
          ? <span className={s.pill}><span className={s.ponto} /> {ativos} {ativos === 1 ? 'agente esperando' : 'agentes esperando'} o seu OK</span>
          : <span className={s.pillApagada}>Nenhum agente esperando. Comece com /nova-oferta no Claude Code.</span>}
      </div>
      <div className={s.agentesLista} aria-label="Filtrar por agente">
        {AGENTES.map(a => (
          <button key={a.id} type="button" className={`${s.agenteChip} ${selecionado === a.id ? s.agenteChipOn : ''}`}
            style={{ '--cor': a.cor }} onClick={() => onSelecionar(selecionado === a.id ? null : a.id)} title={a.papel}>
            <span className={s.agenteBola} /> {a.nome}{fila[a.id] ? ` · ${fila[a.id]}` : ''}
          </button>
        ))}
      </div>
    </div>
  )
}
