// Drives the Chrome already installed on the PC through the DevTools
// Protocol (CDP), the same protocol Playwright uses underneath. No npm
// install: Playwright can't be installed inside Google Drive (its files come
// out corrupted), and Node 24 already has fetch and WebSocket built in.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const CANDIDATOS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)

export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const pausa = (min = 3000, max = 8000) => sleep(min + Math.random() * (max - min))

export const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export async function abrirChrome({ visivel = false, porta = 9300 + Math.floor(Math.random() * 500) } = {}) {
  const exe = CANDIDATOS.find(p => existsSync(p))
  if (!exe) throw new Error('Chrome não encontrado. Defina CHROME_PATH no .env com o caminho do chrome.exe.')
  // Separate profile: never touches your real Chrome (no login, no cookies of yours).
  const perfil = join(tmpdir(), 'rm-minerador-chrome')
  mkdirSync(perfil, { recursive: true })
  const args = [
    `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check',
    '--remote-allow-origins=*', '--lang=pt-BR', '--window-size=1366,900', '--mute-audio', 'about:blank',
  ]
  if (!visivel) args.unshift('--headless=new')
  const proc = spawn(exe, args, { stdio: 'ignore' })
  let browserWs
  for (let i = 0; i < 100 && !browserWs; i++) {
    await sleep(200)
    try { browserWs = (await (await fetch(`http://127.0.0.1:${porta}/json/version`)).json()).webSocketDebuggerUrl } catch { /* not up yet */ }
  }
  if (!browserWs) { proc.kill(); throw new Error('O Chrome não abriu a porta de controle.') }
  return {
    porta,
    async novaAba() {
      const r = await fetch(`http://127.0.0.1:${porta}/json/new?about:blank`, { method: 'PUT' })
      const alvo = await r.json()
      return conectarAba(alvo.webSocketDebuggerUrl, alvo.id, porta)
    },
    fechar() { try { proc.kill() } catch { /* already closed */ } },
  }
}

async function conectarAba(wsUrl, alvoId, porta) {
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })
  let seq = 0
  const pendentes = new Map()
  const ouvintes = new Map() // method -> Set(fn)
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data)
    if (m.id && pendentes.has(m.id)) {
      const { res, rej } = pendentes.get(m.id)
      pendentes.delete(m.id)
      m.error ? rej(new Error(m.error.message)) : res(m.result)
      return
    }
    if (m.method) for (const fn of ouvintes.get(m.method) || []) fn(m.params)
  })
  const send = (method, params = {}, timeout = 60000) => new Promise((res, rej) => {
    const id = ++seq
    const t = setTimeout(() => { pendentes.delete(id); rej(new Error(`CDP timeout: ${method}`)) }, timeout)
    pendentes.set(id, { res: v => { clearTimeout(t); res(v) }, rej: e => { clearTimeout(t); rej(e) } })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const on = (method, fn) => {
    if (!ouvintes.has(method)) ouvintes.set(method, new Set())
    ouvintes.get(method).add(fn)
    return () => ouvintes.get(method).delete(fn)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable', { maxResourceBufferSize: 20e6, maxTotalBufferSize: 100e6 })
  await send('Network.setUserAgentOverride', { userAgent: USER_AGENT, acceptLanguage: 'pt-BR,pt;q=0.9,en;q=0.8,es;q=0.7' })

  const aba = {
    send, on,
    async ir(url, { espera = 'load', timeout = 45000 } = {}) {
      const carregou = new Promise(res => { const off = on(espera === 'load' ? 'Page.loadEventFired' : 'Page.domContentEventFired', () => { off(); res() }) })
      const r = await send('Page.navigate', { url })
      if (r.errorText) throw new Error(`Não abriu ${url}: ${r.errorText}`)
      await Promise.race([carregou, sleep(timeout)])
    },
    async avaliar(expr, { timeout = 60000 } = {}) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, timeout)
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
      return r.result?.value
    },
    async rolar(px = 1500) { await aba.avaliar(`window.scrollBy(0, ${px}); true`) },
    async rolarAteOFim({ passos = 30, intervalo = 700 } = {}) {
      for (let i = 0; i < passos; i++) {
        const fim = await aba.avaliar(`(() => { window.scrollBy(0, Math.round(innerHeight * 0.9)); return innerHeight + scrollY >= document.documentElement.scrollHeight - 5 })()`)
        await sleep(intervalo)
        if (fim) break
      }
    },
    async print({ paginaInteira = true } = {}) {
      let clip
      if (paginaInteira) {
        const m = await send('Page.getLayoutMetrics')
        const w = Math.min(m.cssContentSize.width, 1400)
        const h = Math.min(m.cssContentSize.height, 12000)
        clip = { x: 0, y: 0, width: w, height: h, scale: 1 }
      }
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: !!clip, ...(clip ? { clip } : {}) }, 90000)
      return Buffer.from(r.data, 'base64')
    },
    // Every network response (url, type, mime) while the tab is open, and
    // optionally the body of those `quero(url, mime)` asks for.
    capturarRede({ quero = () => false } = {}) {
      const respostas = []
      const corpos = []
      const offs = [
        on('Network.responseReceived', p => {
          respostas.push({ url: p.response.url, tipo: p.type, mime: p.response.mimeType, status: p.response.status, id: p.requestId })
        }),
        on('Network.loadingFinished', async p => {
          const r = respostas.find(x => x.id === p.requestId)
          if (!r || !quero(r.url, r.mime)) return
          try {
            const b = await send('Network.getResponseBody', { requestId: p.requestId }, 20000)
            corpos.push({ url: r.url, corpo: b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body })
          } catch { /* body gone */ }
        }),
      ]
      return { respostas, corpos, parar: () => offs.forEach(f => f()) }
    },
    async fechar() {
      try { ws.close() } catch { /* already closed */ }
      try { await fetch(`http://127.0.0.1:${porta}/json/close/${alvoId}`) } catch { /* already closed */ }
    },
  }
  return aba
}
