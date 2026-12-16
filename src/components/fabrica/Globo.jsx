// Globo da tela de Vendas (canvas): a Terra girando devagar, continentes em
// pontinhos claros sobre o oceano azul-escuro, lado da noite sombreado e as
// vendas como pontos dourados que pulsam.
// Os continentes vêm de src/lib/terra-pontos.json: pares [lat×10, lon×10]
// gerados uma vez a partir do world-atlas (Natural Earth, domínio público).
// `pontos` = [{ lat, lon }] das vendas com local (vazio enquanto as vendas
// forem pelo WhatsApp; a Hotmart informa a cidade do comprador).
import { useEffect, useRef } from 'react'

const TAU = Math.PI * 2, RAD = Math.PI / 180
const VEL = 2.2   // graus por segundo
const LON_INICIO = -52, LAT_CENTRO = 8 // começa com as Américas/Brasil de frente

export default function Globo({ pontos = [], className }) {
  const ref = useRef(null)
  const vendas = useRef(pontos)
  vendas.current = pontos

  useEffect(() => {
    const cv = ref.current
    const ctx = cv.getContext('2d')
    const calmo = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, dpr = 1, raf = 0, terra = null, vivo = true, ultimo = 0
    const inicio = performance.now()
    import('../../lib/terra-pontos.json').then(m => { if (vivo) terra = m.default || m })

    function medir() {
      const box = cv.getBoundingClientRect()
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = box.width; h = box.height
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
    }
    medir()
    const ro = new ResizeObserver(medir); ro.observe(cv)

    const f0 = LAT_CENTRO * RAD, sf0 = Math.sin(f0), cf0 = Math.cos(f0)
    // Luz vindo de cima-esquerda (dia) → direita-baixo fica na noite.
    const luz = (() => { const v = [-0.55, 0.45, 0.7]; const n = Math.hypot(...v); return v.map(c => c / n) })()

    function quadro(agora) {
      raf = requestAnimationFrame(quadro)
      if (agora - ultimo < 33) return // ~30 fps basta e poupa o computador
      ultimo = agora
      const t = calmo ? 0 : (agora - inicio) / 1000
      const l0 = (LON_INICIO + t * VEL) * RAD
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      // Grande e encostado à direita (levemente cortado), como na tela de operação.
      const R = Math.min(w * 0.5, h * 0.52), cx = w > 600 ? w - R * 0.92 : w / 2, cy = h * 0.47

      // Atmosfera
      const atm = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.18)
      atm.addColorStop(0, 'rgba(59,130,246,0.35)'); atm.addColorStop(1, 'rgba(59,130,246,0)')
      ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, R * 1.18, 0, TAU); ctx.fill()
      // Oceano
      const mar = ctx.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R)
      mar.addColorStop(0, '#22437c'); mar.addColorStop(0.55, '#132a55'); mar.addColorStop(1, '#070f22')
      ctx.fillStyle = mar; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill()

      // Continentes
      if (terra) {
        const tam = Math.max(1.1, R / 210)
        ctx.fillStyle = '#c3d3ec'
        for (let i = 0; i < terra.length; i += 2) {
          const f = terra[i] / 10 * RAD, l = terra[i + 1] / 10 * RAD - l0
          const cf = Math.cos(f), sf = Math.sin(f), cl = Math.cos(l)
          const z = sf0 * sf + cf0 * cf * cl
          if (z <= 0) continue
          const x = cf * Math.sin(l), y = cf0 * sf - sf0 * cf * cl
          const dia = Math.max(0, x * luz[0] + y * luz[1] + z * luz[2])
          ctx.globalAlpha = 0.12 + 0.7 * dia * (0.35 + 0.65 * z)
          ctx.fillRect(cx + R * x - tam / 2, cy - R * y - tam / 2, tam, tam)
        }
        ctx.globalAlpha = 1
      }

      // Lado da noite
      const noite = ctx.createLinearGradient(cx - R * 0.6, cy - R * 0.5, cx + R, cy + R * 0.7)
      noite.addColorStop(0, 'rgba(0,0,0,0)'); noite.addColorStop(0.55, 'rgba(0,0,0,0.25)'); noite.addColorStop(1, 'rgba(0,0,0,0.78)')
      ctx.fillStyle = noite; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill()

      // Vendas (pontos dourados pulsando)
      for (const [k, p] of vendas.current.entries()) {
        const f = p.lat * RAD, l = p.lon * RAD - l0
        const cf = Math.cos(f), cl = Math.cos(l)
        const z = sf0 * Math.sin(f) + cf0 * cf * cl
        if (z <= 0) continue
        const x = cx + R * cf * Math.sin(l), y = cy - R * (cf0 * Math.sin(f) - sf0 * cf * cl)
        const pulso = 0.5 + 0.5 * Math.sin(t * 3 + k)
        const g = ctx.createRadialGradient(x, y, 0, x, y, 9 + 5 * pulso)
        g.addColorStop(0, 'rgba(251,191,36,0.95)'); g.addColorStop(0.3, 'rgba(245,158,11,0.5)'); g.addColorStop(1, 'rgba(245,158,11,0)')
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 9 + 5 * pulso, 0, TAU); ctx.fill()
        ctx.fillStyle = '#fff7d6'; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, TAU); ctx.fill()
      }
      // Borda
      ctx.strokeStyle = 'rgba(147,197,253,0.18)'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke()
    }
    raf = requestAnimationFrame(quadro)
    return () => { vivo = false; cancelAnimationFrame(raf); ro.disconnect() }
  }, [])

  return <canvas ref={ref} className={className} role="img" aria-label="Globo com o local das vendas" />
}
