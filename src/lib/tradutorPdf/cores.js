// Colors of a text block, read from the rendered page:
//   fundo  = median of the pixels in a thin ring around the block (what is
//            behind the text: white ellipse, card color…);
//   texto  = median of the pixels inside the block that differ most from it;
//   variado = the ring isn't uniform (drawing / light watermark behind):
//            the cover then gets soft edges so it doesn't look like a patch.
// box in PDF points (top-left); escala = canvas pixels per point.

const mediana = arr => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

export function amostrarCores(canvas, box, escala, margem = null) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const W = canvas.width, H = canvas.height
  const pad = Math.max(2, (margem ?? Math.max(1.5, box.h * 0.12)) * escala)
  const x0 = Math.max(0, Math.floor(box.x * escala - pad)), y0 = Math.max(0, Math.floor(box.y * escala - pad))
  const x1 = Math.min(W - 1, Math.ceil((box.x + box.w) * escala + pad)), y1 = Math.min(H - 1, Math.ceil((box.y + box.h) * escala + pad))
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  if (w < 3 || h < 3) return { fundo: [255, 255, 255], texto: [0, 0, 0], variado: false }
  const d = ctx.getImageData(x0, y0, w, h).data
  const px = (x, y) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2]] }

  // Ring: 2px border of the expanded box.
  const anel = []
  const passo = Math.max(1, Math.floor((w + h) / 400))
  for (let x = 0; x < w; x += passo) for (const y of [0, 1, h - 2, h - 1]) anel.push(px(x, y))
  for (let y = 0; y < h; y += passo) for (const x of [0, 1, w - 2, w - 1]) anel.push(px(x, y))
  const fundo = [0, 1, 2].map(c => mediana(anel.map(p => p[c])))
  const lums = anel.map(lum), mL = lums.reduce((a, v) => a + v, 0) / lums.length
  const desvio = Math.sqrt(lums.reduce((a, v) => a + (v - mL) ** 2, 0) / lums.length)

  // Text: the inner pixels farthest from the background.
  const dentro = []
  const ix0 = Math.round(pad), iy0 = Math.round(pad), ix1 = w - Math.round(pad), iy1 = h - Math.round(pad)
  const passoI = Math.max(1, Math.floor(Math.sqrt(((ix1 - ix0) * (iy1 - iy0)) / 6000)))
  for (let y = iy0; y < iy1; y += passoI) for (let x = ix0; x < ix1; x += passoI) {
    const p = px(x, y); const dd = dist(p, fundo)
    if (dd > 60) dentro.push([dd, p])
  }
  let texto
  if (dentro.length) {
    dentro.sort((a, b) => b[0] - a[0])
    const topo = dentro.slice(0, Math.max(1, Math.floor(dentro.length * 0.4))).map(x => x[1])
    texto = [0, 1, 2].map(c => mediana(topo.map(p => p[c])))
  } else {
    texto = lum(fundo) > 128 ? [20, 20, 20] : [245, 245, 245]
  }
  return { fundo, texto, variado: desvio > 14 }
}

export const rgbCss = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
export const rgb01 = c => c.map(v => v / 255)
