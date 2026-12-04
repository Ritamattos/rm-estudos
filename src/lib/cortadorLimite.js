// Cortador de silêncio › modo "Limite de tempo" (pensado para o DreamFace,
// que aceita no máximo 30 s por áudio).
//
// Regra de ouro: NUNCA cortar palavra. O áudio é dividido em trechos
// (voz, pausa, respiração, borda). Só se tira áudio de pausas, bordas e
// respirações; trechos de voz entram sempre inteiros. Antes de devolver,
// validarCortes() confere de novo que nenhum corte caiu dentro da voz.
//
// Funções puras sobre a análise de cortadorSilencio.analisar() e os canais
// (Float32Array): rodam no navegador ou no Node (testes).
import { detectar, segundosFinais } from './cortadorSilencio'

// dreamface: one-click mode (natural voice, ≤ 30 s, or split in parts).
export const LIMITE_PADRAO = { dreamface: false, limOn: false, limMax: 30, limAcel: 1.15, limPausa: 120, limResp: true }

const MARGEM_S = 0.3        // mira em 29,7 s quando o limite é 30 s
const RESP_CURTA_MS = 135   // respiração encurtada fica com ~120–150 ms
const RESP_MAX_REMOVER = 0.6 // no máximo 60% das respirações somem (as outras ficam)
const PAUSA_DIVISAO_MS = 150 // divisão só em pausas de pelo menos 150 ms
const SILENCIO_PARTE_MS = 100 // silêncio no começo/fim de cada parte

export const alvoDe = limMax => Math.max(1, limMax - MARGEM_S)

// ── Voz ou respiração? (periodicidade: vogal tem tom, respiração é ruído) ──
function fracaoVozeada(channels, sr, a, b) {
  const D = Math.max(1, Math.round(sr / 8000)), sr8 = sr / D
  const n = Math.floor((b - a) / D)
  if (n < 64) return 1
  const x = new Float32Array(n), C = channels.length
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let c = 0; c < C; c++) { const d = channels[c]; for (let k = 0; k < D; k++) s += d[a + i * D + k] || 0 }
    x[i] = s / (C * D)
  }
  const W = Math.round(sr8 * 0.03), passo = Math.round(sr8 * 0.01)
  const lag0 = Math.floor(sr8 / 400), lag1 = Math.ceil(sr8 / 75)
  let quadros = 0, vozeados = 0
  for (let o = 0; o + W + lag1 < n; o += passo) {
    let media = 0
    for (let i = 0; i < W + lag1; i++) media += x[o + i]
    media /= W + lag1
    let e0 = 0
    for (let i = 0; i < W; i++) { const v = x[o + i] - media; e0 += v * v }
    if (e0 < 1e-10) continue
    let melhor = 0
    for (let L = lag0; L <= lag1; L++) {
      let s = 0, e1 = 0
      for (let i = 0; i < W; i++) { const u = x[o + i] - media, v = x[o + i + L] - media; s += u * v; e1 += v * v }
      const r = s / Math.sqrt(e0 * e1 + 1e-12)
      if (r > melhor) melhor = r
    }
    quadros++
    if (melhor > 0.5) vozeados++
  }
  return quadros ? vozeados / quadros : 1
}

// ── Trechos ────────────────────────────────────────────────────────────────
// → { sons: [{tipo:'voz'|'resp', a, b}], vozes: [[a,b]], n, sr }
// Os sons ficam em ordem e sem sobreposição; o resto é pausa ou borda.
export function segmentar(an, channels, cfg, { resp = true } = {}) {
  const { db, hop, sr, n } = an, F = db.length, v = new Uint8Array(F)
  for (let f = 0; f < F; f++) v[f] = db[f] > cfg.thr ? 1 : 0
  // Same blip rule as detectar(): less than 30 ms of sound doesn't count.
  for (let i = 0; i < F;) { if (v[i]) { let j = i; while (j < F && v[j]) j++; if (j - i < 3) v.fill(0, i, j); i = j } else i++ }
  const runs = []
  for (let i = 0; i < F;) { if (v[i]) { let j = i; while (j < F && v[j]) j++; runs.push([i, j]); i = j } else i++ }

  // Typical loudness of speech: 90th percentile of the frames with sound.
  const altos = []
  for (let f = 0; f < F; f++) if (v[f]) altos.push(db[f])
  altos.sort((x, y) => x - y)
  const vozRef = altos.length ? altos[Math.floor(altos.length * 0.9)] : 0

  const sons = runs.map(([fa, fb], k) => {
    let tipo = 'voz'
    const dur = (fb - fa) * 10
    if (resp && dur >= 150 && dur <= 700) {
      let pico = -Infinity
      for (let f = fa; f < fb; f++) if (db[f] > pico) pico = db[f]
      const antes = k === 0 ? Infinity : fa - runs[k - 1][1]
      const depois = k === runs.length - 1 ? Infinity : runs[k + 1][0] - fb
      // Quieter than speech, isolated by pauses and with no pitch (noise).
      if (pico < vozRef - 8 && antes >= 6 && depois >= 6 && fracaoVozeada(channels, sr, fa * hop, Math.min(n, fb * hop)) <= 0.1) tipo = 'resp'
    }
    return { tipo, fa, fb }
  })

  // Protect soft word endings/beginnings: a voice stretch grows over the
  // quiet frames right next to it (down to thr − 10 dB, up to 150 ms) plus
  // 20 ms, never past the middle of the gap to the next sound.
  for (let k = 0; k < sons.length; k++) {
    const s = sons[k]
    if (s.tipo !== 'voz') continue
    const limEsq = k === 0 ? 0 : Math.ceil((sons[k - 1].fb + s.fa) / 2)
    const limDir = k === sons.length - 1 ? F : Math.floor((s.fb + sons[k + 1].fa) / 2)
    let a = s.fa, b = s.fb
    while (a > limEsq && s.fa - a < 15 && db[a - 1] > cfg.thr - 10) a--
    while (b < limDir && b - s.fb < 15 && db[b] > cfg.thr - 10) b++
    s.fa = Math.max(limEsq, a - 2)
    s.fb = Math.min(limDir, b + 2)
  }
  const out = sons.map(s => ({ tipo: s.tipo, a: Math.min(n, s.fa * hop), b: Math.min(n, s.fb * hop) })).filter(s => s.b > s.a)
  return { sons: out, vozes: out.filter(s => s.tipo === 'voz').map(s => [s.a, s.b]), n, sr }
}

// ── Plano: quanto de cada pausa/respiração fica ────────────────────────────
// p: { s (0..2: quanto comprimir as pausas), resp: 'cheia'|'curta', removidas: Set de índices }
// cfg: { min, pad, pausaMin } em ms.
function montar(seg, cfg, p) {
  const { sons, n, sr } = seg
  const ms = x => Math.round(x / 1000 * sr)
  const pausaMin = ms(cfg.pausaMin), pad = ms(cfg.pad), minS = ms(cfg.min)
  // Step 1 (normal cuts): a pause ≥ "silêncio mínimo" keeps 2 × respiro.
  const k1 = L => (L >= minS ? Math.min(L, 2 * pad) : L)
  const lacunas = []
  for (let i = 0; i <= sons.length; i++) {
    const a = i === 0 ? 0 : sons[i - 1].b, b = i === sons.length ? n : sons[i].a
    if (b > a) lacunas.push({ i, a, b, borda: i === 0 || i === sons.length, L: b - a })
  }
  const maxK1 = Math.max(pausaMin, ...lacunas.filter(l => !l.borda).map(l => k1(l.L)))
  // Long pauses shrink first and more; short ones keep their length; none
  // goes below "pausa mínima" (pauses already shorter stay as they are).
  const cap = p.s <= 1 ? maxK1 + (pausaMin - maxK1) * p.s : pausaMin
  const suave = p.s <= 1 ? 0.3 : 0.3 * (2 - p.s)
  const kPausa = L => {
    const K1 = k1(L)
    if (K1 <= pausaMin) return K1
    return Math.max(pausaMin, Math.round(K1 <= cap ? K1 : cap + (K1 - cap) * suave))
  }
  const borda = Math.min(pad, p.s > 0 ? ms(100) : pad)

  const keeps = [], vis = { cortes: [], resp: [] }
  let poupPausa = 0, poupResp = 0
  const add = (a, b) => { if (b > a) keeps.push([a, b]) }
  for (const l of lacunas) {
    let K
    if (l.borda) {
      K = Math.min(l.L, borda)
      if (l.i === 0) add(l.b - K, l.b); else add(l.a, l.a + K)
      if (l.i === 0 && l.L > K) vis.cortes.push([l.a, l.b - K])
      if (l.i !== 0 && l.L > K) vis.cortes.push([l.a + K, l.b])
    } else {
      K = Math.min(l.L, kPausa(l.L))
      const h = Math.floor(K / 2)
      add(l.a, l.a + h); add(l.b - (K - h), l.b)
      if (l.L > K) vis.cortes.push([l.a + h, l.b - (K - h)])
    }
    poupPausa += l.L - K
    l.K = K
  }
  sons.forEach((s, idx) => {
    if (s.tipo === 'voz') { add(s.a, s.b); return }
    const L = s.b - s.a
    let K = L
    if (p.removidas?.has(idx)) K = 0
    else if (p.resp === 'curta') K = Math.min(L, ms(RESP_CURTA_MS))
    const m = Math.floor((s.a + s.b) / 2)
    const ka = m - Math.floor(K / 2), kb = ka + K
    add(ka, kb)
    if (K < L) { vis.resp.push([s.a, s.b]); if (ka > s.a) vis.cortes.push([s.a, ka]); if (s.b > kb) vis.cortes.push([kb, s.b]) }
    poupResp += L - K
  })
  const juntos = validarCortes(keeps, seg.vozes)
  return { keeps: juntos, lacunas, total: juntos.reduce((t, [a, b]) => t + b - a, 0) / sr, poupPausa: poupPausa / sr, poupResp: poupResp / sr, vis }
}

// Golden rule, checked again at the end: a cut can never fall inside a
// voice stretch. A cut that does is moved to the nearest pause (the voice
// stretch is kept whole). Then touching parts are merged (no fade inside).
export function validarCortes(keeps, vozes) {
  const ks = keeps.map(k => [...k]).sort((x, y) => x[0] - y[0])
  for (const k of ks) {
    for (const [va, vb] of vozes) {
      if (k[0] > va && k[0] < vb) k[0] = va
      if (k[1] > va && k[1] < vb) k[1] = vb
    }
  }
  ks.sort((x, y) => x[0] - y[0])
  const out = []
  for (const k of ks) {
    const u = out[out.length - 1]
    if (u && k[0] <= u[1]) u[1] = Math.max(u[1], k[1])
    else out.push(k)
  }
  return out
}

// Every voice stretch is fully inside one kept part (test + final check).
export function semPalavraCortada(keeps, vozes) {
  return vozes.every(([va, vb]) => keeps.some(([a, b]) => a <= va && b >= vb))
}

// Smallest pause compression (0..2) that makes `cabe` true.
function menorS(seg, cfg, base, cabe) {
  if (cabe(montar(seg, cfg, { ...base, s: 0 }))) return 0
  if (!cabe(montar(seg, cfg, { ...base, s: 2 }))) return null
  let lo = 0, hi = 2
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (cabe(montar(seg, cfg, { ...base, s: m }))) hi = m; else lo = m }
  return hi
}

// Breath-handling levels, lightest first: full → shortened → removing
// some (longest first), never more than 60% of them.
function niveisResp(seg, usar) {
  if (!usar) return [{ resp: 'cheia' }]
  const idx = seg.sons.map((s, i) => (s.tipo === 'resp' ? i : -1)).filter(i => i >= 0)
  if (!idx.length) return [{ resp: 'cheia' }]
  const niveis = [{ resp: 'cheia' }, { resp: 'curta' }]
  const ordem = [...idx].sort((x, y) => (seg.sons[y].b - seg.sons[y].a) - (seg.sons[x].b - seg.sons[x].a))
  const max = Math.floor(idx.length * RESP_MAX_REMOVER)
  for (let k = 1; k <= max; k++) niveis.push({ resp: 'curta', removidas: new Set(ordem.slice(0, k)) })
  return niveis
}

const fmt = x => x.toFixed(1).replace('.', ',')

// ── Encaixar em 1 áudio ────────────────────────────────────────────────────
// S: config do cortador (thr, min, pad, speed, pitch, limMax, limAcel, limPausa, limResp)
export function encaixar(an, channels, S) {
  const alvo = alvoDe(S.limMax), sr = an.sr
  const v0 = S.speed >= 1 ? S.speed : 1
  const original = an.n / sr
  // Step 1: the normal cuts. If they already fit, nothing else changes.
  const det = detectar(an, S)
  const normal = segundosFinais(det.keeps, sr, S.speed)
  if (normal <= alvo) {
    return {
      modo: 'encaixe', ok: true, keeps: det.keeps, speed: S.speed, final: normal, original, alvo, nadaMudou: true,
      vis: { cortes: det.cuts, resp: [] },
      resumo: `Já cabe: ${fmt(normal)} s (limite ${fmt(S.limMax)} s). Nada foi mudado além dos cortes normais.`,
    }
  }
  const seg = segmentar(an, channels, S, { resp: S.limResp })
  const cfg = { min: S.min, pad: S.pad, pausaMin: S.limPausa }
  const cabe = r => r.total / v0 <= alvo
  // Steps 2–3: pauses first, then breaths; stop at the lightest level that fits.
  let plano = null
  for (const nivel of niveisResp(seg, S.limResp)) {
    const s = menorS(seg, cfg, nivel, cabe)
    if (s != null) { plano = montar(seg, cfg, { ...nivel, s }); break }
  }
  let speed = v0
  if (!plano) {
    // Step 4: the smallest speed-up that fits, with the most compact plan.
    const niveis = niveisResp(seg, S.limResp)
    plano = montar(seg, cfg, { ...niveis[niveis.length - 1], s: 2 })
    const precisa = plano.total / alvo
    const teto = Math.max(v0, S.limAcel)
    if (precisa > teto + 1e-9) {
      const falta = plano.total / teto - alvo
      return {
        modo: 'encaixe', ok: false, keeps: plano.keeps, speed: teto, final: plano.total / teto, original, alvo, vis: plano.vis,
        resumo: `Não dá para encaixar em ${fmt(S.limMax)} s sem ficar artificial. Faltam ${fmt(Math.max(0.1, falta))} s.`,
      }
    }
    speed = Math.max(v0, Math.ceil(precisa * 100) / 100)
  }
  const final = plano.total / speed
  const partes = [`${fmt(original)} s → ${fmt(final)} s`]
  if (plano.poupPausa > 0.05) partes.push(`pausas reduzidas: ${fmt(plano.poupPausa)} s`)
  if (plano.poupResp > 0.05) partes.push(`respirações encurtadas: ${fmt(plano.poupResp)} s`)
  partes.push(`velocidade ${speed.toFixed(2).replace('.', ',')}×`)
  return { modo: 'encaixe', ok: true, keeps: plano.keeps, speed, final, original, alvo, vis: plano.vis, resumo: partes.join(' · ') }
}

// ── Dividir em partes ──────────────────────────────────────────────────────
// Split points only in pauses of ≥ 150 ms (as kept), cut in the middle of
// the pause leaving ~100 ms of silence on each side. Prefers long pauses
// (end of sentence) near the ideal point, parts ≤ alvo and similar lengths.
function dividirPlano(plano, seg, sr, speed, alvo, nPartes) {
  // Output timeline of the plan: map each kept sample range in order.
  const keeps = plano.keeps
  const cum = [0]
  for (const [a, b] of keeps) cum.push(cum[cum.length - 1] + (b - a))
  const tOut = x => { // original sample → output samples (x must be in a keep or at an edge)
    for (let i = 0; i < keeps.length; i++) {
      const [a, b] = keeps[i]
      if (x <= a) return cum[i]
      if (x <= b) return cum[i] + (x - a)
    }
    return cum[cum.length - 1]
  }
  const total = cum[cum.length - 1]
  const minPausa = Math.round(PAUSA_DIVISAO_MS / 1000 * sr), silencio = Math.round(SILENCIO_PARTE_MS / 1000 * sr)
  const cands = []
  for (const l of plano.lacunas) {
    if (l.borda || l.K < minPausa) continue
    const h = Math.min(silencio, Math.floor(l.K / 2))
    const kh = Math.floor(l.K / 2)
    // In the original audio the kept pause is [l.a, l.a+kh] + [l.b-(K-kh), l.b].
    const fimA = l.a + h, iniB = l.b - h
    cands.push({ fimA, iniB, sA: tOut(fimA), sB: tOut(iniB), K: l.K, meio: Math.floor((l.a + l.b) / 2) })
  }
  const dur = x => x / sr / speed
  const ideal = total / nPartes
  const custo = (L, K) => {
    if (dur(L) > alvo) return Infinity
    const d = (L - ideal) / ideal
    return d * d * 4 - 0.6 * Math.min(K / sr, 1)
  }
  const m = cands.length
  // dp[k][j]: best cost of k parts where part k ends at candidate j.
  const dp = Array.from({ length: nPartes }, () => new Array(m).fill(Infinity))
  const de = Array.from({ length: nPartes }, () => new Array(m).fill(-1))
  for (let j = 0; j < m; j++) dp[1][j] = custo(cands[j].sA, cands[j].K)
  for (let k = 2; k < nPartes; k++) {
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < j; i++) {
        if (dp[k - 1][i] === Infinity) continue
        const c = dp[k - 1][i] + custo(cands[j].sA - cands[i].sB, cands[j].K)
        if (c < dp[k][j]) { dp[k][j] = c; de[k][j] = i }
      }
    }
  }
  let melhor = Infinity, fimJ = -1
  for (let j = 0; j < m; j++) {
    if (dp[nPartes - 1][j] === Infinity) continue
    const ult = total - cands[j].sB
    if (dur(ult) > alvo) continue
    const c = dp[nPartes - 1][j] + ((ult - ideal) / ideal) ** 2 * 4
    if (c < melhor) { melhor = c; fimJ = j }
  }
  if (fimJ < 0) return null
  const escolha = [fimJ]
  for (let k = nPartes - 1; k > 1; k--) escolha.unshift(de[k][escolha[0]])
  const cortes = escolha.map(j => cands[j])
  // Kept ranges of each part, in original samples.
  const partes = []
  let inicio = 0
  for (let p = 0; p <= cortes.length; p++) {
    const fim = p < cortes.length ? cortes[p].fimA : Infinity
    const ks = []
    for (const [a, b] of keeps) {
      const x = Math.max(a, inicio), y = Math.min(b, fim)
      if (y > x) ks.push([x, y])
    }
    partes.push(ks)
    if (p < cortes.length) inicio = cortes[p].iniB
  }
  return {
    partes: partes.map(ks => ({ keeps: ks, dur: ks.reduce((t, [a, b]) => t + b - a, 0) / sr / speed })),
    divisoes: cortes.map(c => c.meio),
  }
}

export function dividir(an, channels, S) {
  const alvo = alvoDe(S.limMax), sr = an.sr
  const speed = S.speed > 1 ? S.speed : 1
  const seg = segmentar(an, channels, S, { resp: S.limResp })
  const cfg = { min: S.min, pad: S.pad, pausaMin: S.limPausa }
  const niveis = niveisResp(seg, S.limResp).slice(0, 2) // pauses + shortened breaths (no removal)
  const maximo = montar(seg, cfg, { ...niveis[niveis.length - 1], s: 2 })
  const nMin = Math.max(2, Math.ceil(maximo.total / speed / alvo))
  // Fewest parts first; for that count, the lightest compression that allows
  // a valid split. If there's no valid pause, one more part (never cut a word).
  for (let nPartes = nMin; nPartes <= nMin + 12; nPartes++) {
    for (const nivel of niveis) {
      for (const s of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
        const plano = montar(seg, cfg, { ...nivel, s })
        if (plano.total / speed / nPartes > alvo) continue
        const r = dividirPlano(plano, seg, sr, speed, alvo, nPartes)
        if (!r) continue
        const ok = r.partes.every(p => p.dur <= alvo) && r.partes.every(p => semPalavraCortada(p.keeps, seg.vozes.filter(([va, vb]) => p.keeps.some(([a, b]) => va < b && vb > a))))
        if (!ok) continue
        const final = r.partes.reduce((t, p) => t + p.dur, 0)
        const extras = []
        if (plano.poupPausa > 0.05) extras.push(`pausas reduzidas: ${fmt(plano.poupPausa)} s`)
        if (plano.poupResp > 0.05) extras.push(`respirações encurtadas: ${fmt(plano.poupResp)} s`)
        if (speed !== 1) extras.push(`velocidade ${speed.toFixed(2).replace('.', ',')}×`)
        return {
          modo: 'partes', ok: true, speed, alvo, original: an.n / sr, final, partes: r.partes, divisoes: r.divisoes,
          keeps: plano.keeps, vis: plano.vis,
          resumo: `${fmt(an.n / sr)} s → ${nPartes} partes de até ${fmt(S.limMax)} s${extras.length ? ` · ${extras.join(' · ')}` : ''}`,
        }
      }
    }
  }
  return { modo: 'partes', ok: false, resumo: 'Não achei pausas para dividir sem cortar palavra. Tente baixar o limite do silêncio.', vis: { cortes: [], resp: [] }, partes: [], divisoes: [] }
}
