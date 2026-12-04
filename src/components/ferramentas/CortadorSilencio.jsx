// Ferramentas › Cortador de silêncio. Ported from the reference page
// (cortador-silencio-referencia.html): the algorithms live in
// lib/cortadorSilencio.js and the heavy part (cut + speed + WAV) runs in a
// Web Worker. Everything stays in the browser: nothing is uploaded.
import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Upload, Play, Square, Download, Wand2, AudioLines, Timer, Scissors, CheckCircle2, AlertTriangle, Sparkles, ChevronDown } from 'lucide-react'
import {
  PREDEFINICOES, CONFIG_PADRAO, analisar, detectar, limiteAuto, segundosFinais,
} from '../../lib/cortadorSilencio'
import { criarProcessador } from '../../lib/cortadorSilencioProcessador'
import { LIMITE_PADRAO, encaixar, dividir } from '../../lib/cortadorLimite'
import styles from './CortadorSilencio.module.css'

const STORAGE_KEY = 'rm-cortador-silencio'
const VELOCIDADES = [0.8, 1, 1.15, 1.25, 1.5, 2]
const PRESET_LABEL = { natural: 'Natural', vsl: 'Narração / VSL', agressivo: 'Agressivo' }

const num = (x, d = 1) => x.toFixed(d).replace('.', ',')
const PADRAO = { ...CONFIG_PADRAO, ...LIMITE_PADRAO }
// DreamFace: up to 30 s, natural voice (speed-up ≤ 1,15×, pauses ≥ 120 ms).
const LIMITE_PADRAO_DF = { limMax: 30, limAcel: 1.15, limPausa: 120, limResp: true }
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')},${Math.floor(t * 10 % 10)}`

function lerConfig() {
  try {
    const salvo = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    const c = { ...PADRAO }
    for (const k of Object.keys(PADRAO)) if (typeof salvo[k] === typeof PADRAO[k]) c[k] = salvo[k]
    return c
  } catch {
    return { ...PADRAO }
  }
}

const cssVar = (nome, fallback) => getComputedStyle(document.documentElement).getPropertyValue(nome).trim() || fallback

// DreamFace mode: the fine settings stay folded (the mode already picks them).
function Ajustes({ recolher, children }) {
  if (!recolher) return children
  return (
    <details className={styles.avancado}>
      <summary>Ajustes avançados <ChevronDown size={14} /></summary>
      <div className={styles.avancadoCorpo}>{children}</div>
    </details>
  )
}

export default function CortadorSilencio() {
  const [S, setS] = useState(lerConfig)
  const [arquivo, setArquivo] = useState(null) // { nome, duracao }
  const [an, setAn] = useState(null) // analysis of the loaded audio
  const [status, setStatus] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [tocando, setTocando] = useState(null) // 'orig' | 'res' | null
  const [arrastando, setArrastando] = useState(false)
  const [temaTick, setTemaTick] = useState(0)

  const bufRef = useRef(null) // AudioBuffer
  const ctxRef = useRef(null)
  const procRef = useRef(null)
  const playRef = useRef(null) // { node, which, t0, keeps, speed }
  const canvasRef = useRef(null)
  const figRef = useRef(null)
  const fileRef = useRef(null)
  const patRef = useRef(null) // { cor, pattern }

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)) } catch { /* storage unavailable */ }
  }, [S])

  const det = useMemo(() => (an ? detectar(an, S) : null), [an, S.thr, S.min, S.pad]) // eslint-disable-line react-hooks/exhaustive-deps

  // "Limite de tempo": result of "Encaixar em 1 áudio" or "Dividir em partes".
  // Any change in the audio or in the settings makes it stale → cleared.
  const [lim, setLim] = useState(null)
  useEffect(() => { setLim(null) }, [an, S.thr, S.min, S.pad, S.speed, S.limOn, S.limMax, S.limAcel, S.limPausa, S.limResp, S.dreamface])
  const limAtivo = S.limOn && lim
  // In DreamFace mode a split result takes over the main buttons.
  const emPartes = !!(S.dreamface && limAtivo && lim.modo === 'partes' && lim.ok)
  // What "Ouvir resultado" and "Baixar WAV" use: the fitted plan when there
  // is one (always with the voice pitch kept), else the normal cuts.
  const efetivo = limAtivo && lim.modo === 'encaixe' && lim.ok
    ? { keeps: lim.keeps, speed: lim.speed, pitch: true }
    : det ? { keeps: det.keeps, speed: S.speed, pitch: S.pitch } : null

  function ac() {
    if (!ctxRef.current) ctxRef.current = new (window.AudioContext || window.webkitAudioContext)()
    if (ctxRef.current.state === 'suspended') ctxRef.current.resume().catch(() => {})
    return ctxRef.current
  }
  const proc = () => (procRef.current ||= criarProcessador())

  // ── Desenho da onda ───────────────────────────────────────────────────────
  const draw = useCallback(() => {
    const cv = canvasRef.current
    if (!cv) return
    const W = cv.clientWidth, H = cv.clientHeight, r = window.devicePixelRatio || 1
    if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r) }
    const g = cv.getContext('2d')
    g.setTransform(r, 0, 0, r, 0, 0)
    g.clearRect(0, 0, W, H)
    if (!an || !det) return
    const claro = document.documentElement.dataset.theme === 'light'
    const ink = cssVar('--text', '#f0eeff'), mute = cssVar('--text3', '#5a546e')
    const acc = claro ? cssVar('--accent-strong', '#7c3aed') : cssVar('--accent-light', '#a78bfa')
    const hatch = cssVar('--bg4', '#22222f')
    if (!patRef.current || patRef.current.cor !== hatch) {
      const p = document.createElement('canvas'); p.width = p.height = 8
      const q = p.getContext('2d'); q.strokeStyle = hatch; q.lineWidth = 2; q.beginPath()
      q.moveTo(-2, 10); q.lineTo(10, -2); q.moveTo(6, 10); q.lineTo(10, 6); q.moveTo(-2, 2); q.lineTo(2, -2); q.stroke()
      patRef.current = { cor: hatch, pattern: g.createPattern(p, 'repeat') }
    }
    // With a limit plan: its cuts, the shortened breaths and the split points.
    const cuts = limAtivo ? [...lim.vis.cortes].sort((x, y) => x[0] - y[0]) : det.cuts
    const n = an.n, RH = 22, h = H - RH, mid = h / 2, X = s => s / n * W, B = an.mn.length
    if (limAtivo) {
      g.fillStyle = cssVar('--tc-orange', '#ea580c')
      g.globalAlpha = 0.28
      for (const [a, b] of lim.vis.resp) g.fillRect(X(a), 0, Math.max(2, X(b) - X(a)), h)
      g.globalAlpha = 1
    }
    g.fillStyle = patRef.current.pattern
    for (const [a, b] of cuts) g.fillRect(X(a), 0, Math.max(1, X(b) - X(a)), h)
    let ci = 0
    for (let px = 0; px < W; px++) {
      const b0 = Math.floor(px / W * B), b1 = Math.max(b0 + 1, Math.floor((px + 1) / W * B))
      let lo = 0, hi = 0
      for (let b = b0; b < b1 && b < B; b++) { if (an.mn[b] < lo) lo = an.mn[b]; if (an.mx[b] > hi) hi = an.mx[b] }
      const s = (px + 0.5) / W * n
      while (ci < cuts.length && cuts[ci][1] < s) ci++
      const cut = ci < cuts.length && cuts[ci][0] <= s
      g.fillStyle = cut ? mute : ink
      const y0 = mid - hi * mid * 0.95, y1 = mid - lo * mid * 0.95
      g.fillRect(px, y0, 1, Math.max(1, y1 - y0))
    }
    // Silence threshold (dashed).
    const amp = Math.pow(10, S.thr / 20) * mid * 0.95 * 1.41
    g.strokeStyle = acc; g.setLineDash([5, 4]); g.lineWidth = 1; g.beginPath()
    g.moveTo(0, mid - amp); g.lineTo(W, mid - amp); g.moveTo(0, mid + amp); g.lineTo(W, mid + amp); g.stroke(); g.setLineDash([])
    // Split points: numbered vertical lines (Parte 1, Parte 2…).
    if (limAtivo && lim.modo === 'partes' && lim.ok) {
      g.font = '600 11px Inter, system-ui, sans-serif'; g.textBaseline = 'top'
      const etiqueta = (x, txt) => {
        const w = g.measureText(txt).width + 8, x0 = Math.min(Math.max(0, x + 3), W - w)
        g.fillStyle = acc; g.fillRect(x0, 3, w, 16)
        g.fillStyle = '#fff'; g.fillText(txt, x0 + 4, 5)
      }
      etiqueta(0, 'Parte 1')
      lim.divisoes.forEach((d, i) => {
        g.fillStyle = acc; g.fillRect(X(d) - 1, 0, 2, h)
        etiqueta(X(d), `Parte ${i + 2}`)
      })
    }
    // Time ruler.
    g.fillStyle = mute; g.fillRect(0, h, W, 1)
    g.font = '11px Inter, system-ui, sans-serif'; g.textBaseline = 'top'
    const dur = n / an.sr, st = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(x => x / dur * W >= 70) || 1200
    for (let t = 0; t <= dur; t += st) {
      const x = t / dur * W
      g.fillRect(x, h, 1, 5)
      if (x < W - 30) g.fillText(t < 60 ? `${num(t, st < 1 ? 1 : 0)}s` : fmt(t).slice(0, -2), x + 3, h + 6)
    }
    // Playback line.
    const pl = playRef.current
    if (pl && ctxRef.current) {
      const el = ctxRef.current.currentTime - pl.t0
      let s
      if (pl.which === 'orig') s = el * an.sr
      else {
        let rem = el * pl.speed * an.sr
        s = n
        for (const [a, b] of pl.keeps) { if (rem <= b - a) { s = a + rem; break } rem -= b - a }
      }
      g.fillStyle = acc
      g.fillRect(Math.min(W - 2, X(s)), 0, 2, h)
    }
  }, [an, det, S.thr, temaTick, lim, S.limOn]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw() }, [draw])

  useEffect(() => {
    const ro = new ResizeObserver(() => draw())
    if (figRef.current) ro.observe(figRef.current)
    return () => ro.disconnect()
  }, [draw])

  // Theme or accent changed: redraw with the new colors.
  useEffect(() => {
    const mo = new MutationObserver(() => setTemaTick(t => t + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] })
    return () => mo.disconnect()
  }, [])

  // Leaving the tool: stop the sound and free the worker / audio context.
  useEffect(() => () => {
    try { playRef.current?.node.stop() } catch { /* already stopped */ }
    playRef.current = null
    procRef.current?.encerrar()
    ctxRef.current?.close?.().catch(() => {})
  }, [])

  // ── Arquivo ───────────────────────────────────────────────────────────────
  async function carregar(f) {
    if (!f) return
    parar()
    setOcupado(true)
    setStatus(`Lendo ${f.name}…`)
    try {
      const buf = await ac().decodeAudioData(await f.arrayBuffer())
      await new Promise(r => setTimeout(r, 30))
      const channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c))
      const analise = analisar(channels, buf.sampleRate)
      bufRef.current = buf
      proc().carregar(channels, buf.sampleRate)
      setArquivo({ nome: f.name, duracao: buf.length / buf.sampleRate })
      setAn(analise)
      // Automatic cut: the threshold is measured from this audio.
      if (S.autoThr) set({ thr: limiteAuto(analise) })
      setStatus('')
    } catch {
      setStatus('Não consegui ler esse arquivo. Tente MP3, WAV, M4A, OGG ou MP4.')
    } finally {
      setOcupado(false)
    }
  }

  // ── Reprodução ────────────────────────────────────────────────────────────
  function parar() {
    const pl = playRef.current
    playRef.current = null
    if (pl) { try { pl.node.stop() } catch { /* already stopped */ } }
    setTocando(null)
    draw()
  }

  // which: 'orig' | 'res' | 'p0', 'p1'… (parts of "Dividir em partes").
  // alvo: { keeps, speed, pitch } to play (the result or one part).
  async function ouvir(which, alvo = efetivo) {
    if (!an || ocupado) return
    const estava = playRef.current?.which
    parar()
    if (estava === which) return
    const c = ac()
    let buf = bufRef.current
    if (which !== 'orig') {
      if (!alvo.keeps.length) { setStatus('Nada ficou acima do limite. Baixe o limite do silêncio.'); return }
      setOcupado(true)
      setStatus('Processando…')
      try {
        const X = await proc().ouvir(alvo.keeps, alvo.speed, alvo.pitch)
        buf = c.createBuffer(X.length, X[0].length, an.sr)
        X.forEach((x, i) => buf.copyToChannel(x, i))
        setStatus('')
      } catch {
        setStatus('Não foi possível processar este áudio.')
        return
      } finally {
        setOcupado(false)
      }
    }
    const node = c.createBufferSource()
    node.buffer = buf
    node.connect(c.destination)
    node.start()
    playRef.current = { node, which, t0: c.currentTime, keeps: alvo?.keeps || [], speed: alvo?.speed || 1 }
    node.onended = () => { if (playRef.current?.node === node) parar() }
    setTocando(which)
    const loop = () => { if (playRef.current?.node === node) { draw(); requestAnimationFrame(loop) } }
    loop()
  }

  const nomeBase = () => arquivo.nome.replace(/\.[^.]+$/, '') || 'audio'
  function salvarArquivo(w, nome) {
    const url = URL.createObjectURL(new Blob([w], { type: 'audio/wav' }))
    const a = document.createElement('a')
    a.href = url
    a.download = nome
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  async function baixar(alvo = efetivo, nome = `${nomeBase()}_cortado.wav`) {
    if (!an || ocupado) return
    if (!alvo.keeps.length) { setStatus('Nada ficou acima do limite. Baixe o limite do silêncio.'); return }
    setOcupado(true)
    setStatus('Processando…')
    try {
      salvarArquivo(await proc().wav(alvo.keeps, alvo.speed, alvo.pitch, S.mono), nome)
      setStatus('Download iniciado.')
    } catch {
      setStatus('Não foi possível gerar o arquivo.')
    } finally {
      setOcupado(false)
    }
  }

  const alvoParte = p => ({ keeps: p.keeps, speed: lim.speed, pitch: true })
  async function baixarTodas() {
    if (!an || ocupado || !lim?.partes?.length) return
    parar()
    setOcupado(true)
    try {
      for (const [i, p] of lim.partes.entries()) {
        setStatus(`Processando parte ${i + 1} de ${lim.partes.length}…`)
        salvarArquivo(await proc().wav(p.keeps, lim.speed, true, S.mono), `${nomeBase()}_parte${i + 1}.wav`)
        await new Promise(r => setTimeout(r, 400)) // browsers drop downloads fired too close together
      }
      setStatus(`${lim.partes.length} downloads iniciados.`)
    } catch {
      setStatus('Não foi possível gerar os arquivos.')
    } finally {
      setOcupado(false)
    }
  }

  // ── Limite de tempo ───────────────────────────────────────────────────────
  // modo: 'encaixe' | 'partes' | 'dreamface' (fit in one; if it can't stay
  // natural, split in parts automatically).
  async function rodarLimite(modo) {
    if (!an || ocupado) return
    parar()
    setOcupado(true)
    setStatus('Processando…')
    await new Promise(r => setTimeout(r, 30)) // let "Processando…" paint
    try {
      const buf = bufRef.current
      const channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c))
      if (modo === 'dreamface') {
        const r = encaixar(an, channels, S)
        const d = r.ok ? null : dividir(an, channels, S)
        setLim(d?.ok
          ? { ...d, aviso: `Não coube em 1 áudio sem ficar artificial (${(r.resumo.match(/Faltam [\d,]+ s/) || ['faltou tempo'])[0].toLowerCase()}), então dividi em ${d.partes.length} partes, cortando sempre numa pausa.` }
          : r)
      } else {
        setLim(modo === 'encaixe' ? encaixar(an, channels, S) : dividir(an, channels, S))
      }
      setStatus('')
    } catch {
      falhaAutoRef.current = true
      setStatus('Não foi possível calcular. Tente de novo.')
    } finally {
      setOcupado(false)
    }
  }

  // DreamFace mode: every new audio (or change in the settings) is fitted
  // automatically. A failure doesn't retry in a loop.
  const falhaAutoRef = useRef(false)
  useEffect(() => { falhaAutoRef.current = false }, [an, S.dreamface])
  useEffect(() => {
    if (S.dreamface && an && !lim && !ocupado && !falhaAutoRef.current) rodarLimite('dreamface')
  }, [S.dreamface, an, lim, ocupado]) // eslint-disable-line react-hooks/exhaustive-deps

  function alternarDreamface() {
    if (S.dreamface) set({ dreamface: false })
    else set({ dreamface: true, limOn: true, ...LIMITE_PADRAO_DF })
  }

  // ── Controles ─────────────────────────────────────────────────────────────
  const set = patch => setS(prev => ({ ...prev, ...patch }))
  // With the automatic threshold on, a preset only sets the minimum silence
  // and the breathing room; the threshold keeps following the audio.
  const presetAtivo = Object.keys(PREDEFINICOES).find(p => {
    const v = PREDEFINICOES[p]
    return v.min === S.min && v.pad === S.pad && (S.autoThr || v.thr === S.thr)
  })
  function aplicarPreset(p) {
    const v = PREDEFINICOES[p]
    set(S.autoThr ? { min: v.min, pad: v.pad } : v)
  }

  function auto() {
    if (!an) { set({ autoThr: true }); return }
    const thr = limiteAuto(an)
    set({ thr, autoThr: true })
    setStatus(`Limite ajustado para ${thr} dB (medido neste áudio).`)
  }

  // Cuts between words (not the silence at the very start or end).
  const pausasNoMeio = det ? det.cuts.filter(([a, b]) => a > 0 && b < an.n).length : null
  const original = arquivo?.duracao ?? 0
  const final = efetivo ? segundosFinais(efetivo.keeps, an.sr, efetivo.speed) : 0
  const diff = original - final

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <div className={styles.fileInfo}>
          {arquivo ? (
            <><span className={styles.fname}>{arquivo.nome}</span> <span className={styles.note}>· {fmt(arquivo.duracao)}</span></>
          ) : (
            <span className={styles.note}>Nenhum áudio carregado</span>
          )}
        </div>
        <span className={styles.barBtns}>
          <button type="button" aria-pressed={S.dreamface} className={`${styles.dfBtn} ${S.dreamface ? styles.dfOn : ''}`} onClick={alternarDreamface}
            title="Para o DreamFace: deixa o áudio natural e com até 30 s (ou divide em partes)">
            <Sparkles size={15} /> DreamFace {S.dreamface ? '· ligado' : '(até 30 s)'}
          </button>
          <button type="button" className={styles.btn} onClick={() => fileRef.current?.click()} disabled={ocupado}>
            <Upload size={15} /> {arquivo ? 'Trocar áudio' : 'Escolher áudio'}
          </button>
        </span>
      </div>
      {S.dreamface && (
        <p className={styles.dfNota}>
          <Sparkles size={14} /> <span><strong>Modo DreamFace:</strong> cada áudio já sai natural e com até {num(S.limMax, S.limMax % 1 ? 1 : 0)} s, sem cortar palavra. Primeiro encurta pausas e respirações e acelera no máximo {num(S.limAcel, 2)}× (tom mantido). Se não couber assim, divide sozinho em partes.</span>
        </p>
      )}

      <div
        ref={figRef}
        className={`${styles.fig} ${arrastando ? styles.figDrag : ''} ${!an ? styles.figVazia : ''}`}
        role="button"
        tabIndex={0}
        aria-label={an ? 'Forma de onda. Clique ou solte outro arquivo para trocar o áudio.' : 'Solte seu áudio aqui ou clique para escolher'}
        onClick={() => !ocupado && fileRef.current?.click()}
        onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !ocupado) { e.preventDefault(); fileRef.current?.click() } }}
        onDragOver={e => { e.preventDefault(); setArrastando(true) }}
        onDragLeave={() => setArrastando(false)}
        onDrop={e => { e.preventDefault(); setArrastando(false); carregar(e.dataTransfer.files[0]) }}
      >
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
        {!an && (
          <div className={styles.vazio}>
            <AudioLines size={34} />
            <strong>{ocupado ? 'Lendo o áudio…' : 'Solte seu áudio aqui'}</strong>
            <span>ou clique para escolher · MP3, WAV, M4A, OGG ou o áudio de um MP4</span>
          </div>
        )}
        {arrastando && <div className={styles.drop}>Solte o arquivo</div>}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,video/*"
        hidden
        onChange={e => { carregar(e.target.files[0]); e.target.value = '' }}
      />
      {an && (
        <div className={styles.legend}>
          <span><i className={styles.k1} />fica</span>
          <span><i className={styles.k2} />sai (silêncio)</span>
          <span><i className={styles.k3} />limite de silêncio</span>
          {limAtivo && lim.vis.resp.length > 0 && <span><i className={styles.k4} />respiração encurtada</span>}
          {limAtivo && lim.modo === 'partes' && lim.ok && <span><i className={styles.k5} />divisão entre partes</span>}
        </div>
      )}

      {/* Listen / download right under the waveform. */}
      <div className={styles.acts}>
        <button type="button" className={styles.btn} onClick={() => ouvir('orig')} disabled={!an || (ocupado && tocando !== 'orig')}>
          {tocando === 'orig' ? <><Square size={14} /> Parar</> : <><Play size={14} /> Ouvir original</>}
        </button>
        {emPartes ? (
          <>
            <button type="button" className={styles.btn} onClick={() => ouvir('p0', alvoParte(lim.partes[0]))} disabled={ocupado && tocando !== 'p0'}>
              {tocando === 'p0' ? <><Square size={14} /> Parar</> : <><Play size={14} /> Ouvir parte 1</>}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={baixarTodas} disabled={ocupado}>
              <Download size={15} /> Baixar {lim.partes.length} partes
            </button>
          </>
        ) : (
          <>
            <button type="button" className={styles.btn} onClick={() => ouvir('res')} disabled={!an || (ocupado && tocando !== 'res')}>
              {tocando === 'res' ? <><Square size={14} /> Parar</> : <><Play size={14} /> Ouvir resultado</>}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => baixar()} disabled={!an || ocupado}>
              <Download size={15} /> Baixar WAV
            </button>
          </>
        )}
        <span className={styles.status} aria-live="polite">{status}</span>
      </div>

      {pausasNoMeio === 0 && (
        <div className={styles.aviso} role="status">
          <strong>Nenhuma pausa no meio da fala foi cortada{det.cuts.length ? ' (só o silêncio do começo ou do fim)' : ''}.</strong>{' '}
          As pausas deste áudio são mais curtas que {S.min} ms{S.autoThr ? '' : ` ou têm ruído acima de ${S.thr} dB`}.
          <span className={styles.avisoBtns}>
            {!['vsl', 'agressivo'].includes(presetAtivo) && (
              <button type="button" className={styles.btnSm} onClick={() => { aplicarPreset('vsl'); if (!S.autoThr) auto() }}>Usar “Narração / VSL”</button>
            )}
            {presetAtivo !== 'agressivo' && (
              <button type="button" className={styles.btnSm} onClick={() => { aplicarPreset('agressivo'); if (!S.autoThr) auto() }}>Usar “Agressivo”</button>
            )}
            {!S.autoThr && <button type="button" className={styles.btnSm} onClick={auto}><Wand2 size={13} /> Limite automático</button>}
          </span>
        </div>
      )}

      <section className={styles.grid}>
        <div className={styles.res}>
          <div>
            <div className={styles.big}>{an ? `${diff >= 0 ? '−' : '+'}${num(Math.abs(diff))} s` : '0,0 s'}</div>
            <div className={styles.bigLab}>
              {!an || diff >= 0
                ? `tempo economizado${an && original ? ` (${Math.round(diff / original * 100)}% mais curto)` : ''}`
                : 'a mais (áudio mais lento)'}
            </div>
          </div>
          <dl className={styles.dl}>
            <dt>Original</dt><dd>{an ? fmt(original) : '–'}</dd>
            <dt>Final</dt><dd>{an ? fmt(final) : '–'}</dd>
            <dt>Cortes</dt><dd>{det ? det.cuts.length : '–'}</dd>
            <dt>Velocidade</dt><dd>{num(efetivo?.speed ?? S.speed, 2)}×{(efetivo?.speed ?? S.speed) !== 1 ? ((efetivo?.pitch ?? S.pitch) ? ' · tom mantido' : ' · tom muda') : ''}</dd>
          </dl>
        </div>

        <div className={styles.ctl}>
          <div>
            <div className={styles.lab}>Predefinição</div>
            <div className={styles.chips}>
              {Object.keys(PREDEFINICOES).map(p => (
                <button key={p} type="button" aria-pressed={presetAtivo === p} onClick={() => aplicarPreset(p)}>{PRESET_LABEL[p]}</button>
              ))}
            </div>
          </div>

          <div className={styles.row}>
            <label htmlFor="cs-thr">Limite do silêncio <output>{S.thr} dB{S.autoThr ? ' · automático' : ''}</output></label>
            {/* Moving the slider switches to a manual threshold. */}
            <input id="cs-thr" type="range" min="-65" max="-15" step="1" value={S.thr} onChange={e => set({ thr: +e.target.value, autoThr: false })} />
            <div className={styles.rowFoot}>
              <p className={styles.note}>
                {S.autoThr
                  ? 'Medido em cada áudio que você sobe, considerando o ruído de fundo. Mexa na barra para ajustar à mão.'
                  : 'Tudo abaixo desse volume conta como silêncio. Com ruído de fundo, suba.'}
              </p>
              <button
                type="button"
                className={`${styles.btnSm} ${S.autoThr ? styles.btnSmOn : ''}`}
                onClick={auto}
                aria-pressed={S.autoThr}
                title="Medir o limite neste áudio"
              ><Wand2 size={13} /> Auto</button>
            </div>
          </div>

          <div className={styles.row}>
            <label htmlFor="cs-min">Silêncio mínimo para cortar <output>{S.min} ms</output></label>
            <input id="cs-min" type="range" min="100" max="1500" step="10" value={S.min} onChange={e => set({ min: +e.target.value })} />
          </div>

          <div className={styles.row}>
            <label htmlFor="cs-pad">Respiro mantido <output>{S.pad} ms</output></label>
            <input id="cs-pad" type="range" min="0" max="400" step="10" value={S.pad} onChange={e => set({ pad: +e.target.value })} />
            <p className={styles.note}>Quanto de pausa sobra antes e depois de cada fala, para não ficar robótico.</p>
          </div>

          <div className={styles.row}>
            <label htmlFor="cs-speed">Velocidade <output>{num(S.speed, 2)}×</output></label>
            <input id="cs-speed" type="range" min="0.5" max="2" step="0.05" value={S.speed} onChange={e => set({ speed: +e.target.value })} />
            <div className={styles.chips}>
              {VELOCIDADES.map(v => (
                <button key={v} type="button" aria-pressed={S.speed === v} onClick={() => set({ speed: v })}>{num(v, v % 1 ? (v * 100 % 10 ? 2 : 1) : 0)}×</button>
              ))}
            </div>
          </div>

          <label className={styles.chk}>
            <input type="checkbox" checked={S.pitch} onChange={e => set({ pitch: e.target.checked })} /> Manter o tom da voz (sem voz de esquilo)
          </label>
          <label className={styles.chk}>
            <input type="checkbox" checked={S.mono} onChange={e => set({ mono: e.target.checked })} /> Salvar em mono (arquivo com metade do tamanho)
          </label>
        </div>
      </section>

      {/* ── Limite de tempo (DreamFace: no máximo 30 s por áudio) ── */}
      <section className={styles.limite}>
        <label className={styles.chk}>
          <input type="checkbox" checked={S.limOn} onChange={e => set({ limOn: e.target.checked })} />
          <Timer size={16} /> <strong>Limite de tempo (DreamFace)</strong>
        </label>
        {S.limOn && (
          <>
            <p className={styles.note}>
              Encaixa o áudio em até {num(S.limMax, S.limMax % 1 ? 1 : 0)} s sem cortar palavras: primeiro encurta pausas e respirações, depois acelera só o necessário (com o tom da voz mantido). Se não der, divide em partes numa pausa.
            </p>
            <Ajustes recolher={S.dreamface}>
            <div className={styles.limGrid}>
              <div className={styles.row}>
                <label htmlFor="cs-limmax">Duração máxima <output>{num(S.limMax, S.limMax % 1 ? 1 : 0)} s</output></label>
                <input id="cs-limmax" className={styles.numIn} type="number" min="5" max="600" step="1" value={S.limMax}
                  onChange={e => { const v = +e.target.value; if (v >= 5 && v <= 600) set({ limMax: v }) }} />
                <p className={styles.note}>Mira em {num(Math.max(1, S.limMax - 0.3), 1)} s, para ter margem.</p>
              </div>
              <div className={styles.row}>
                <label htmlFor="cs-limacel">Aceleração máxima permitida <output>{num(S.limAcel, 2)}×</output></label>
                <input id="cs-limacel" type="range" min="1" max="1.25" step="0.01" value={S.limAcel} onChange={e => set({ limAcel: +e.target.value })} />
                <p className={styles.note}>Acima de 1,25× a voz deixa de soar natural.</p>
              </div>
              <div className={styles.row}>
                <label htmlFor="cs-limpausa">Pausa mínima entre falas <output>{S.limPausa} ms</output></label>
                <input id="cs-limpausa" type="range" min="60" max="400" step="10" value={S.limPausa} onChange={e => set({ limPausa: +e.target.value })} />
                <p className={styles.note}>Nenhuma pausa fica menor que isso.</p>
              </div>
            </div>
            <label className={styles.chk}>
              <input type="checkbox" checked={S.limResp} onChange={e => set({ limResp: e.target.checked })} /> Encurtar sons de respiração
            </label>
            <div className={styles.acts}>
              <button type="button" className={lim?.modo === 'encaixe' && !lim.ok ? styles.btn : styles.primaryBtn} onClick={() => rodarLimite('encaixe')} disabled={!an || ocupado}>
                <Timer size={15} /> Encaixar em 1 áudio
              </button>
              <button type="button" className={`${lim?.modo === 'encaixe' && !lim.ok ? styles.primaryBtn : styles.btn} ${lim?.modo === 'encaixe' && !lim.ok ? styles.destaque : ''}`} onClick={() => rodarLimite('partes')} disabled={!an || ocupado}>
                <Scissors size={15} /> Dividir em partes
              </button>
              {!an && <span className={styles.note}>Carregue um áudio primeiro.</span>}
            </div>
            </Ajustes>

            {lim && (
              <div className={styles.limRes} aria-live="polite">
                {lim.modo === 'encaixe' && (
                  <>
                    <div className={`${styles.selo} ${lim.ok ? styles.seloOk : styles.seloRuim}`}>
                      {lim.ok ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
                      <span className={styles.seloNum}>{num(lim.final, 1)} s</span>
                      <span>{lim.ok ? `✓ dentro de ${num(S.limMax, S.limMax % 1 ? 1 : 0)} s` : `acima de ${num(S.limMax, S.limMax % 1 ? 1 : 0)} s`}</span>
                    </div>
                    <p className={styles.resumo}>{lim.resumo}</p>
                    {lim.ok
                      ? <p className={styles.note}>“Ouvir resultado” e “Baixar WAV” agora usam esta versão encaixada.</p>
                      : <p className={styles.note}>Use “Dividir em partes” para fazer 2 ou mais áudios, cortados sempre numa pausa.</p>}
                  </>
                )}
                {lim.modo === 'partes' && !lim.ok && <p className={styles.resumo}>{lim.resumo}</p>}
                {lim.modo === 'partes' && lim.ok && (
                  <>
                    {lim.aviso && <p className={styles.dfAviso}><AlertTriangle size={14} /> {lim.aviso}</p>}
                    <p className={styles.resumo}>{lim.resumo}</p>
                    <ol className={styles.partes}>
                      {lim.partes.map((p, i) => {
                        const dentro = p.dur <= S.limMax
                        return (
                          <li key={i} className={styles.parte}>
                            <span className={styles.parteNome}>Parte {i + 1}</span>
                            <span className={`${styles.selo} ${styles.seloMini} ${dentro ? styles.seloOk : styles.seloRuim}`}>{num(p.dur, 1)} s {dentro ? '✓' : '✗'}</span>
                            <span className={styles.parteBtns}>
                              <button type="button" className={styles.btnSm} onClick={() => ouvir(`p${i}`, alvoParte(p))} disabled={ocupado && tocando !== `p${i}`}>
                                {tocando === `p${i}` ? <><Square size={13} /> Parar</> : <><Play size={13} /> Ouvir</>}
                              </button>
                              <button type="button" className={styles.btnSm} onClick={() => baixar(alvoParte(p), `${nomeBase()}_parte${i + 1}.wav`)} disabled={ocupado}>
                                <Download size={13} /> Baixar
                              </button>
                            </span>
                          </li>
                        )
                      })}
                    </ol>
                    <div className={styles.acts}>
                      <button type="button" className={styles.primaryBtn} onClick={baixarTodas} disabled={ocupado}><Download size={15} /> Baixar todas</button>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

      <div className={styles.foot}>
        <span>Tudo é processado no seu navegador: o áudio não é enviado para lugar nenhum.</span>
        <span>Aceita MP3, WAV, M4A, OGG e o áudio de vídeos MP4.</span>
      </div>
    </div>
  )
}
