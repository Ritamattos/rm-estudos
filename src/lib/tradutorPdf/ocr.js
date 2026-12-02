// OCR for pages whose text is an image or outlines (type B, e.g. game cards).
// tesseract.js runs in its own Web Worker (the screen doesn't freeze); the
// page is rendered at ~300 dpi. The language models are downloaded from the
// tesseract.js CDN the first time; the PDF itself never leaves the browser.
// Optional: OCR with Gemini (better quality) when there is a key.
import { amostrarCores } from './cores'
import { geminiJson } from './traducao'

export const LINGUA_TESS = { pt: 'por', es: 'spa', en: 'eng', fr: 'fra', it: 'ita', de: 'deu' }
export const DPI_OCR = 300

let worker = null, workerLingua = null
async function obterWorker(lingua, onProgresso) {
  if (worker && workerLingua === lingua) return worker
  if (worker) { await worker.terminate().catch(() => {}); worker = null }
  const { createWorker } = await import('tesseract.js')
  worker = await createWorker(lingua, 1, {
    logger: m => { if (m.status && onProgresso) onProgresso(m.status, m.progress) },
  })
  workerLingua = lingua
  return worker
}
export async function encerrarOcr() {
  if (worker) { await worker.terminate().catch(() => {}); worker = null; workerLingua = null }
}

const mediana = arr => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }

// Words that are probably real text (not noise from drawings/watermarks).
const palavraBoa = w => {
  const t = w.text.trim()
  if (!t || !/[\p{L}\p{N}]/u.test(t)) return false
  return w.confidence >= 60 || (w.confidence >= 35 && /\p{L}{3,}/u.test(t))
}

// Tesseract reads lines straight across the page, mixing cards side by side.
// So the blocks are rebuilt from the WORDS and their positions: words close
// on the same line, or on the lines right below, join one group; the big
// gaps between cards/boxes separate groups. Each group = one block.
export function agruparPalavras(palavrasTess, escala) {
  const ps = palavrasTess.filter(palavraBoa).map(w => ({
    texto: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1,
    h: Math.max(1, w.bbox.y1 - w.bbox.y0), cy: (w.bbox.y0 + w.bbox.y1) / 2, conf: w.confidence,
  }))
  const pai = ps.map((_, i) => i)
  const raiz = i => (pai[i] === i ? i : (pai[i] = raiz(pai[i])))
  const unir = (a, b) => { pai[raiz(a)] = raiz(b) }
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j]
    const h = Math.max(a.h, b.h)
    const gapX = Math.max(b.x0 - a.x1, a.x0 - b.x1)
    const sobreY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
    // Word gaps reach ~1.5× the word height in big display fonts; texts of
    // neighboring cards are 3×+ apart.
    const mesmaLinha = sobreY > 0.4 * Math.min(a.h, b.h) && gapX < 1.6 * h
    const gapY = Math.max(b.y0 - a.y1, a.y0 - b.y1)
    const empilhadas = gapY < 1.0 * h && gapX < 0.6 * h
    if (mesmaLinha || empilhadas) unir(i, j)
  }
  const grupos = new Map()
  ps.forEach((p, i) => { const r = raiz(i); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(p) })

  const desvio = v => { const m = v.reduce((a, x) => a + x, 0) / v.length; return Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / v.length) }
  return [...grupos.values()].map(g => {
    // Group words into lines (by vertical center), left to right.
    const hMed = mediana(g.map(p => p.h))
    const linhas = []
    for (const p of [...g].sort((a, b) => a.cy - b.cy)) {
      const l = linhas.find(L => Math.abs(L.cy - p.cy) < 0.5 * hMed)
      if (l) { l.ps.push(p); l.cy = (l.cy * (l.ps.length - 1) + p.cy) / l.ps.length } else linhas.push({ cy: p.cy, ps: [p] })
    }
    linhas.sort((a, b) => a.cy - b.cy)
    const caixas = linhas.map(l => {
      l.ps.sort((a, b) => a.x0 - b.x0)
      return { texto: l.ps.map(p => p.texto).join(' '), x0: Math.min(...l.ps.map(p => p.x0)), y0: Math.min(...l.ps.map(p => p.y0)), x1: Math.max(...l.ps.map(p => p.x1)), y1: Math.max(...l.ps.map(p => p.y1)) }
    })
    const x0 = Math.min(...caixas.map(c => c.x0)), y0 = Math.min(...caixas.map(c => c.y0))
    const x1 = Math.max(...caixas.map(c => c.x1)), y1 = Math.max(...caixas.map(c => c.y1))
    const alinhamento = caixas.length < 2 || desvio(caixas.map(c => (c.x0 + c.x1) / 2)) <= desvio(caixas.map(c => c.x0)) ? 'centro' : 'esquerda'
    // Font size: with several lines, the distance between lines (reliable:
    // ~1.25× the size); one line alone, its tallest word box. Word heights
    // alone vary with ascenders ("anyone" looks smaller than "Tell").
    const base = c => c.y1 - (c.y1 - c.y0) * 0.2
    const passo = caixas.length > 1 ? ((base(caixas[caixas.length - 1]) - base(caixas[0])) / (caixas.length - 1)) / escala : null
    const tamanho = passo ? passo / 1.25 : (Math.max(...caixas.map(c => c.y1 - c.y0)) / escala) * 0.85
    return {
      // A card's lines are one sentence: translated whole, re-wrapped later.
      texto: caixas.map(c => c.texto).join(' '),
      x: x0 / escala, y: y0 / escala, w: (x1 - x0) / escala, h: (y1 - y0) / escala,
      linhasCaixa: caixas.map(c => ({ x: c.x0 / escala, y: c.y0 / escala, w: (c.x1 - c.x0) / escala, h: (c.y1 - c.y0) / escala })),
      tamanho, entrelinha: passo ? Math.min(2, Math.max(1, passo / tamanho)) : 1.2, alinhamento,
      confianca: Math.round(g.reduce((s, p) => s + p.conf, 0) / g.length),
    }
  }).sort((a, b) => a.y - b.y || a.x - b.x)
}

const palavrasDe = data => (data.words?.length ? data.words
  : (data.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => (p.lines || []).flatMap(l => l.words || []))))


const comCores = (blocos, canvas, escala) => blocos.map(b => {
  const c = amostrarCores(canvas, b, escala)
  return { ...b, cor: c.texto, corOriginal: c.textoOriginal, fundo: c.fundo, suave: c.variado, ocr: true, fonteId: 'montserrat', negrito: true, revisar: true }
})

// canvas: page rendered at DPI_OCR/72. lingua: 'pt' | 'es' | …
export async function ocrTesseract(canvas, lingua, onProgresso) {
  const escala = DPI_OCR / 72
  const w = await obterWorker(LINGUA_TESS[lingua] || 'eng', onProgresso)
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: true })
  return comCores(agruparPalavras(palavrasDe(data), escala), canvas, escala)
}

// OCR with Gemini: the page image goes to Google (only when you choose it).
export async function ocrGemini(canvas, larguraPt, alturaPt, cfg) {
  const escala = canvas.width / larguraPt
  // Up to ~1600px on the long side keeps the request light.
  const fator = Math.min(1, 1600 / Math.max(canvas.width, canvas.height))
  const c2 = document.createElement('canvas')
  c2.width = Math.round(canvas.width * fator); c2.height = Math.round(canvas.height * fator)
  c2.getContext('2d').drawImage(canvas, 0, 0, c2.width, c2.height)
  const base64 = c2.toDataURL('image/jpeg', 0.9).split(',')[1]
  const prompt = 'Leia TODO o texto visível nesta página (é uma página de PDF, pode ter cartas de jogo, caixas ou parágrafos). '
    + 'Agrupe por região: cada carta, caixa ou parágrafo vira UM item. Devolva só JSON: '
    + '{"itens":[{"texto":"...","caixa":[ymin,xmin,ymax,xmax],"alinhamento":"centro|esquerda|direita"}]} '
    + 'com a caixa em coordenadas normalizadas de 0 a 1000 cobrindo só as letras. Mantenha quebras de parágrafo com \\n. Não traduza.'
  const json = await geminiJson(cfg, [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }])
  const itens = Array.isArray(json?.itens) ? json.itens : []
  const blocos = itens.filter(i => i?.texto && Array.isArray(i.caixa) && i.caixa.length === 4).map(i => {
    const [ymin, xmin, ymax, xmax] = i.caixa.map(Number)
    const x = (xmin / 1000) * larguraPt, y = (ymin / 1000) * alturaPt
    const w = ((xmax - xmin) / 1000) * larguraPt, h = ((ymax - ymin) / 1000) * alturaPt
    const nLinhas = Math.max(1, String(i.texto).split('\n').length)
    return { texto: String(i.texto).trim(), x, y, w, h, tamanho: Math.max(5, (h / nLinhas) * 0.8), entrelinha: 1.2, alinhamento: ['centro', 'esquerda', 'direita'].includes(i.alinhamento) ? i.alinhamento : 'centro', confianca: null, viaGemini: true }
  })
  return comCores(blocos, canvas, escala)
}
