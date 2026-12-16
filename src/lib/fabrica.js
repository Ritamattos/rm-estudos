// Aba "Fábrica": ofertas em produção na Fábrica de Ofertas (agentes no
// Claude Code). Só funções puras. Os dados chegam pelo script local da
// Fábrica (status.json → tabela fabrica_ofertas, migration 035).

// Etapas na ordem do funil. `agente` é quem faz a PRÓXIMA etapa: a oferta
// fica parada esperando o OK da Rita (/seguir) para esse agente trabalhar.
export const ETAPAS = [
  { id: 'minerando',         label: 'Minerando',         coluna: 'analise',   agente: 'analista-oferta' },
  { id: 'analisada',         label: 'Analisada',         coluna: 'analise',   agente: 'estrategista' },
  { id: 'oferta-pronta',     label: 'Oferta pronta',     coluna: 'oferta',    agente: 'copywriter' },
  { id: 'copy-pronta',       label: 'Copy pronta',       coluna: 'copy',      agente: 'dev-pagina' },
  { id: 'pagina-pronta',     label: 'Página pronta',     coluna: 'pagina',    agente: 'criativos' },
  { id: 'criativos-prontos', label: 'Criativos prontos', coluna: 'criativos', agente: 'editor-video' },
  { id: 'em-teste',          label: 'Em teste',          coluna: 'teste',     agente: 'analista-testes' },
  { id: 'validada',          label: 'Validada',          coluna: 'fim',       agente: null },
  { id: 'morta',             label: 'Morta',             coluna: 'fim',       agente: null },
  { id: 'descartada',        label: 'Descartada',        coluna: 'fim',       agente: null },
]
export const ETAPA = Object.fromEntries(ETAPAS.map(e => [e.id, e]))

export const COLUNAS = [
  { id: 'analise',   label: 'Análise' },
  { id: 'oferta',    label: 'Oferta' },
  { id: 'copy',      label: 'Copy' },
  { id: 'pagina',    label: 'Página' },
  { id: 'criativos', label: 'Criativos' },
  { id: 'teste',     label: 'Em teste' },
  { id: 'fim',       label: 'Encerradas' },
]

// Comando que a Rita roda no Claude Code para a oferta andar.
export function proximoComando(o) {
  if (o.etapa === 'minerando') return `/nova-oferta ${o.link_referencia || '<links e infos>'}`
  if (o.etapa === 'criativos-prontos') return `/editar-video ${o.slug} C01 <material>`
  if (o.etapa === 'em-teste') return `/analisar-teste ${o.slug}`
  if (['analisada', 'oferta-pronta', 'copy-pronta', 'pagina-pronta'].includes(o.etapa)) return `/seguir ${o.slug}`
  return ''
}

// Agentes da Fábrica (os arquivos em .claude/agents/). O espião é o
// Minerador do RM, que roda fora do Claude.
export const AGENTES = [
  { id: 'minerador',       nome: 'Espião',          papel: 'Minerador da Biblioteca de Anúncios (RM)', cor: 'var(--tc-blue)' },
  { id: 'analista-oferta', nome: 'Analista',        papel: 'Nota 0–100: vale modelar?',                 cor: 'var(--tc-yellow)' },
  { id: 'estrategista',    nome: 'Estrategista',    papel: 'Promessa, bônus, preço, bumps',             cor: 'var(--tc-orange)' },
  { id: 'copywriter',      nome: 'Copy',            papel: 'Página aberta ou roteiro de VSL',           cor: 'var(--tc-pink)' },
  { id: 'dev-pagina',      nome: 'Dev de página',   papel: 'HTML pronto para Vercel',                   cor: 'var(--tc-purple)' },
  { id: 'criativos',       nome: 'Criativos',       papel: 'Copy dos anúncios',                         cor: 'var(--tc-red)' },
  { id: 'editor-video',    nome: 'Editor de vídeo', papel: 'Edita com o seu material',                  cor: 'var(--tc-green)' },
  { id: 'analista-testes', nome: 'Analista de testes', papel: 'Pausar, manter, validar',               cor: 'var(--tc-gray)' },
]

// Quantas ofertas esperam cada agente (= esperando o seu OK).
export function filaPorAgente(ofertas) {
  const fila = {}
  for (const o of ofertas) {
    const a = ETAPA[o.etapa]?.agente
    if (a) fila[a] = (fila[a] || 0) + 1
  }
  return fila
}

// ── Números reais (planilha → aba Dados, tabela rm_financial_offers) ─────────
const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

// Soma de todos os meses da oferta com esse nome na planilha.
export function numerosDaPlanilha(nome, linhas) {
  const alvo = semAcento(nome)
  if (!alvo) return null
  const meses = linhas.filter(l => semAcento(l.offer_name) === alvo)
  if (!meses.length) return null
  const soma = k => meses.reduce((t, l) => t + (Number(l[k]) || 0), 0)
  const investido = soma('investido'), vendas = soma('vendas'), receita = soma('receita_total'), lucro = soma('lucro_bruto')
  return {
    meses: meses.length, investido, vendas, receita, lucro,
    cpa: vendas > 0 ? investido / vendas : null,
    roas: investido > 0 ? receita / investido : null,
    ticketReal: vendas > 0 ? receita / vendas : null,
  }
}

// "Vende ou não?" com as regras de teste da Fábrica (regras-de-teste.md):
// validada = CPA ≤ CPA máximo com 3+ vendas; promissora = até 30% acima;
// não vende = gastou 3 tickets do front sem venda.
export function vereditoVendas(o, n) {
  if (!n || n.investido <= 0) return { id: 'sem_dados', txt: 'Sem gasto na planilha ainda' }
  const teto = Number(o.cpa_maximo) || n.ticketReal || null
  const front = Number(o.ticket_front) || n.ticketReal || 0
  if (n.vendas === 0) {
    return front && n.investido >= 3 * front
      ? { id: 'nao_vende', txt: `Não vende: ${brl(n.investido)} gastos sem venda` }
      : { id: 'coletando', txt: 'Coletando dados (nenhuma venda ainda)' }
  }
  if (teto && n.vendas >= 3 && n.cpa <= teto) return { id: 'vende', txt: `Vende: CPA ${brl(n.cpa)} ≤ máx ${brl(teto)}` }
  if (teto && n.cpa <= teto * 1.3) return { id: 'promissora', txt: `Promissora: CPA ${brl(n.cpa)} perto do máx ${brl(teto)}` }
  if (teto) return { id: 'nao_vende', txt: `CPA ${brl(n.cpa)} acima do máx ${brl(teto)}` }
  return { id: 'coletando', txt: `CPA ${brl(n.cpa)}` }
}

export function notaNivel(nota) {
  if (nota == null) return 'sem'
  return nota >= 75 ? 'alta' : nota >= 60 ? 'media' : 'baixa'
}

const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const brl = v => (v == null || Number.isNaN(Number(v)) ? '—' : fmtBRL.format(Number(v)))
export const dataCurta = iso => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}
