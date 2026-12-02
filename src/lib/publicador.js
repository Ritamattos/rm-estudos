// Publicador — regras e utilidades do app (sem React, testáveis em Node).
// Datas: sempre texto local 'AAAA-MM-DD HH:mm' no fuso America/Sao_Paulo
// (nunca toISOString para data local). O banco calcula o instante exato.

export const BUCKET = 'rm-publicador'
export const LIMITE_MAX_DIA = 5
export const LIMITE_PADRAO = 3
export const INTERVALO_PADRAO = 120 // min
export const LIMITE_ARQUIVO = 50 * 1024 * 1024 // 50 MB por arquivo no plano gratuito do Supabase

export const CORES = ['#7c3aed', '#2563eb', '#0891b2', '#059669', '#ca8a04', '#ea580c', '#dc2626', '#db2777']

// ── Tipos de post ───────────────────────────────────────────────────────────
export const TIPOS = {
  foto:        { plat: 'instagram', rotulo: 'Foto', midia: 'imagem', min: 1, max: 1 },
  carrossel:   { plat: 'instagram', rotulo: 'Carrossel', midia: 'imagem', min: 2, max: 10 },
  reels:       { plat: 'instagram', rotulo: 'Reels', midia: 'video', min: 1, max: 1 },
  story_foto:  { plat: 'instagram', rotulo: 'Story (foto)', midia: 'imagem', min: 1, max: 1, story: true },
  story_video: { plat: 'instagram', rotulo: 'Story (vídeo)', midia: 'video', min: 1, max: 1, story: true },
  fb_foto:     { plat: 'facebook', rotulo: 'Foto', midia: 'imagem', min: 1, max: 1 },
  fb_video:    { plat: 'facebook', rotulo: 'Vídeo', midia: 'video', min: 1, max: 1 },
  fb_texto:    { plat: 'facebook', rotulo: 'Texto com link', midia: null, min: 0, max: 0 },
}

// What I pick in the form → the real type for each account's platform.
export const FORMATOS = [
  { id: 'foto', rotulo: 'Foto' },
  { id: 'carrossel', rotulo: 'Carrossel (2 a 10)' },
  { id: 'video', rotulo: 'Reels / Vídeo' },
  { id: 'story', rotulo: 'Story' },
  { id: 'texto', rotulo: 'Texto com link' },
]

// → { tipo } or { erro } for one account.
export function tipoPara(formato, conta, midias = []) {
  const ig = conta.plataforma === 'instagram'
  const temVideo = midias.some(m => (m.mime || '').startsWith('video/'))
  switch (formato) {
    case 'foto': return { tipo: ig ? 'foto' : 'fb_foto' }
    case 'carrossel': return ig ? { tipo: 'carrossel' } : { erro: 'Página do Facebook não recebe carrossel por aqui.' }
    case 'video': return { tipo: ig ? 'reels' : 'fb_video' }
    case 'story':
      if (!ig) return { erro: 'Stories só para Instagram.' }
      if (conta.tipo_conta && conta.tipo_conta !== 'BUSINESS') return { erro: 'Stories só para conta comercial (Business).' }
      return { tipo: temVideo ? 'story_video' : 'story_foto' }
    case 'texto': return ig ? { erro: 'Instagram não publica só texto.' } : { tipo: 'fb_texto' }
    default: return { erro: 'Escolha o tipo do post.' }
  }
}

export const formatoDe = tipo => ({ foto: 'foto', fb_foto: 'foto', carrossel: 'carrossel', reels: 'video', fb_video: 'video', story_foto: 'story', story_video: 'story', fb_texto: 'texto' }[tipo] || 'foto')

// ── Legenda ─────────────────────────────────────────────────────────────────
export const LEGENDA_MAX = { instagram: 2200, facebook: 63206 }
export const contarHashtags = t => (String(t).match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length
export const contarMencoes = t => (String(t).match(/(^|\s)@[\w.]+/g) || []).length

export function validarLegenda(texto, plataforma, tipo) {
  const erros = []
  const n = [...String(texto || '')].length
  if (plataforma === 'instagram') {
    if (n > LEGENDA_MAX.instagram) erros.push(`Legenda com ${n} caracteres: o Instagram aceita até 2.200.`)
    if (contarHashtags(texto) > 30) erros.push(`${contarHashtags(texto)} hashtags: o Instagram aceita até 30.`)
    if (contarMencoes(texto) > 20) erros.push(`${contarMencoes(texto)} menções (@): o Instagram aceita até 20.`)
  } else if (n > LEGENDA_MAX.facebook) erros.push('Texto longo demais para o Facebook.')
  if (tipo === 'fb_texto' && !String(texto || '').trim()) erros.push('Escreva o texto do post.')
  return erros
}

// ── Mídia (regras oficiais da Meta + limite do plano gratuito) ──────────────
// info: { mime, tamanho, largura, altura, duracao }
export function validarMidia(info, tipo) {
  const t = TIPOS[tipo]
  const erros = [], avisos = []
  if (!t?.midia) return { erros: ['Este tipo de post não leva mídia.'], avisos }
  const mb = (info.tamanho || 0) / 1048576
  const ehVideo = (info.mime || '').startsWith('video/')
  if (info.tamanho > LIMITE_ARQUIVO) erros.push(`Arquivo de ${mb.toFixed(1)} MB: o limite do plano gratuito é 50 MB.`)
  if (t.midia === 'imagem') {
    if (ehVideo && tipo !== 'carrossel') erros.push('Este tipo de post precisa de imagem, não de vídeo.')
    if (ehVideo && tipo === 'carrossel') erros.push('O carrossel aqui aceita só imagens.')
    if (!ehVideo) {
      if (!/^image\/(jpeg|png|webp|heic|heif|gif)$/.test(info.mime || '')) erros.push('Imagem em formato não aceito (use JPG ou PNG).')
      if (info.tamanho > 8 * 1048576 && tipo !== 'fb_foto') erros.push('Imagem acima de 8 MB (limite do Instagram).')
      if (info.largura && info.largura < 320) erros.push(`Imagem com ${info.largura}px de largura: o mínimo é 320px.`)
      const r = info.largura && info.altura ? info.largura / info.altura : null
      if (r && !t.story && t.plat === 'instagram' && (r < 0.8 - 0.005 || r > 1.91 + 0.005)) {
        erros.push(`Proporção ${info.largura}×${info.altura} fora do aceito pelo Instagram no feed (de 4:5 em pé até 1,91:1 deitada). Recorte a imagem.`)
      }
      if (r && t.story && Math.abs(r - 9 / 16) > 0.08) avisos.push('Para Story o ideal é 9:16 (1080×1920); outra proporção ganha bordas.')
    }
  } else if (t.midia === 'video') {
    if (!ehVideo) erros.push('Este tipo de post precisa de vídeo.')
    else {
      if (!/^video\/(mp4|quicktime)$/.test(info.mime || '')) erros.push('Vídeo em formato não aceito (use MP4 ou MOV).')
      const d = info.duracao
      if (tipo === 'reels' && d != null && (d < 3 || d > 900)) erros.push(`Reels de ${Math.round(d)} s: precisa ter de 3 s a 15 min.`)
      if (tipo === 'story_video' && d != null && (d < 3 || d > 60)) erros.push(`Story de ${Math.round(d)} s: precisa ter de 3 a 60 s.`)
      const r = info.largura && info.altura ? info.largura / info.altura : null
      if (r && (tipo === 'reels' || tipo === 'story_video') && Math.abs(r - 9 / 16) > 0.08) avisos.push('Para Reels/Story o ideal é vídeo em pé 9:16.')
    }
  }
  return { erros, avisos }
}

export function validarQuantidade(tipo, n) {
  const t = TIPOS[tipo]
  if (!t) return 'Tipo de post desconhecido.'
  if (t.midia == null) return null
  if (n < t.min) return t.min === 2 ? `O carrossel precisa de 2 a 10 imagens (tem ${n}).` : 'Falta a mídia do post.'
  if (n > t.max) return t.max === 10 ? `O carrossel aceita no máximo 10 imagens (tem ${n}).` : `Este tipo de post leva só 1 arquivo (tem ${n}).`
  return null
}

// ── Datas (America/Sao_Paulo) ───────────────────────────────────────────────
const pad = n => String(n).padStart(2, '0')
export function agoraSP(data = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(data).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}
export const hojeLocal = () => agoraSP().slice(0, 10)
export const LOCAL_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
// Local text → minutes on a fixed clock (same zone, so differences are exact).
export function minutos(local) {
  const [d, h] = local.split(' ')
  const [Y, M, D] = d.split('-').map(Number)
  const [hh, mm] = h.split(':').map(Number)
  return Date.UTC(Y, M - 1, D, hh, mm) / 60000
}
export function deMinutos(min) {
  const d = new Date(min * 60000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}
export const somarMin = (local, n) => deMinutos(minutos(local) + n)
export const horaEfetiva = p => somarMin(p.agendado_local, p.jitter_min || 0)
export function validarDataHora(data, hora) {
  const local = `${data} ${hora}`
  if (!LOCAL_RE.test(local)) return { erro: 'Data ou hora inválida (use AAAA-MM-DD e HH:mm).' }
  const v = deMinutos(minutos(local))
  if (v !== local) return { erro: `A data ${data} não existe.` }
  return { local }
}
export function dataBR(local) {
  const [d, h] = local.split(' ')
  const [Y, M, D] = d.split('-')
  return `${D}/${M}/${Y}${h ? ` ${h}` : ''}`
}
// ±1 a ±15 min, never 0.
export function jitterAleatorio(rand = Math.random) {
  const n = 1 + Math.floor(rand() * 15)
  return rand() < 0.5 ? -n : n
}

// ── Limites (mesma regra do banco) ──────────────────────────────────────────
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
export function limiteEfetivo(conta, dia) {
  const base = Math.min(LIMITE_MAX_DIA, Math.max(1, conta.limite_dia || LIMITE_PADRAO))
  if (conta.conta_nova && conta.nova_desde) {
    const d = diasEntre(conta.nova_desde, dia)
    if (d < 7) return Math.min(1, base)
    if (d < 14) return Math.min(2, base)
  }
  return base
}
const OCUPA = new Set(['agendado', 'publicando', 'publicado'])
const nomeConta = c => c.apelido || c.username || 'conta'

// Checks a scheduled post against the account's limits. `posts`: all posts
// already known (others of the batch included). → null or the message.
export function checarAgenda(conta, novo, posts) {
  const dia = novo.agendado_local.slice(0, 10)
  const outros = posts.filter(p => p.conta_id === conta.id && p.id !== novo.id && OCUPA.has(p.status))
  const lim = limiteEfetivo(conta, dia)
  const doDia = outros.filter(p => p.agendado_local.slice(0, 10) === dia).length
  if (doDia >= lim) {
    const extra = conta.conta_nova && lim < (conta.limite_dia || 3) ? ' (conta nova: começa devagar)' : ''
    return `Limite de ${lim} post(s) por dia na conta "${nomeConta(conta)}" em ${dataBR(dia)}${extra}. Escolha outro dia.`
  }
  const alvo = minutos(horaEfetiva(novo))
  const int = conta.intervalo_min || INTERVALO_PADRAO
  const perto = outros.find(p => Math.abs(minutos(horaEfetiva(p)) - alvo) < int)
  if (perto) {
    const txt = int % 60 === 0 ? `${int / 60} h` : `${int} min`
    return `A conta "${nomeConta(conta)}" precisa de ${txt} entre posts e já tem um às ${perto.agendado_local.slice(11)} perto desse horário.`
  }
  return null
}

// ── Conteúdo repetido ───────────────────────────────────────────────────────
const normal = t => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim()
// novos: [{ conta_id, legenda, hashes: [] }]; existentes: posts with their media.
export function repeticoes(novos, existentes, contas) {
  const nome = id => nomeConta(contas.find(c => c.id === id) || {})
  const ativos = existentes.filter(p => !['cancelado', 'erro'].includes(p.status))
  const todos = [
    ...ativos.map(p => ({ conta_id: p.conta_id, legenda: p.legenda, hashes: (p.rm_pub_midias || []).map(m => m.hash).filter(Boolean), existente: true })),
    ...novos,
  ]
  const avisos = new Set()
  for (const n of novos) {
    for (const o of todos) {
      if (o === n || o.conta_id === n.conta_id) continue
      if (normal(n.legenda).length > 15 && normal(n.legenda) === normal(o.legenda)) avisos.add(`Mesma legenda em "${nome(n.conta_id)}" e "${nome(o.conta_id)}".`)
      if (n.hashes?.some(h => o.hashes?.includes(h))) avisos.add(`Mesma mídia em "${nome(n.conta_id)}" e "${nome(o.conta_id)}".`)
    }
  }
  return [...avisos]
}

// Light, manual variation (only when I click the button): new order for the
// hashtags and a different separator before them. The text itself is mine.
export function gerarVariacao(legenda, rand = Math.random) {
  const tags = String(legenda).match(/(^|\s)#[\p{L}\p{N}_]+/gu)?.map(t => t.trim()) || []
  let corpo = String(legenda)
  for (const t of tags) corpo = corpo.replace(t, '')
  corpo = corpo.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const emb = [...tags]
  for (let i = emb.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [emb[i], emb[j]] = [emb[j], emb[i]] }
  const seps = ['\n\n', '\n.\n', '\n·\n', '\n\n—\n']
  const sep = seps[Math.floor(rand() * seps.length)]
  return emb.length ? `${corpo}${sep}${emb.join(' ')}` : corpo
}

// ── Status mostrado ─────────────────────────────────────────────────────────
export const STATUS = {
  agendado: { rotulo: 'Agendado', cor: 'var(--accent)' },
  publicando: { rotulo: 'Publicando', cor: 'var(--tc-blue)' },
  publicado: { rotulo: 'Publicado', cor: 'var(--success)' },
  erro: { rotulo: 'Erro', cor: 'var(--danger)' },
  pausado: { rotulo: 'Pausado', cor: 'var(--tc-orange)' },
  cancelado: { rotulo: 'Cancelado', cor: 'var(--text3)' },
}
// A scheduled post of a paused account shows as "Pausado".
export function statusDe(post, conta) {
  if (post.status === 'agendado' && conta && !['ativa', 'vencendo'].includes(conta.status)) return 'pausado'
  return post.status
}

export function resumoConta(conta, posts, hoje = hojeLocal()) {
  const meus = posts.filter(p => p.conta_id === conta.id && p.status === 'publicado')
  const de7 = deMinutos(minutos(`${hoje} 00:00`) - 6 * 1440).slice(0, 10)
  return {
    hoje: meus.filter(p => (p.publicado_local || p.agendado_local).slice(0, 10) === hoje).length,
    agendadosHoje: posts.filter(p => p.conta_id === conta.id && ['agendado', 'publicando'].includes(p.status) && p.agendado_local.slice(0, 10) === hoje).length,
    semana: meus.filter(p => (p.publicado_local || p.agendado_local).slice(0, 10) >= de7).length,
    limiteHoje: limiteEfetivo(conta, hoje),
  }
}

// ── Importar em lote (JSON ou CSV) ──────────────────────────────────────────
const SINONIMOS = {
  foto: 'foto', imagem: 'foto', image: 'foto', photo: 'foto', post: 'foto',
  carrossel: 'carrossel', carousel: 'carrossel', album: 'carrossel',
  reels: 'video', reel: 'video', video: 'video', 'vídeo': 'video',
  story: 'story', stories: 'story', storie: 'story',
  texto: 'texto', link: 'texto', text: 'texto',
}
export const normalizarFormato = t => SINONIMOS[String(t || '').toLowerCase().trim()] || null

// CSV with quotes (a caption may have commas and line breaks). Separator:
// ; , or tab, whichever the header uses.
export function lerCsv(texto) {
  const linha1 = texto.split(/\r?\n/)[0] || ''
  const sep = [';', '\t', ','].sort((a, b) => linha1.split(b).length - linha1.split(a).length)[0]
  const linhas = []
  let campo = '', linha = [], aspas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++ } else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"' && campo === '') aspas = true
    else if (c === sep) { linha.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      linha.push(campo); campo = ''
      if (linha.some(x => x.trim())) linhas.push(linha)
      linha = []
    } else campo += c
  }
  linha.push(campo)
  if (linha.some(x => x.trim())) linhas.push(linha)
  if (!linhas.length) return []
  const cab = linhas[0].map(h => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))
  return linhas.slice(1).map(l => Object.fromEntries(cab.map((h, i) => [h, (l[i] ?? '').trim()])))
}

// Text pasted → rows { conta, data, hora, tipo, legenda, arquivos[], url, link }.
export function lerLote(texto) {
  const t = String(texto || '').trim()
  if (!t) return []
  let brutos
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t)
    brutos = Array.isArray(j) ? j : (j.posts || [j])
  } else brutos = lerCsv(t)
  const pega = (o, ...ks) => { for (const k of ks) if (o[k] != null && String(o[k]).trim() !== '') return o[k]; return '' }
  const lista = v => (Array.isArray(v) ? v : String(v || '').split(/[|\n]/)).map(x => String(x).trim()).filter(Boolean)
  return brutos.map((o, i) => {
    let data = String(pega(o, 'data', 'date', 'dia')).trim()
    let hora = String(pega(o, 'hora', 'horario', 'time')).trim()
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(data) && !hora) { hora = data.slice(11, 16); data = data.slice(0, 10) }
    const br = data.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
    if (br) data = `${br[3]}-${br[2]}-${br[1]}`
    if (/^\d{1,2}:\d{2}$/.test(hora)) hora = hora.padStart(5, '0')
    if (/^\d{1,2}h$/i.test(hora)) hora = `${hora.slice(0, -1).padStart(2, '0')}:00`
    return {
      linha: i + 1,
      conta: String(pega(o, 'conta', 'account', 'perfil')).trim(),
      data, hora,
      tipo: String(pega(o, 'tipo', 'type', 'formato')).trim(),
      legenda: String(pega(o, 'legenda', 'caption', 'texto', 'text')),
      arquivos: lista(pega(o, 'arquivos', 'arquivo', 'files', 'file', 'midia', 'midias')),
      urls: lista(pega(o, 'url', 'urls', 'imagem_url', 'video_url')),
      link: String(pega(o, 'link')).trim(),
    }
  })
}

export function acharConta(ref, contas) {
  const r = String(ref || '').trim().toLowerCase().replace(/^@/, '')
  if (!r) return null
  return contas.find(c => (c.apelido || '').toLowerCase() === r)
    || contas.find(c => (c.username || '').toLowerCase() === r)
    || contas.find(c => (c.nome || '').toLowerCase() === r) || null
}

export const MODELO_JSON = `[
  {
    "conta": "IG Baralho 1",
    "data": "2026-12-15",
    "hora": "10:30",
    "tipo": "foto",
    "legenda": "Primeira legenda aqui ✨\\n\\n#exemplo #baralho",
    "arquivos": ["post-15-1.jpg"]
  },
  {
    "conta": "IG Baralho 1",
    "data": "2026-12-15",
    "hora": "18:00",
    "tipo": "carrossel",
    "legenda": "Arraste para o lado 👉",
    "arquivos": ["card-a.jpg", "card-b.jpg", "card-c.jpg"]
  },
  {
    "conta": "FB Minha Página",
    "data": "2026-12-16",
    "hora": "09:00",
    "tipo": "texto",
    "legenda": "Novidade no site!",
    "link": "https://meusite.com"
  }
]`

export const MODELO_CSV = `conta;data;hora;tipo;legenda;arquivos
IG Baralho 1;2026-12-15;10:30;foto;"Primeira legenda aqui ✨ #exemplo";post-15-1.jpg
IG Baralho 1;2026-12-15;18:00;carrossel;"Arraste para o lado 👉";card-a.jpg|card-b.jpg|card-c.jpg
IG Baralho 2;2026-12-16;09:00;reels;"Vídeo novo!";video-16.mp4`

export const PEDIDO_CLAUDE = `Monte um calendário de posts em JSON, no formato abaixo (uma lista).
Campos: "conta" (use exatamente o apelido da conta), "data" (AAAA-MM-DD), "hora" (HH:mm, horário de Brasília),
"tipo" (foto, carrossel, reels, story ou texto), "legenda" (até 2.200 caracteres e no máximo 30 hashtags),
"arquivos" (nomes dos arquivos de imagem/vídeo que vou anexar) e "link" (só para texto no Facebook).
Regras: no máximo 3 posts por dia por conta, com pelo menos 2 horas entre posts da mesma conta,
e legendas diferentes para cada conta (nada de texto repetido).`
