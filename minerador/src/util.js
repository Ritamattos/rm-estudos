// Small helpers. Dates are local text "AAAA-MM-DD" in America/Sao_Paulo
// (same rule as the app: never toISOString() for a calendar date).
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')

const partes = d => Object.fromEntries(
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).map(x => [x.type, x.value]),
)
const fmt = d => { const p = partes(d); return `${p.year}-${p.month}-${p.day}` }

export const hojeSP = () => fmt(new Date())
// Unix seconds (Ad Library) → São Paulo calendar date.
export const dataSP = segundos => fmt(new Date(Number(segundos) * 1000))

export function diasEntre(a, b) {
  const t = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d, 12) }
  return Math.round((t(b) - t(a)) / 86400000)
}

// .env reader (no dependency). Values from minerador/.env win; the app's
// .env (one folder up) gives the Supabase URL and public key.
export function lerEnv() {
  const env = {}
  for (const f of [join(RAIZ, '..', '.env'), join(RAIZ, '.env')]) {
    if (!existsSync(f)) continue
    for (const linha of readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = linha.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/)
      if (m && !linha.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return { ...env, ...process.env }
}

export function lerJson(nome) {
  return JSON.parse(readFileSync(join(RAIZ, nome), 'utf8'))
}

// --palavras "a,b" --paises "BR,MX" --limite 50 --seco --visivel
export function lerArgs(argv) {
  const a = {}
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (!k.startsWith('--')) continue
    const nome = k.slice(2)
    const v = argv[i + 1]
    if (v == null || v.startsWith('--')) a[nome] = true
    else { a[nome] = v; i++ }
  }
  return a
}

export const lista = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean)
export const unicos = arr => [...new Set(arr.filter(Boolean))]
