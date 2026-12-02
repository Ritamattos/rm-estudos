// Free translation only.
//   Chrome: the built-in Translator API (on-device model, no key; desktop
//           Chrome). LanguageDetector finds the source language.
//   Gemini: optional, with YOUR free key (Google AI Studio), kept only in this
//           browser's localStorage. Batches of numbered JSON keep the order;
//           rate limits wait and retry.
// Glossary terms ("não traduzir"), links and e-mails are protected with
// placeholders before translating and restored after. Blocks that are only
// numbers/symbols ("+2", "R$ 10") are not translated. Repeated texts are
// translated once.

export const IDIOMAS = [
  { id: 'pt', nome: 'Português (BR)', gemini: 'português do Brasil' },
  { id: 'es', nome: 'Espanhol', gemini: 'espanhol' },
  { id: 'en', nome: 'Inglês', gemini: 'inglês' },
  { id: 'fr', nome: 'Francês', gemini: 'francês' },
  { id: 'it', nome: 'Italiano', gemini: 'italiano' },
  { id: 'de', nome: 'Alemão', gemini: 'alemão' },
]
export const IDIOMA = Object.fromEntries(IDIOMAS.map(i => [i.id, i]))
export const MODELO_GEMINI_PADRAO = 'gemini-flash-latest'

export const precisaTraduzir = t => /\p{L}{2,}/u.test(String(t || ''))

// ── Proteção (glossário, links, e-mails) ────────────────────────────────────
const RE_LINK = /\b(?:https?:\/\/|www\.)[^\s<>"]+|[\w.+-]+@[\w-]+\.[\w.-]+/gi
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function proteger(texto, glossario = []) {
  const mapa = []
  let t = String(texto)
  const guardar = m => { mapa.push(m); return `⟦${mapa.length - 1}⟧` }
  t = t.replace(RE_LINK, guardar)
  for (const termo of [...glossario].filter(Boolean).sort((a, b) => b.length - a.length)) {
    t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escRe(termo)}(?![\\p{L}\\p{N}])`, 'giu'), guardar)
  }
  return { texto: t, mapa }
}
export function restaurar(texto, mapa) {
  let t = String(texto).replace(/⟦\s*(\d+)\s*⟧/g, (m, n) => mapa[Number(n)] ?? m)
  // A placeholder the translator dropped: put the term back at the end
  // rather than lose it.
  mapa.forEach(orig => { if (!t.includes(orig)) t = `${t} ${orig}` })
  return t
}

// ── Chrome (Translator API + LanguageDetector) ──────────────────────────────
export const temTradutorChrome = () => typeof self !== 'undefined' && 'Translator' in self
export const temDetectorChrome = () => typeof self !== 'undefined' && 'LanguageDetector' in self

export async function disponibilidadeChrome(origem, destino) {
  if (!temTradutorChrome()) return 'sem-api'
  try { return await self.Translator.availability({ sourceLanguage: origem, targetLanguage: destino }) } catch { return 'unavailable' }
}

// Chrome only lets a page download a translation model right after a click
// (a few seconds of "user activation"). Long PDFs take longer than that to
// read, so: the translator is created as early as possible (on the click,
// when the source language is known), kept for the session, and when Chrome
// still refuses, the error has code 'GESTO' so the screen can ask for one
// more click instead of showing Chrome's English message.
export class ErroGesto extends Error {
  constructor() { super('O Chrome precisa de um clique seu para baixar o modelo de tradução.'); this.code = 'GESTO' }
}
const tradutores = new Map() // "origem>destino" → Promise<Translator>
let ouvinteDownload = null

export function prepararTradutorChrome(origem, destino, onDownload) {
  if (onDownload) ouvinteDownload = onDownload
  const chave = `${origem}>${destino}`
  if (!tradutores.has(chave)) {
    const p = (async () => {
      const disp = await disponibilidadeChrome(origem, destino)
      if (disp === 'sem-api') throw new Error('Este navegador não tem o tradutor do Chrome. Use o Chrome atualizado no computador, ou a opção Gemini.')
      if (disp === 'unavailable') throw new Error(`O Chrome não traduz de ${IDIOMA[origem]?.nome} para ${IDIOMA[destino]?.nome}. Tente a opção Gemini.`)
      try {
        return await self.Translator.create({
          sourceLanguage: origem, targetLanguage: destino,
          monitor(m) { m.addEventListener('downloadprogress', e => ouvinteDownload?.(e.loaded)) },
        })
      } catch (e) {
        if (e?.name === 'NotAllowedError' || /user gesture|user activation/i.test(e?.message || '')) throw new ErroGesto()
        throw new Error(`O tradutor do Chrome falhou: ${e?.message || e}`)
      }
    })()
    tradutores.set(chave, p)
    p.catch(() => tradutores.delete(chave)) // a failed try can be retried
  }
  return tradutores.get(chave)
}

async function tradutorChrome(origem, destino, onDownload) {
  return prepararTradutorChrome(origem, destino, onDownload)
}

export function liberarTradutores() {
  for (const p of tradutores.values()) p.then(t => t.destroy?.()).catch(() => {})
  tradutores.clear()
}

// Source language: Chrome's detector, else a small word list.
const PALAVRAS = {
  pt: ['de', 'que', 'não', 'você', 'para', 'com', 'uma', 'os', 'as', 'é', 'mais', 'seu', 'sua', 'quem', 'ção'],
  es: ['de', 'que', 'el', 'la', 'los', 'las', 'tu', 'una', 'para', 'con', 'es', 'más', 'quién', 'ción', 'y'],
  en: ['the', 'you', 'and', 'to', 'of', 'your', 'is', 'who', 'with', 'for', 'what', 'a', 'in', 'this'],
  fr: ['le', 'la', 'les', 'de', 'des', 'et', 'vous', 'tu', 'est', 'qui', 'pour', 'une', 'avec', 'ton'],
  it: ['il', 'la', 'di', 'che', 'e', 'tu', 'per', 'con', 'una', 'chi', 'sei', 'del', 'gli', 'tuo'],
  de: ['der', 'die', 'das', 'und', 'du', 'ist', 'nicht', 'mit', 'wer', 'ein', 'eine', 'dein', 'zu', 'sie'],
}
function detectarPorPalavras(texto) {
  const ps = String(texto).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)
  let melhor = null, pts = 0
  for (const [id, lista] of Object.entries(PALAVRAS)) {
    const set = new Set(lista)
    let n = ps.filter(p => set.has(p)).length
    if (id === 'pt') n += (texto.match(/ção|ões|ã|õ/g) || []).length
    if (id === 'es') n += (texto.match(/ñ|ción|¿|¡/g) || []).length
    if (id === 'de') n += (texto.match(/ß|ü|ö|ä/g) || []).length * 0.5
    if (n > pts) { pts = n; melhor = id }
  }
  return melhor
}

export async function detectarIdioma(texto) {
  const amostra = String(texto).slice(0, 3000)
  if (temDetectorChrome()) {
    try {
      const det = await self.LanguageDetector.create()
      const res = await det.detect(amostra)
      const id = res?.[0]?.detectedLanguage?.slice(0, 2)
      if (id && IDIOMA[id] && res[0].confidence > 0.4) return { id, via: 'Chrome' }
    } catch { /* fall back below */ }
  }
  const id = detectarPorPalavras(amostra)
  return id ? { id, via: 'palavras' } : null
}

// ── Gemini (opcional) ───────────────────────────────────────────────────────
const espera = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('cancelado', 'AbortError')) }, { once: true })
})

// cfg: { chave, modelo, signal, onEspera }
export async function geminiJson(cfg, parts) {
  if (!cfg?.chave) throw new Error('Cole a sua chave do Gemini para usar esta opção.')
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.modelo || MODELO_GEMINI_PADRAO)}:generateContent`
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const r = await fetch(url, {
      method: 'POST', signal: cfg.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.chave },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
    })
    if (r.ok) {
      const j = await r.json()
      const texto = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || ''
      try { return JSON.parse(texto) } catch { throw new Error('O Gemini devolveu uma resposta fora do formato. Tente de novo.') }
    }
    const err = await r.json().catch(() => ({}))
    const msg = err?.error?.message || `HTTP ${r.status}`
    if (r.status === 400 && /api key/i.test(msg)) throw new Error('Chave do Gemini inválida. Confira a chave no Google AI Studio.')
    if (r.status === 403) throw new Error('A chave do Gemini não tem permissão para este modelo.')
    if (r.status === 404) throw new Error(`O modelo "${cfg.modelo}" não existe. Use ${MODELO_GEMINI_PADRAO}.`)
    if (r.status === 429 || r.status >= 500) {
      const det = (err?.error?.details || []).find(d => d.retryDelay)
      const seg = det ? Math.ceil(parseFloat(det.retryDelay)) : Math.min(60, 10 * 2 ** tentativa)
      cfg.onEspera?.(seg, r.status === 429 ? 'Limite do plano gratuito do Gemini' : 'Gemini instável')
      await espera(seg * 1000, cfg.signal)
      continue
    }
    throw new Error(`Gemini: ${msg}`)
  }
  throw new Error('O Gemini continuou recusando por limite. Espere alguns minutos e tente de novo.')
}

function lotes(itens, maxItens = 40, maxChars = 7000) {
  const out = []; let atual = [], chars = 0
  for (const it of itens) {
    if (atual.length && (atual.length >= maxItens || chars + it.length > maxChars)) { out.push(atual); atual = []; chars = 0 }
    atual.push(it); chars += it.length
  }
  if (atual.length) out.push(atual)
  return out
}

// ── Traduzir uma lista de textos ────────────────────────────────────────────
// opts: { motor: 'chrome'|'gemini', origem, destino, contexto, glossario,
//         gemini: { chave, modelo }, signal, onProgresso(feitos, total, msg), onDownload(frac) }
// → Map texto original → tradução (texts that don't need it map to themselves)
export async function traduzirTextos(textos, opts) {
  const { motor, origem, destino, contexto = '', glossario = [], signal, onProgresso } = opts
  const unicos = [...new Set(textos.map(t => String(t).trim()).filter(Boolean))]
  const resultado = new Map()
  const fila = []
  for (const t of unicos) {
    if (!precisaTraduzir(t) || origem === destino) resultado.set(t, t)
    else fila.push(t)
  }
  let feitos = 0
  const total = fila.length
  onProgresso?.(0, total)

  if (motor === 'gemini') {
    const cfg = { ...opts.gemini, signal, onEspera: (s, motivo) => onProgresso?.(feitos, total, `${motivo}: aguardando ${s} s para tentar de novo…`) }
    for (const lote of lotes(fila)) {
      if (signal?.aborted) throw new DOMException('cancelado', 'AbortError')
      const prot = lote.map(t => proteger(t, glossario))
      const entrada = Object.fromEntries(prot.map((p, i) => [String(i + 1), p.texto]))
      const lingua = IDIOMA[destino]?.gemini
      const prompt = [
        `Você é um tradutor profissional e revisor nativo de ${lingua}. Traduza cada valor do JSON abaixo ${origem ? `de ${IDIOMA[origem]?.gemini} ` : ''}para ${lingua}.`,
        'Os textos vêm de um mesmo documento visual (cartas, material impresso), na ordem em que aparecem: use o conjunto para entender o contexto.',
        `O resultado deve soar como se tivesse sido escrito originalmente em ${lingua}. Não traduza palavra por palavra: reescreva a frase quando for preciso para ficar correta e natural, mantendo o mesmo sentido e o mesmo tom.`,
        'Revise a gramática de cada frase: concordância de gênero e número, pronomes, tempos verbais e regência. Ex.: em inglês "they/them/their" muitas vezes se refere a UMA pessoa ("the next player… ask them") — aí use o singular (em português: "pergunte a ele", "pergunte a essa pessoa"), nunca "eles".',
        'Se o original tiver erro de digitação (ex.: "Thenext"), traduza o sentido pretendido.',
        contexto ? `Contexto e tom pedidos: ${contexto}.` : '',
        glossario.length ? `Nunca traduza estes termos: ${glossario.join(', ')}.` : '',
        'Regras: mantenha exatamente os marcadores ⟦n⟧; mantenha números, preços, emojis e símbolos; mantenha as quebras de linha (\\n); mantenha as aspas e a pontuação equivalentes; o texto traduzido precisa caber no mesmo espaço, então prefira formas curtas (títulos e textos de cartas continuam curtos).',
        'Responda só com JSON com as MESMAS chaves e os valores traduzidos.',
        JSON.stringify(entrada),
      ].filter(Boolean).join('\n')
      const json = await geminiJson(cfg, [{ text: prompt }])
      lote.forEach((t, i) => {
        const v = json?.[String(i + 1)]
        resultado.set(t, typeof v === 'string' && v.trim() ? restaurar(v.trim(), prot[i].mapa) : t)
      })
      feitos += lote.length
      onProgresso?.(feitos, total)
    }
    return resultado
  }

  // Chrome Translator: one block at a time, paragraph by paragraph.
  // The translator is kept for the session (freed by liberarTradutores).
  const tr = await tradutorChrome(origem, destino, opts.onDownload)
  for (const t of fila) {
    if (signal?.aborted) throw new DOMException('cancelado', 'AbortError')
    const partes = []
    for (const par of t.split('\n')) {
      if (!precisaTraduzir(par)) { partes.push(par); continue }
      const p = proteger(par, glossario)
      partes.push(restaurar(await tr.translate(p.texto), p.mapa))
    }
    resultado.set(t, partes.join('\n'))
    feitos++
    onProgresso?.(feitos, total)
  }
  return resultado
}
