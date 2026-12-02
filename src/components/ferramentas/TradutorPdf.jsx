// Ferramentas › Tradutor de PDF. Translates a whole PDF keeping the layout:
// real text (pdf.js) or text in images (OCR), covered and rewritten in the
// same place (pdf-lib). Everything runs in the browser and nothing is saved
// (no Supabase, no Storage): send, translate, edit, download, done.
// Heavy libraries load only here (dynamic imports in lib/tradutorPdf).
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import {
  Upload, FileText, Languages, X, Download, ChevronLeft, ChevronRight, ZoomIn, ZoomOut,
  KeyRound, AlertTriangle, ScanText, ChevronDown, RefreshCw,
} from 'lucide-react'
import { abrirPdf, renderizar, blocosDeTexto } from '../../lib/tradutorPdf/pdf'
import { pdfSemTexto, criarRemendo, faixaLivre } from '../../lib/tradutorPdf/limpo'
import { ocrTesseract, ocrGemini, encerrarOcr, DPI_OCR } from '../../lib/tradutorPdf/ocr'
import { IDIOMAS, IDIOMA, traduzirTextos, detectarIdioma, disponibilidadeChrome, prepararTradutorChrome, liberarTradutores, MODELO_GEMINI_PADRAO } from '../../lib/tradutorPdf/traducao'
import { garantirFontes, fontePronta, faltamGlifos } from '../../lib/tradutorPdf/fontes'
import { ajustar } from '../../lib/tradutorPdf/layout'
import { exportarPdf, caixaTexto, limiteLinhas } from '../../lib/tradutorPdf/exportar'
import Previa from './tradutor/Previa'
import EditorBloco from './tradutor/EditorBloco'
import s from './tradutor/Tradutor.module.css'

const CFG_KEY = 'rm-tradutor-pdf'
const CHAVE_KEY = 'rm-tradutor-gemini-chave'
const CFG_PADRAO = { origem: 'auto', destino: 'es', motor: 'chrome', modelo: MODELO_GEMINI_PADRAO, contexto: '', glossario: '', achatar: false, margem: 1.5, ocrGemini: false }
const ler = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v } catch { return d } }
const lerCfg = () => { try { return { ...CFG_PADRAO, ...JSON.parse(ler(CFG_KEY, '{}')) } } catch { return { ...CFG_PADRAO } } }

// "1-3, 5" → [0,1,2,4]; empty → all pages.
export function paginasDoIntervalo(txt, total) {
  const t = String(txt || '').trim()
  if (!t) return Array.from({ length: total }, (_, i) => i)
  const set = new Set()
  for (const parte of t.split(/[,;\s]+/).filter(Boolean)) {
    const m = parte.match(/^(\d+)(?:-(\d+))?$/)
    if (!m) throw new Error(`Intervalo inválido: “${parte}”. Use, por exemplo, 1-3, 5.`)
    const a = Number(m[1]), b = Number(m[2] || m[1])
    for (let p = Math.min(a, b); p <= Math.max(a, b); p++) if (p >= 1 && p <= total) set.add(p - 1)
  }
  if (!set.size) throw new Error(`Nenhuma página dentro de 1–${total}.`)
  return [...set].sort((x, y) => x - y)
}

const ehCancelamento = e => e?.name === 'AbortError' || /cancel/i.test(e?.message || '')

// ALL-CAPS original → ALL-CAPS translation (translators return "Reto" for
// "DESAFIO").
export function manterCaixa(orig, trad, lingua) {
  const letras = String(orig).replace(/[^\p{L}]/gu, '')
  return letras.length > 1 && letras === letras.toLocaleUpperCase() && letras !== letras.toLocaleLowerCase()
    ? String(trad).toLocaleUpperCase(lingua) : trad
}

// Waits for a promise but gives up as soon as the user cancels (an OCR job
// of a terminated worker never settles on its own).
export const comAbort = (promessa, signal) => new Promise((res, rej) => {
  if (signal?.aborted) return rej(new DOMException('cancelado', 'AbortError'))
  signal?.addEventListener('abort', () => rej(new DOMException('cancelado', 'AbortError')), { once: true })
  promessa.then(res, rej)
})

// Free height around a block (text is centered on it): the nearest blocks
// above and below in the same column limit how tall the translation gets.
export function alturaLivre(b, pagina) {
  if (!pagina) return b.h
  let cima = b.y - pagina.altura * 0.02, baixo = pagina.altura * 0.98 - (b.y + b.h)
  for (const o of pagina.blocos) {
    if (o.id === b.id || o.x + o.w <= b.x || o.x >= b.x + b.w) continue
    if (o.y + o.h <= b.y) cima = Math.min(cima, b.y - (o.y + o.h) - 2)
    else if (o.y >= b.y + b.h) baixo = Math.min(baixo, o.y - (b.y + b.h) - 2)
  }
  return Math.max(b.h, b.h + 2 * Math.max(0, Math.min(cima, baixo)))
}

// Free width around a one-line block: page margins and the blocks beside it
// (same vertical band) limit how far a longer translation may grow.
export function larguraLivre(b, pagina) {
  if (!pagina) return null
  const W = pagina.largura
  let esq = W * 0.04, dir = W * 0.96
  for (const o of pagina.blocos) {
    if (o.id === b.id || o.y + o.h <= b.y || o.y >= b.y + b.h) continue
    if (o.x + o.w <= b.x) esq = Math.max(esq, o.x + o.w + 4)
    else if (o.x >= b.x + b.w) dir = Math.min(dir, o.x - 4)
  }
  const cx = b.x + b.w / 2
  if (b.alinhamento === 'centro') return Math.max(b.w, 2 * Math.min(cx - esq, dir - cx))
  if (b.alinhamento === 'direita') return Math.max(b.w, b.x + b.w - esq)
  return Math.max(b.w, dir - b.x)
}

export default function TradutorPdf() {
  const [cfg, setCfg] = useState(lerCfg)
  const [chave, setChave] = useState(() => ler(CHAVE_KEY, ''))
  const [arquivo, setArquivo] = useState(null) // { nome, bytes, paginas }
  const [pdf, setPdf] = useState(null)
  const [paginas, setPaginas] = useState([]) // per page index: { indice, largura, altura, view, rotacao, tipo, status, erro, blocos }
  const [intervalo, setIntervalo] = useState('')
  const [exec, setExec] = useState(null) // { fase, feitos, total, msg }
  const [erro, setErro] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [origemDetectada, setOrigemDetectada] = useState(null)
  const [chromeDisp, setChromeDisp] = useState(null)
  const [download, setDownload] = useState(null) // model download 0..1
  const [atual, setAtual] = useState(0)
  const [zoomManual, setZoomManual] = useState(null)
  const [larguraArea, setLarguraArea] = useState(900)
  const [selecionado, setSelecionado] = useState(null)
  const [baixado, setBaixado] = useState(false)
  const [arrastando, setArrastando] = useState(false)
  const [versaoFontes, setVersaoFontes] = useState(0)
  const [mostrarGemini, setMostrarGemini] = useState(false)
  const [pendenteGesto, setPendenteGesto] = useState(null) // { ids, lingua }: Chrome wants a click to download the model
  const ctrlRef = useRef(null)
  const limpoRef = useRef(null) // Promise<pdf.js doc without text | null>
  const paginasRef = useRef(paginas)
  const inputRef = useRef(null)
  paginasRef.current = paginas

  useEffect(() => { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)) } catch { /* storage unavailable */ } }, [cfg])
  const setC = patch => setCfg(p => ({ ...p, ...patch }))
  const glossario = useMemo(() => cfg.glossario.split(/[\n,]+/).map(t => t.trim()).filter(Boolean), [cfg.glossario])
  const origemEfetiva = cfg.origem === 'auto' ? origemDetectada?.id || null : cfg.origem

  const blocosTodos = useMemo(() => paginas.flatMap(p => p?.blocos || []), [paginas])
  const temTraducao = blocosTodos.some(b => b.traducao != null)
  const ocrPendentes = blocosTodos.filter(b => b.ocr && b.revisar)

  // Free everything when leaving the tool.
  useEffect(() => () => { ctrlRef.current?.abort(); encerrarOcr(); liberarTradutores() }, [])
  useEffect(() => () => { pdf?.destroy?.() }, [pdf])
  // Closing/reloading with an undownloaded translation: the browser asks.
  useEffect(() => {
    if (!temTraducao || baixado) return
    const h = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [temTraducao, baixado])

  // Chrome translator availability for the chosen pair.
  useEffect(() => {
    if (cfg.motor !== 'chrome') return
    let vivo = true
    disponibilidadeChrome(origemEfetiva || 'en', cfg.destino).then(d => { if (vivo) setChromeDisp(d) })
    return () => { vivo = false }
  }, [cfg.motor, origemEfetiva, cfg.destino, !!exec]) // re-checked after a translation (model downloaded)

  // Preview width (auto zoom): measured as soon as the area appears.
  const observador = useRef(null)
  const areaRef = useCallback(node => {
    observador.current?.disconnect()
    if (!node) return
    setLarguraArea(node.clientWidth)
    observador.current = new ResizeObserver(([e]) => setLarguraArea(e.contentRect.width))
    observador.current.observe(node)
  }, [])

  // Fonts used by the blocks (+ Noto Sans fallback), loaded on demand.
  const chaveFontes = useMemo(() => {
    const set = new Set(['notosans|0', 'notosans|1'])
    for (const b of blocosTodos) set.add(`${b.fonteId}|${b.negrito ? 1 : 0}`)
    return [...set].sort().join(',')
  }, [blocosTodos])
  useEffect(() => {
    if (!blocosTodos.length) return
    garantirFontes(chaveFontes.split(',').map(k => { const [id, n] = k.split('|'); return [id, n === '1'] }))
      .then(() => setVersaoFontes(v => v + 1))
      .catch(e => setErro(`Não foi possível carregar as fontes (${e.message}).`))
  }, [chaveFontes]) // eslint-disable-line react-hooks/exhaustive-deps

  // Layout of each translated block (same computation the PDF uses).
  const paginaDe = useMemo(() => new Map(paginas.map(p => [p.indice, p])), [paginas])
  const derivados = useMemo(() => {
    const m = new Map()
    for (const b of blocosTodos) {
      if (b.traducao == null || b.manter) continue
      let fe = b.fonteId
      let f = fontePronta(fe, b.negrito)
      if (!f) continue
      if (faltamGlifos(f, b.traducao)) { fe = 'notosans'; f = fontePronta('notosans', b.negrito) }
      if (!f) continue
      const nLinhas = b.ocr ? 2 : (b.nLinhas || 1)
      const larguraMax = nLinhas === 1 ? larguraLivre(b, paginaDe.get(b.pagina)) : null
      const cx = caixaTexto({ ...b, nLinhas, larguraMax })
      const entrelinha = b.entrelinha || 1.2
      const layout = ajustar(f, b.traducao, {
        largura: cx.w, altura: b.ocr ? Math.min(b.h * 1.5, alturaLivre(b, paginaDe.get(b.pagina))) : b.h,
        tamanho: b.tamanho, tamanhoUser: b.tamanhoUser, entrelinha,
        limite: limiteLinhas(b, cx, entrelinha), // stays on its own background
      })
      m.set(b.id, { bloco: { fonteEfetiva: fe, nLinhas, larguraMax }, layout })    }
    return m
  }, [blocosTodos, versaoFontes]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Arquivo ─────────────────────────────────────────────────────────────────
  async function escolher(file) {
    if (!file) return
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { setErro('Escolha um arquivo PDF.'); return }
    if (temTraducao && !baixado && !confirm('A tradução atual ainda não foi baixada e será descartada. Continuar?')) return
    descartar()
    setErro(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const doc = await abrirPdf(bytes)
      setPdf(doc)
      // Copy without text, in the background: shows what is behind each
      // letter so only the letters are erased (no rectangle patches).
      limpoRef.current = pdfSemTexto(bytes).then(b => (b ? abrirPdf(b) : null)).catch(() => null)
      setArquivo({ nome: file.name, bytes, paginas: doc.numPages })
      // Sizes of every page for the preview (no text read yet).
      const infos = []
      for (let i = 0; i < doc.numPages; i++) {
        const pg = await doc.getPage(i + 1)
        const vp = pg.getViewport({ scale: 1 })
        infos.push({ indice: i, largura: vp.width, altura: vp.height, view: pg.view, rotacao: pg.rotate || 0, tipo: null, status: 'fila', blocos: [] })
      }
      setPaginas(infos)
      setAtual(0)
    } catch (e) {
      setErro(e.message || 'Não foi possível abrir o PDF.')
    }
  }

  function descartar() {
    ctrlRef.current?.abort()
    limpoRef.current?.then(d => d?.destroy?.()).catch(() => {})
    limpoRef.current = null
    setPdf(null); setArquivo(null); setPaginas([]); setSelecionado(null); setExec(null)
    setBaixado(false); setOrigemDetectada(null); setAviso(null); setDownload(null)
  }

  // ── Tradução ────────────────────────────────────────────────────────────────
  const opcoesTraducao = (origem, signal) => ({
    motor: cfg.motor, origem, destino: cfg.destino, contexto: cfg.contexto, glossario, signal,
    gemini: { chave, modelo: cfg.modelo || MODELO_GEMINI_PADRAO },
    onDownload: f => setDownload(f),
    onProgresso: (feitos, total, msg) => setExec(x => ({ ...(x || {}), fase: 'traduzindo', feitos, total, msg: msg || `Traduzindo ${feitos} de ${total} textos…` })),
  })

  // Applies translations to the given blocks (by id) in the current state.
  async function aplicarTraducao(ids, origem, signal) {
    const alvo = paginasRef.current.flatMap(p => p?.blocos || []).filter(b => ids.has(b.id))
    if (!alvo.length) return
    const mapa = await traduzirTextos(alvo.map(b => b.texto), opcoesTraducao(origem, signal))
    setPaginas(prev => prev.map(p => (!p?.blocos?.some(b => ids.has(b.id)) ? p : {
      ...p,
      status: 'pronta',
      blocos: p.blocos.map(b => {
        if (!ids.has(b.id)) return b
        const traducao = manterCaixa(b.texto, mapa.get(b.texto.trim()) ?? b.texto, cfg.destino)
        // Same as the original ("+2", a link): leave it untouched, no cover.
        const igual = traducao.trim() === b.texto.trim()
        return { ...b, traducao, revisar: false, manter: igual || b.manter }
      }),
    })))
  }

  function onEsperaGemini(seg, motivo) { setExec(x => ({ ...(x || {}), msg: `${motivo}: aguardando ${seg} s…` })) }

  async function lerPagina(i, signal, linguaOcr) {
    const pg = await pdf.getPage(i + 1)
    const vp = pg.getViewport({ scale: 1 })
    const base = { indice: i, largura: vp.width, altura: vp.height, view: pg.view, rotacao: pg.rotate || 0 }
    const ESC = 3 // colors + letter patches of the preview (sharp on a zoomed screen)
    const { canvas } = await renderizar(pg, ESC, signal)
    let blocos = await blocosDeTexto(pg, canvas, ESC)
    // Letter patches for the preview (the download makes them again in high
    // resolution). Blocks without one keep the rectangle cover.
    const limpo = blocos.length ? await limpoRef.current : null
    if (limpo) {
      try {
        const { canvas: cl } = await renderizar(await limpo.getPage(i + 1), ESC, signal)
        blocos = blocos.map(b => {
          const r = criarRemendo(canvas, cl, b, ESC)
          const livre = faixaLivre(cl, b, ESC)
          return r ? { ...b, livre, remendo: { url: r.canvas.toDataURL('image/png'), x: r.x, y: r.y, w: r.w, h: r.h } } : { ...b, livre }
        })
        cl.width = 0
      } catch (e) { if (signal?.aborted) throw e }
    }
    canvas.width = 0
    let tipo = 'texto', lingua = linguaOcr
    if (!blocos.length) {
      tipo = 'ocr'
      setExec(x => ({ ...x, msg: `Página ${i + 1}: sem texto real, lendo com OCR…` }))
      const { canvas: c3 } = await renderizar(pg, DPI_OCR / 72, signal)
      const prog = (st, p) => setExec(x => ({ ...x, msg: `Página ${i + 1} · OCR: ${st === 'recognizing text' ? `lendo ${Math.round((p || 0) * 100)}%` : 'preparando o leitor (1ª vez baixa o modelo de idioma)…'}` }))
      if (cfg.ocrGemini && chave) {
        blocos = await ocrGemini(c3, vp.width, vp.height, { chave, modelo: cfg.modelo, signal, onEspera: onEsperaGemini })
      } else if (lingua) {
        blocos = await comAbort(ocrTesseract(c3, lingua, prog), signal)
      } else {
        // Unknown language: read in English, detect, re-read if needed.
        blocos = await comAbort(ocrTesseract(c3, 'en', prog), signal)
        const det = await detectarIdioma(blocos.map(b => b.texto).join('\n'))
        lingua = det?.id || 'en'
        if (cfg.origem === 'auto' && det) setOrigemDetectada(det)
        if (lingua !== 'en') blocos = await comAbort(ocrTesseract(c3, lingua, prog), signal)
      }
      c3.width = 0
    }
    return {
      ...base, tipo, lingua,
      status: !blocos.length ? 'vazia' : tipo === 'ocr' ? 'revisar' : 'lida',
      blocos: blocos.map((b, j) => ({
        ...b, id: `${i}-${j}`, pagina: i, margem: cfg.margem, dx: 0, dy: 0,
        traducao: null, tamanhoUser: null, manter: false, revisar: !!b.ocr,
      })),
    }
  }

  async function traduzir() {
    if (!arquivo || exec) return
    let indices
    try { indices = paginasDoIntervalo(intervalo, arquivo.paginas) } catch (e) { setErro(e.message); return }
    if (cfg.motor === 'gemini' && !chave) { setErro('Cole a sua chave do Gemini ou escolha o tradutor do Chrome.'); return }
    // Still inside the click: with a known source language, ask Chrome for
    // the model right now (later, after reading many pages, Chrome refuses
    // to download it without a fresh click).
    if (cfg.motor === 'chrome' && cfg.origem !== 'auto' && cfg.origem !== cfg.destino) {
      prepararTradutorChrome(cfg.origem, cfg.destino, setDownload).catch(() => {})
    }
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setErro(null); setAviso(null); setBaixado(false); setSelecionado(null); setPendenteGesto(null)
    let lingua = cfg.origem === 'auto' ? null : cfg.origem
    try {
      // 1) Read every page (text or OCR). A failure in one page doesn't stop the others.
      for (const [k, i] of indices.entries()) {
        if (ctrl.signal.aborted) throw new DOMException('cancelado', 'AbortError')
        setExec({ fase: 'lendo', feitos: k, total: indices.length, msg: `Lendo a página ${i + 1}…` })
        setPaginas(prev => prev.map(p => (p.indice === i ? { ...p, status: 'lendo', erro: null } : p)))
        try {
          const info = await lerPagina(i, ctrl.signal, lingua || origemDetectada?.id)
          if (info.lingua && !lingua && cfg.origem === 'auto') lingua = info.lingua
          setPaginas(prev => prev.map(p => (p.indice === i ? info : p)))
          paginasRef.current = paginasRef.current.map(p => (p.indice === i ? info : p))
        } catch (e) {
          if (ehCancelamento(e) || ctrl.signal.aborted) throw e
          setPaginas(prev => prev.map(p => (p.indice === i ? { ...p, status: 'erro', erro: e.message || String(e) } : p)))
        }
      }
      setExec({ fase: 'lendo', feitos: indices.length, total: indices.length, msg: 'Páginas lidas.' })

      // 2) Source language.
      const doTexto = paginasRef.current.flatMap(p => (indices.includes(p.indice) ? p.blocos.filter(b => !b.ocr) : []))
      if (cfg.origem === 'auto') {
        const det = doTexto.length ? await detectarIdioma(doTexto.map(b => b.texto).join('\n')) : origemDetectada
        if (det) { setOrigemDetectada(det); lingua = det.id }
      }
      if (!lingua && doTexto.length) throw new Error('Não deu para descobrir o idioma do PDF. Escolha a origem manualmente.')

      // 3) Translate the real-text blocks now; OCR blocks wait for review.
      let faltaClique = false
      if (doTexto.length) {
        try { await aplicarTraducao(new Set(doTexto.map(b => b.id)), lingua, ctrl.signal) } catch (e) {
          if (e?.code !== 'GESTO') throw e
          // Chrome wants a fresh click to download the model: keep the work
          // and show a button for it (nothing read is lost).
          setPendenteGesto({ ids: doTexto.map(b => b.id), lingua })
          faltaClique = true
        }
      }
      const pend = paginasRef.current.flatMap(p => p.blocos.filter(b => b.ocr && b.revisar)).length
      setAviso(faltaClique
        ? `As páginas foram lidas. Para traduzir, o Chrome precisa baixar o modelo de ${IDIOMA[lingua]?.nome} → ${IDIOMA[cfg.destino]?.nome}, e ele só deixa fazer isso logo depois de um clique: toque em “Baixar o modelo e traduzir”.`
        : pend ? `${pend} bloco(s) foram lidos por OCR: confira o texto lido (blocos marcados “OCR”) e toque em “Traduzir agora”.` : null)
      const primeira = paginasRef.current.find(p => indices.includes(p.indice) && p.blocos.length)
      if (primeira) setAtual(primeira.indice)
    } catch (e) {
      if (ehCancelamento(e) || ctrl.signal.aborted) setAviso('Tradução cancelada. O que já foi lido e traduzido continua na tela.')
      else setErro(e.message || String(e))
    } finally {
      setExec(null); setDownload(null)
      setPaginas(prev => prev.map(p => (p.status === 'lendo' ? { ...p, status: 'fila' } : p)))
    }
  }

  async function traduzirOcr() {
    if (exec) return
    const ids = new Set(paginasRef.current.flatMap(p => p.blocos.filter(b => b.ocr && b.revisar && !b.manter).map(b => b.id)))
    if (await rodarTraducao(ids)) setAviso(null)
  }
  async function retraduzir(id) { await rodarTraducao(new Set([id])) }

  async function rodarTraducao(idsPedidos, linguaForcada = null) {
    // Blocks still waiting for the Chrome click go along with this translation.
    const ids = new Set([...idsPedidos, ...(pendenteGesto?.ids || [])])
    if (!ids.size) return
    if (cfg.motor === 'gemini' && !chave) { setErro('Cole a sua chave do Gemini ou escolha o tradutor do Chrome.'); return }
    const lingua = linguaForcada || origemEfetiva || paginasRef.current.find(p => p.lingua)?.lingua
    if (!lingua) { setErro('Escolha o idioma de origem.'); return }
    // Called right from a click: ask Chrome for the model before any wait.
    if (cfg.motor === 'chrome' && lingua !== cfg.destino) prepararTradutorChrome(lingua, cfg.destino, setDownload).catch(() => {})
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setErro(null); setBaixado(false); setPendenteGesto(null)
    setExec({ fase: 'traduzindo', feitos: 0, total: ids.size, msg: 'Traduzindo…' })
    try { await aplicarTraducao(ids, lingua, ctrl.signal); return true } catch (e) {
      if (e?.code === 'GESTO') {
        setPendenteGesto({ ids: [...ids], lingua })
        setAviso('O Chrome não deixou baixar o modelo agora. Toque em “Baixar o modelo e traduzir”.')
      } else if (!ehCancelamento(e)) setErro(e.message || String(e))
      return false
    } finally { setExec(null); setDownload(null) }
  }

  // The extra click Chrome asks for to download the model.
  function continuarComClique() {
    const p = pendenteGesto
    if (!p) return
    setAviso(null)
    rodarTraducao(new Set(p.ids), p.lingua)
  }

  function cancelar() {
    ctrlRef.current?.abort()
    encerrarOcr() // stops a running OCR right away
  }

  const mudarBloco = useCallback((id, patch) => {
    setBaixado(false)
    setPaginas(prev => prev.map(p => (!p.blocos.some(b => b.id === id) ? p : { ...p, blocos: p.blocos.map(b => (b.id === id ? { ...b, ...patch } : b)) })))
  }, [])

  // ── Baixar ──────────────────────────────────────────────────────────────────
  async function baixar() {
    if (!pdf || exec) return
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setErro(null)
    setExec({ fase: 'gerando', feitos: 0, total: arquivo.paginas, msg: 'Montando o PDF traduzido…' })
    try {
      const paginasExp = paginas.filter(p => p.blocos.length).map(p => ({
        indice: p.indice, view: p.view, rotacao: p.rotacao,
        blocos: p.blocos.map(b => { const d = derivados.get(b.id); return d ? { ...b, ...d.bloco, layout: d.layout } : { ...b, layout: null } }),
      }))
      const out = await exportarPdf({
        bytes: arquivo.bytes, paginas: paginasExp, achatar: cfg.achatar, pdfjsDoc: pdf, signal: ctrl.signal,
        pdfLimpo: await (limpoRef.current || Promise.resolve(null)),
        onProgresso: (n, t) => setExec(x => ({ ...x, feitos: n, total: t, msg: `Montando a página ${n} de ${t}…` })),
      })
      const nome = `${arquivo.nome.replace(/\.pdf$/i, '')}-${cfg.destino}.pdf`
      const url = URL.createObjectURL(new Blob([out], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url; a.download = nome
      document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setBaixado(true)
    } catch (e) {
      if (!ehCancelamento(e)) setErro(`Não foi possível gerar o PDF: ${e.message || e}`)
    } finally { setExec(null) }
  }

  // ── Tela ────────────────────────────────────────────────────────────────────
  const pagina = paginas[atual]
  const empilhado = larguraArea < 760
  const zoomAuto = pagina ? Math.max(0.3, Math.min(1.6, (empilhado ? larguraArea - 8 : (larguraArea - 40) / 2) / pagina.largura)) : 1
  const zoom = zoomManual ?? zoomAuto
  const blocoSel = blocosTodos.find(b => b.id === selecionado)
  const prog = exec ? Math.round(((exec.feitos || 0) / Math.max(1, exec.total || 1)) * 100) : 0

  const statusChrome = cfg.motor !== 'chrome' ? null
    : chromeDisp === 'sem-api' ? { nivel: 'erro', txt: 'Este navegador não tem o tradutor do Chrome. Ele funciona no Google Chrome atualizado do computador. Aqui, use a opção Gemini.' }
      : chromeDisp === 'unavailable' ? { nivel: 'erro', txt: `O Chrome não traduz ${origemEfetiva ? `de ${IDIOMA[origemEfetiva]?.nome} ` : ''}para ${IDIOMA[cfg.destino]?.nome}. Tente a opção Gemini.` }
        : chromeDisp === 'downloadable' || chromeDisp === 'downloading' ? { nivel: 'info', txt: 'Na primeira tradução deste par de idiomas o Chrome baixa o modelo (uma vez só; depois funciona sem internet).' }
          : chromeDisp === 'available' ? { nivel: 'ok', txt: 'Tradutor do Chrome pronto, direto no computador.' } : null

  return (
    <div className={s.wrap}>
      <p className={s.privacidade}>Tudo roda no seu navegador e nada é salvo: nem no Supabase, nem no Storage. Ao sair desta tela, o PDF e a tradução são descartados.</p>

      {!arquivo ? (
        <div
          className={`${s.soltar} ${arrastando ? s.soltarOn : ''}`} role="button" tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
          onDragOver={e => { e.preventDefault(); setArrastando(true) }} onDragLeave={() => setArrastando(false)}
          onDrop={e => { e.preventDefault(); setArrastando(false); escolher(e.dataTransfer.files[0]) }}
        >
          <FileText size={34} />
          <strong>Solte o PDF aqui</strong>
          <span>ou clique para escolher · PDFs do Canva, Word e Docs (texto real) ou com texto em imagem (OCR)</span>
        </div>
      ) : (
        <div className={s.arquivo}>
          <FileText size={18} />
          <span className={s.arquivoNome}>{arquivo.nome}</span>
          <span className={s.muted}>{arquivo.paginas} página(s)</span>
          <button type="button" className={s.btnSm} onClick={() => inputRef.current?.click()} disabled={!!exec}><Upload size={13} /> Trocar PDF</button>
          <button type="button" className={s.btnSm} onClick={() => { if (!temTraducao || baixado || confirm('Descartar este PDF e a tradução?')) descartar() }} disabled={!!exec}><X size={13} /> Fechar</button>
        </div>
      )}
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={e => { escolher(e.target.files[0]); e.target.value = '' }} />

      <section className={s.config}>
        <label className={s.campo}><span>Idioma de origem</span>
          <select value={cfg.origem} onChange={e => setC({ origem: e.target.value })}>
            <option value="auto">Detectar automaticamente{origemDetectada ? ` (${IDIOMA[origemDetectada.id]?.nome})` : ''}</option>
            {IDIOMAS.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </select>
        </label>
        <label className={s.campo}><span>Traduzir para</span>
          <select value={cfg.destino} onChange={e => setC({ destino: e.target.value })}>
            {IDIOMAS.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </select>
        </label>
        <label className={s.campo}><span>Páginas · opcional</span>
          <input value={intervalo} onChange={e => setIntervalo(e.target.value)} placeholder={arquivo ? `todas (1–${arquivo.paginas}) ou ex.: 1-3, 5` : 'todas'} />
        </label>
        <div className={s.campo}><span>Tradutor</span>
          <span className={s.segmentado} role="radiogroup">
            <button type="button" role="radio" aria-checked={cfg.motor === 'chrome'} onClick={() => setC({ motor: 'chrome' })} title="Grátis, roda no computador, sem chave">Chrome · grátis</button>
            <button type="button" role="radio" aria-checked={cfg.motor === 'gemini'} onClick={() => { setC({ motor: 'gemini' }); setMostrarGemini(true) }} title="Melhor qualidade, com a sua chave gratuita">Gemini · melhor</button>
          </span>
        </div>
        <label className={`${s.campo} ${s.largo}`}><span>Contexto e tom · opcional{cfg.motor === 'chrome' ? ' (usado pelo Gemini)' : ''}</span>
          <input value={cfg.contexto} onChange={e => setC({ contexto: e.target.value })} placeholder="Ex.: jogo de cartas para casais, tom divertido, português do Brasil natural" />
        </label>
        <label className={`${s.campo} ${s.largo}`}><span>Não traduzir (glossário) · separe por vírgula ou linha</span>
          <input value={cfg.glossario} onChange={e => setC({ glossario: e.target.value })} placeholder="Ex.: Daring Deck, Kiwify" />
        </label>
        <label className={s.campo}><span>Margem da cobertura: {cfg.margem} pt</span>
          <input type="range" min="0" max="8" step="0.5" value={cfg.margem} onChange={e => setC({ margem: Number(e.target.value) })} />
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={cfg.achatar} onChange={e => setC({ achatar: e.target.checked })} />
          <span>Achatar páginas <small>(vira imagem: o texto original some de vez, mas deixa de ser selecionável e os links da página se perdem)</small></span>
        </label>
      </section>

      <details className={s.gemini} open={mostrarGemini || cfg.motor === 'gemini'} onToggle={e => setMostrarGemini(e.currentTarget.open)}>
        <summary><KeyRound size={14} /> Gemini (opcional) {chave ? '· chave salva neste navegador' : ''} <ChevronDown size={14} /></summary>
        <div className={s.config}>
          <label className={`${s.campo} ${s.largo}`}><span>Sua chave gratuita do Google AI Studio</span>
            <input type="password" autoComplete="off" value={chave} placeholder="Cole aqui (fica só neste navegador)"
              onChange={e => { setChave(e.target.value.trim()); try { localStorage.setItem(CHAVE_KEY, e.target.value.trim()) } catch { /* storage unavailable */ } }} />
          </label>
          <label className={s.campo}><span>Modelo</span><input value={cfg.modelo} onChange={e => setC({ modelo: e.target.value })} placeholder={MODELO_GEMINI_PADRAO} /></label>
          <label className={s.check}><input type="checkbox" checked={cfg.ocrGemini} disabled={!chave} onChange={e => setC({ ocrGemini: e.target.checked })} /> <span>OCR com Gemini (melhor qualidade nas páginas com texto em imagem)</span></label>
          {chave && <button type="button" className={s.btnLink} onClick={() => { setChave(''); try { localStorage.removeItem(CHAVE_KEY) } catch { /* storage unavailable */ } }}>Esquecer a chave</button>}
        </div>
        <p className={s.muted}>A chave fica só no localStorage deste navegador: nunca vai para o código nem para o Supabase. Com o Gemini, o texto (e, no OCR com Gemini, a imagem da página) é enviado ao Google. No plano gratuito, o Google pode usar esse conteúdo para treinar modelos.</p>
      </details>

      {statusChrome && <p className={`${s.status} ${s[`status_${statusChrome.nivel}`]}`}>{statusChrome.txt}</p>}

      <div className={s.acoes}>
        {!exec ? (
          <button type="button" className={s.btnPrim} onClick={traduzir} disabled={!arquivo}><Languages size={16} /> {temTraducao ? 'Traduzir de novo' : 'Traduzir'}</button>
        ) : (
          <button type="button" className={s.btnPerigo} onClick={cancelar}><X size={15} /> Cancelar</button>
        )}
        {pendenteGesto && !exec && (
          <button type="button" className={s.btnPrim} onClick={continuarComClique}><Download size={15} /> Baixar o modelo e traduzir</button>
        )}
        {ocrPendentes.length > 0 && !exec && (
          <button type="button" className={s.btnPrim} onClick={traduzirOcr}><ScanText size={15} /> Traduzir agora ({ocrPendentes.length} do OCR)</button>
        )}
        {temTraducao && !exec && (
          <button type="button" className={s.btnBaixar} onClick={baixar}><Download size={15} /> Baixar PDF traduzido</button>
        )}
      </div>

      {exec && (
        <div className={s.progresso} aria-live="polite">
          <div className={s.barra}><span style={{ width: `${prog}%` }} /></div>
          <span>{exec.msg}{download != null && download < 1 ? ` · baixando o modelo do Chrome ${Math.round(download * 100)}%` : ''}</span>
        </div>
      )}
      {erro && <p className={`${s.status} ${s.status_erro}`}><AlertTriangle size={14} /> {erro}</p>}
      {aviso && <p className={`${s.status} ${s.status_info}`}>{aviso}</p>}
      {temTraducao && !baixado && !exec && <p className={s.naoBaixado}>Tradução ainda não baixada: ela é descartada ao sair desta tela.</p>}

      {arquivo && pdf && pagina && (
        <section className={s.area} ref={areaRef}>
          <div className={s.barraPagina}>
            <button type="button" className={s.iconBtn} onClick={() => { setAtual(a => Math.max(0, a - 1)); setSelecionado(null) }} disabled={atual === 0} aria-label="Página anterior"><ChevronLeft size={16} /></button>
            <select value={atual} onChange={e => { setAtual(Number(e.target.value)); setSelecionado(null) }} aria-label="Página">
              {paginas.map(p => <option key={p.indice} value={p.indice}>Página {p.indice + 1} de {paginas.length}{p.tipo === 'ocr' ? ' · OCR' : ''}{p.status === 'erro' ? ' · erro' : p.status === 'revisar' ? ' · revisar' : p.status === 'pronta' ? ' · traduzida' : ''}</option>)}
            </select>
            <button type="button" className={s.iconBtn} onClick={() => { setAtual(a => Math.min(paginas.length - 1, a + 1)); setSelecionado(null) }} disabled={atual >= paginas.length - 1} aria-label="Próxima página"><ChevronRight size={16} /></button>
            <span className={s.zoom}>
              <button type="button" className={s.iconBtn} onClick={() => setZoomManual(Math.max(0.3, +(zoom - 0.15).toFixed(2)))} aria-label="Diminuir zoom"><ZoomOut size={16} /></button>
              <button type="button" className={s.btnLink} onClick={() => setZoomManual(null)} title="Ajustar à tela">{Math.round(zoom * 100)}%</button>
              <button type="button" className={s.iconBtn} onClick={() => setZoomManual(Math.min(4, +(zoom + 0.15).toFixed(2)))} aria-label="Aumentar zoom"><ZoomIn size={16} /></button>
            </span>
          </div>
          {pagina.status === 'erro' && <p className={`${s.status} ${s.status_erro}`}>Página {pagina.indice + 1}: {pagina.erro} <button type="button" className={s.btnLink} onClick={() => { setIntervalo(String(pagina.indice + 1)) }}><RefreshCw size={12} /> tentar só esta página</button></p>}
          {pagina.status === 'vazia' && <p className={s.muted}>Nenhum texto encontrado nesta página.</p>}
          {pagina.rotacao % 360 !== 0 && pagina.blocos.length > 0 && <p className={s.muted}>Página girada: ela vai como imagem no PDF final para o texto sair no lugar certo.</p>}
          <Previa pdf={pdf} pagina={pagina} derivados={derivados} zoom={zoom} selecionado={selecionado} onSelecionar={setSelecionado} />
          {blocoSel && (
            <EditorBloco bloco={blocoSel} derivado={derivados.get(blocoSel.id)} onMudar={mudarBloco}
              onFechar={() => setSelecionado(null)} onRetraduzir={retraduzir} traduzindo={!!exec} />
          )}
        </section>
      )}
    </div>
  )
}
