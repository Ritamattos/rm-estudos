// Aba VSL: constantes e funções puras (formatação, períodos, código de incorporação).
import { addDays } from '../../lib/periodo'

// Endereços públicos do player próprio (Cloudflare).
export const PLAYER_URL = 'https://rmplayer.rmplayer.workers.dev'
export const WORKER_URL = 'https://vsl-videos.rmplayer.workers.dev'

// O que o player usa quando o vídeo não tem nada configurado (igual ao player.js).
export const CONFIG_PADRAO = {
  formato: 'horizontal',
  cor: '#e11d48',
  cor_barra: '',
  altura_barra: 5,
  autoplay: true,
  texto_aviso: 'Seu vídeo já começou',
  texto_aviso2: 'Clique para ouvir 🔊',
  continuar: true,
  texto_continuar: 'Você já começou a assistir. Continuar?',
  cta_tempo: null,
  cta_texto: 'Quero agora',
  cta_link: '',
  cta_cor: '',
  cta_cor_texto: '#ffffff',
  cta_nova_aba: false,
  passar_utms: true,
}

export const configDe = video => ({ ...CONFIG_PADRAO, ...(video?.config || {}) })

export function codigoEmbed(id) {
  return `<div data-vsl="${id}"></div>\n<script src="${PLAYER_URL}/player.js" async></script>`
}

// 754 → "12:34"; 3725 → "1:02:05"
export function mmss(seg) {
  if (seg === null || seg === undefined || !isFinite(seg)) return '—'
  seg = Math.max(0, Math.round(seg))
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60
  const p = n => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`
}

// "12:34" / "754" → 754 (null se vazio/ inválido)
export function paraSegundos(txt) {
  const t = String(txt ?? '').trim()
  if (!t) return null
  if (/^\d+$/.test(t)) return Number(t)
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/)
  if (!m) return null
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

const nf = new Intl.NumberFormat('pt-BR')
export const inteiro = n => (n === null || n === undefined ? '—' : nf.format(n))
export function pct(parte, total, casas = 1) {
  if (!total) return '—'
  return (100 * parte / total).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%'
}
export function pctValor(v, casas = 1) {
  if (v === null || v === undefined || !isFinite(v)) return '—'
  return (100 * v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%'
}
export function bytes(n) {
  if (n === null || n === undefined) return '—'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return n.toLocaleString('pt-BR', { maximumFractionDigits: i >= 2 ? 2 : 0 }) + ' ' + u[i]
}

// Período do RM (datas de São Paulo) → intervalo em timestamptz [início, fim).
export function intervaloDe(periodo) {
  if (!periodo) return { p_inicio: null, p_fim: null }
  return {
    p_inicio: `${periodo.from}T00:00:00-03:00`,
    p_fim: `${addDays(periodo.to, 1)}T00:00:00-03:00`,
  }
}

// Linha de vsl_metricas → números prontos para mostrar.
export function resumo(l) {
  if (!l) l = {}
  const n = k => Number(l[k] || 0)
  const sessoes = n('sessoes'), plays = n('plays'), comSom = n('com_som')
  const pitch = n('chegaram_pitch'), basePitch = n('base_pitch'), fim = n('chegaram_fim')
  const cliques = n('cliques'), reserva = n('reserva')
  return {
    sessoes, plays, comSom, pitch, basePitch, fim, cliques, reserva,
    abandonaram: Math.max(0, comSom - fim),
    retencao: l.retencao_media === null || l.retencao_media === undefined ? null : Number(l.retencao_media),
  }
}

// Explicações dos ⓘ (mesmo formato do METRIC_INFO dos Criativos).
export const INFO = {
  sessoes: { oque: 'Quantas vezes a página com o vídeo foi aberta.', formula: 'Cada abertura da página = 1 visualização (mesmo que a pessoa não assista).', exemplo: '1.000 visualizações = a página carregou 1.000 vezes.', mexer: 'É a base de todas as taxas.' },
  playReal: { oque: 'Quantas pessoas clicaram para OUVIR o vídeo. É a "taxa de play real".', formula: 'Ativaram o som ÷ visualizações.', exemplo: '320 ÷ 1.000 = 32%.', mexer: 'Baixa? Teste outra capa, o início do vídeo ou o texto do aviso.' },
  autoplay: { oque: 'Em quantas visitas o vídeo começou sozinho (sem som).', formula: 'Autoplay começou ÷ visualizações.', exemplo: 'Abaixo de 100% = celular em modo economia ou pessoa saiu antes.', mexer: 'Só informativo.' },
  retencao: { oque: 'Em média, quanto do vídeo quem ativou o som assistiu.', formula: 'Média de (segundo máximo ÷ duração), só de quem ativou o som.', exemplo: 'Vídeo de 10 min, média 4 min = 40%.', mexer: 'Veja na curva onde as pessoas saem e mude esse trecho.' },
  pitch: { oque: 'Quantos de quem ativou o som chegaram no momento da oferta (tempo do botão).', formula: 'Passaram do segundo do CTA ÷ ativaram o som.', exemplo: '80 ÷ 320 = 25%.', mexer: 'Precisa do tempo do botão configurado no vídeo.' },
  fim: { oque: 'Quantos de quem ativou o som assistiram até o final.', formula: 'Chegaram nos últimos 5 s ÷ ativaram o som.', exemplo: '40 ÷ 320 = 12,5%.', mexer: 'Compare entre versões do vídeo.' },
  abandono: { oque: 'Quantos ativaram o som mas saíram antes do final.', formula: 'Ativaram o som − assistiram até o final.', exemplo: '320 − 40 = 280.', mexer: 'Na curva de retenção dá para ver EM QUE PONTO saíram.' },
  cliques: { oque: 'Quantas pessoas clicaram no botão (CTA) abaixo do vídeo.', formula: 'Taxa = cliques ÷ visualizações. "Do pitch" = cliques ÷ quem chegou no pitch.', exemplo: '24 cliques ÷ 1.000 = 2,4%.', mexer: 'Cliques baixos com muita gente no pitch = revise a oferta/botão.' },
  reserva: { oque: 'Visitas em que o vídeo precisou do endereço reserva (r2.dev).', formula: 'Conta quando o Worker falhou ou atingiu o limite do dia.', exemplo: '0 é o normal.', mexer: 'Se começar a subir, é hora de usar um domínio próprio.' },
}
