// Aba "Gestão": saúde financeira da empresa. Só funções puras: recebem os
// dados já carregados (planilha sincronizada + registros da Gestão) e
// devolvem os números. Nada aqui grava ou altera as abas Dados/Criativos.
//
// Fonte dos números da empresa (rm_financial_data, aba "Consolidado"):
//   Receita total, Lucro bruto, Lucro líquido, Investido, Despesas fixas e
//   variáveis. Por oferta (rm_financial_offers): receita, investido, vendas
//   e os impostos em R$ lidos da aba de cada oferta (IOF+spread e 12,15%).
import { offerKey, offerCatalog, rankOffers } from './offers'

export const TAXA_IOF = 0.0764      // IOF + spread (cartão em dólar)
export const TAXA_IMPOSTO = 0.1215  // PIS/COFINS e ISS

export const CRITERIOS_PADRAO = {
  teste_vendas_min: 10,      // Teste → Pré-escala: vendas mínimas no mês
  pre_meses: 2,              // Pré-escala → Validada: meses seguidos na meta
  pre_receita_min: 1000,     // ... com receita mensal mínima
  validada_meses_alerta: 2,  // Validada perdendo força: meses seguidos abaixo da meta
}

export const CONFIG_PADRAO = {
  pro_labore: 2000,
  meta_margem: 0.30,
  meta_reserva_meses: 3,
  orcamento_testes: 500,
  criterios: CRITERIOS_PADRAO,
  taxas_oferta: {},
}

export function configEfetiva(row) {
  const num = (v, d) => (v == null || Number.isNaN(Number(v)) ? d : Number(v))
  return {
    pro_labore: num(row?.pro_labore, CONFIG_PADRAO.pro_labore),
    meta_margem: num(row?.meta_margem, CONFIG_PADRAO.meta_margem),
    meta_reserva_meses: num(row?.meta_reserva_meses, CONFIG_PADRAO.meta_reserva_meses),
    orcamento_testes: num(row?.orcamento_testes, CONFIG_PADRAO.orcamento_testes),
    criterios: { ...CRITERIOS_PADRAO, ...(row?.criterios || {}) },
    taxas_oferta: { ...(row?.taxas_oferta || {}) },
  }
}

export const FASES = [
  { id: 'teste',      label: 'Teste',      emoji: '🧪' },
  { id: 'pre_escala', label: 'Pré-escala', emoji: '🚀' },
  { id: 'validada',   label: 'Validada',   emoji: '✅' },
  { id: 'pausada',    label: 'Pausada',    emoji: '⏸' },
]
export const FASE = Object.fromEntries(FASES.map(f => [f.id, f]))

export const TIPOS_RETIRADA = [
  { id: 'pro_labore',   label: 'Pró-labore',           dica: 'Salário mensal do sócio' },
  { id: 'antecipacao',  label: 'Antecipação',          dica: 'Retirada extra adiantando lucro futuro (ex.: cirurgia)' },
  { id: 'distribuicao', label: 'Distribuição de lucro', dica: 'Retirada extra feita com lucro já realizado' },
]
export const TIPO_RETIRADA = Object.fromEntries(TIPOS_RETIRADA.map(t => [t.id, t]))
export const COFRES = [
  { id: 'reserva',      label: 'Reserva da empresa',      dica: 'Emergência' },
  { id: 'investimento', label: 'Caixa para investimento', dica: 'Testes de ofertas e escala' },
]

const n = v => Number(v) || 0
const div = (a, b) => (b ? a / b : null)
// Month (1–12) of a "YYYY-MM-DD" date. The sheet months have no year, so
// the records are matched to them by month only.
export const mesDe = iso => Number(String(iso).slice(5, 7))

// Default phase of each offer (until you change it on the Gestão tab).
export function fasePadrao(key) {
  if (/\bcasal\b/.test(key) || /\boutros?\b/.test(key)) return 'validada'
  return 'teste' // Restauração, Baralho BR, Foto Realista de Natal, novas ofertas
}
export const faseDe = (key, fasesSalvas) => fasesSalvas?.[key] || fasePadrao(key)

// Ad-spend tax of an offer: the one set in the config, else the rule the
// sheet uses — the most recent month that had tax tells which one applies
// (IOF + spread from the "IOF desde dia N" on; 12,15% before it).
export function taxaDaOferta(key, offers, cfg) {
  const salva = cfg.taxas_oferta?.[key]
  if (salva != null) return { taxa: Number(salva), origem: 'config' }
  const rows = offers.filter(o => offerKey(o.offer_name) === key).sort((a, b) => b.month_number - a.month_number)
  for (const r of rows) {
    if (n(r.iof) > 0) return { taxa: TAXA_IOF, origem: 'planilha' }
    if (n(r.imposto) > 0) return { taxa: TAXA_IMPOSTO, origem: 'planilha' }
  }
  return { taxa: TAXA_IMPOSTO, origem: 'padrao' }
}

export const roasMinimo = (taxa, meta) => (meta >= 1 ? null : (1 + taxa) / (1 - meta))

// Margin of an offer in a month: (Receita − Investido − Impostos) ÷ Receita.
export function linhaOferta(agg, taxa, meta) {
  const receita = n(agg.receita_total), investido = n(agg.investido), impostos = n(agg.total_impostos)
  const lucro = receita - investido - impostos
  const margem = div(lucro, receita)
  const roas = div(receita, investido)
  const roasMin = roasMinimo(taxa, meta)
  let status = null
  if (receita === 0 && investido > 0) status = 'sem_vendas'
  else if (receita === 0) status = null
  else if (margem < 0) status = 'prejuizo'
  else if (margem < meta) status = 'abaixo'
  else status = 'saudavel'
  return { receita, investido, impostos, lucro, margem, roas, roasMin, vendas: n(agg.vendas), status }
}

export const STATUS = {
  saudavel:   { emoji: '✅', label: 'Saudável',         nivel: 'ok' },
  abaixo:     { emoji: '⚠️', label: 'Abaixo da meta',   nivel: 'warn' },
  prejuizo:   { emoji: '❌', label: 'Prejuízo',         nivel: 'bad' },
  sem_vendas: { emoji: '⏸', label: 'Sem vendas',        nivel: 'bad' },
}

// Offers of one month, with phase, tax and margin.
export function ofertasDoMes(offers, mes, catalog, cfg, fasesSalvas) {
  const rows = offers.filter(o => o.month_number === mes)
  return rankOffers(rows, catalog).map(agg => {
    const { taxa, origem } = taxaDaOferta(agg.key, offers, cfg)
    return { key: agg.key, name: agg.name, fase: faseDe(agg.key, fasesSalvas), taxa, taxaOrigem: origem, ...linhaOferta(agg, taxa, cfg.meta_margem) }
  })
}

const somaLinhas = linhas => {
  const receita = linhas.reduce((a, l) => a + l.receita, 0)
  const investido = linhas.reduce((a, l) => a + l.investido, 0)
  const impostos = linhas.reduce((a, l) => a + l.impostos, 0)
  const lucro = receita - investido - impostos
  return { receita, investido, impostos, lucro, margem: div(lucro, receita), roas: div(receita, investido), vendas: linhas.reduce((a, l) => a + l.vendas, 0) }
}

// Vault balance at the end of month `mes` (all movements up to it).
export function saldoCofre(movs, cofre, mes = 12) {
  return movs.filter(m => m.cofre === cofre && mesDe(m.data) <= mes)
    .reduce((a, m) => a + (m.tipo === 'saque' ? -1 : 1) * n(m.valor), 0)
}

// Months sorted, with the company numbers already as numbers.
export function mesesOrdenados(months) {
  return [...months].sort((a, b) => a.month_number - b.month_number).map(m => ({
    ...m,
    receita_total: n(m.receita_total), lucro_bruto: n(m.lucro_bruto), lucro_liquido: n(m.lucro_liquido),
    investido_ads: n(m.investido_ads), despesas_fixas: n(m.despesas_fixas), despesas_variaveis: n(m.despesas_variaveis),
    iof: n(m.iof), imposto: n(m.imposto),
  }))
}

// Company indicators of one month row.
export function indicadores(m, cfg, saldoReserva = 0) {
  const R = m.receita_total, LB = m.lucro_bruto, LL = m.lucro_liquido
  const F = m.despesas_fixas, V = m.despesas_variaveis, PL = cfg.pro_labore
  const margemBruta = div(LB, R)
  const resultadoPL = LL - PL
  const custoMensal = F + V + PL
  const pontoEquilibrio = margemBruta > 0 ? custoMensal / margemBruta : null
  return {
    receita: R, lucroBruto: LB, lucroLiquido: LL, fixas: F, variaveis: V, proLabore: PL,
    margemBruta,
    margemLiquida: div(LL, R),
    resultadoPL,
    margemFinal: div(resultadoPL, R),
    custoMensal,
    pontoEquilibrio,
    margemSeguranca: pontoEquilibrio == null ? null : div(R - pontoEquilibrio, R),
    saldoReserva,
    coberturaMeses: div(saldoReserva, custoMensal),
    impostos: m.iof + m.imposto,
  }
}

// ── Fases: sugestões (quem confirma é você) ─────────────────────────────────
function historicoOferta(offers, key, cfg) {
  const { taxa } = taxaDaOferta(key, offers, cfg)
  const porMes = new Map()
  for (const r of offers.filter(o => offerKey(o.offer_name) === key)) {
    if (!porMes.has(r.month_number)) porMes.set(r.month_number, [])
    porMes.get(r.month_number).push(r)
  }
  return new Map([...porMes.entries()].map(([mes, rs]) => {
    const agg = rankOffers(rs, [])[0]
    return [mes, linhaOferta(agg, taxa, cfg.meta_margem)]
  }))
}

// Consecutive months (ending at `mes`, going back through months that
// exist in the sheet) where `cond` holds.
function mesesSeguidos(hist, meses, mes, cond) {
  let k = 0
  for (const m of [...meses].filter(x => x <= mes).sort((a, b) => b - a)) {
    const l = hist.get(m)
    if (l && cond(l)) k++
    else break
  }
  return k
}

export function sugestaoFase(o, offers, meses, mes, cfg) {
  const c = cfg.criterios, meta = cfg.meta_margem
  const hist = historicoOferta(offers, o.key, cfg)
  if (o.fase === 'teste') {
    const ok = o.roas != null && o.roasMin != null && o.roas >= o.roasMin && o.vendas >= c.teste_vendas_min
    return ok ? { para: 'pre_escala', motivo: `ROAS ${o.roas.toFixed(2)}× ≥ mínimo ${o.roasMin.toFixed(2)}× com ${o.vendas} vendas no mês.` } : null
  }
  if (o.fase === 'pre_escala') {
    const k = mesesSeguidos(hist, meses, mes, l => l.margem != null && l.margem >= meta && l.receita >= c.pre_receita_min)
    return {
      progresso: Math.min(k, c.pre_meses), alvo: c.pre_meses,
      ...(k >= c.pre_meses ? { para: 'validada', motivo: `Margem ≥ ${Math.round(meta * 100)}% com receita ≥ R$ ${c.pre_receita_min} por ${k} meses seguidos.` } : {}),
    }
  }
  if (o.fase === 'validada') {
    const k = mesesSeguidos(hist, meses, mes, l => l.margem != null && l.margem < meta)
    return k >= c.validada_meses_alerta ? { alerta: `Oferta validada perdendo força: margem abaixo da meta por ${k} meses seguidos.` } : null
  }
  return null
}

// Validated offer in loss for `k` months in a row (rule 5 of the diagnosis).
export function validadasEmPrejuizo(ofertas, offers, meses, mes, cfg, k = 2) {
  return ofertas.filter(o => o.fase === 'validada').filter(o => {
    const hist = historicoOferta(offers, o.key, cfg)
    return mesesSeguidos(hist, meses, mes, l => l.receita > 0 ? l.lucro < 0 : l.investido > 0) >= k
  })
}

// ── Mês completo ────────────────────────────────────────────────────────────
export function analisarMes({ months, offers, cfg, fasesSalvas = {}, retiradas = [], cofres = [], mes }) {
  const meses = mesesOrdenados(months)
  const m = meses.find(x => x.month_number === mes)
  if (!m) return null
  const idx = meses.indexOf(m)
  const anterior = idx > 0 ? meses[idx - 1] : null
  const catalog = offerCatalog(offers)
  const numerosMeses = meses.map(x => x.month_number)

  const saldoReserva = saldoCofre(cofres, 'reserva', mes)
  const saldoInvest = saldoCofre(cofres, 'investimento', mes)
  const ind = indicadores(m, cfg, saldoReserva)

  // Offers: paused ones leave the month's offer calculations (history stays).
  const todas = ofertasDoMes(offers, mes, catalog, cfg, fasesSalvas)
    .map(o => ({ ...o, share: div(o.receita, ind.receita) }))
  const ativas = todas.filter(o => o.fase !== 'pausada')
  const porFase = f => ativas.filter(o => o.fase === f)
  const validadas = porFase('validada'), pre = porFase('pre_escala'), testes = porFase('teste')
  const pausadas = todas.filter(o => o.fase === 'pausada')
  for (const o of ativas) o.sugestao = sugestaoFase(o, offers, numerosMeses, mes, cfg)

  const totValidadas = somaLinhas(validadas)
  const totPre = somaLinhas(pre)
  const totTestes = somaLinhas(testes)
  const gastoTestes = totTestes.investido + totTestes.impostos

  // Withdrawals of the month.
  const retMes = retiradas.filter(r => mesDe(r.data) === mes)
  const porTipo = Object.fromEntries(TIPOS_RETIRADA.map(t => [t.id, retMes.filter(r => r.tipo === t.id).reduce((a, r) => a + n(r.valor), 0)]))
  const totalRetirado = retMes.reduce((a, r) => a + n(r.valor), 0)
  const antecipacoesAbertas = retiradas.filter(r => r.tipo === 'antecipacao' && r.compensada_mes == null)
  const totalAbertas = antecipacoesAbertas.reduce((a, r) => a + n(r.valor), 0)

  // Expenses vs previous month.
  const varFixas = anterior ? div(ind.fixas - anterior.despesas_fixas, anterior.despesas_fixas) : null
  const varVariaveis = anterior ? div(ind.variaveis - anterior.despesas_variaveis, anterior.despesas_variaveis) : null

  const concentradas = ativas.filter(o => o.share != null && o.share > 0.7)

  return {
    mes: m, anterior, ind, saldoReserva, saldoInvest,
    metaReserva: cfg.meta_reserva_meses * ind.custoMensal,
    geracaoCaixa: ind.lucroLiquido - totalRetirado,
    ofertas: todas, ativas, validadas, pre, testes, pausadas,
    totAtivas: somaLinhas(ativas), totValidadas, totPre, totTestes, gastoTestes,
    retMes, porTipo, totalRetirado, antecipacoesAbertas, totalAbertas,
    despesas: {
      fixas: ind.fixas, variaveis: ind.variaveis,
      pctFixas: div(ind.fixas, ind.receita), pctVariaveis: div(ind.variaveis, ind.receita),
      varFixas, varVariaveis, alertaFixas: varFixas != null && varFixas > 0.10,
    },
    concentradas,
    validadasPrejuizo: validadasEmPrejuizo(validadas, offers, numerosMeses, mes, cfg, 2),
  }
}

// Monthly series for the charts.
export function serieMensal(months, cfg, cofres) {
  return mesesOrdenados(months).map(m => {
    const i = indicadores(m, cfg)
    return { mes: m.month_number, nome: m.month_name, resultadoPL: i.resultadoPL, margemBruta: i.margemBruta, lucroLiquido: i.lucroLiquido, reserva: saldoCofre(cofres, 'reserva', m.month_number) }
  })
}

// ── Diagnóstico (regras fixas, sem IA) ──────────────────────────────────────
// ✅ = peso cheio, ⚠️ = metade, ❌ = zero. Total = 100.
const pct = v => `${(v * 100).toFixed(1).replace('.', ',')}%`
const brl = v => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// Rounded down so "1,0 mês" never shows for 0,96 (which fails the 1-month check).
export const mesesTxt = cob => { const v = Math.floor((cob ?? 0) * 10) / 10; return `${v.toFixed(1).replace('.', ',')} ${v === 1 ? 'mês' : 'meses'}` }

export function diagnostico(a, cfg, serie) {
  const i = a.ind, meta = cfg.meta_margem
  const R = []
  const add = (id, titulo, peso, nivel, texto, fazer) => R.push({ id, titulo, peso, nivel, texto, fazer, pontos: nivel === 'ok' ? peso : nivel === 'warn' ? peso / 2 : 0 })

  add(1, 'Resultado após pró-labore positivo', 20, i.resultadoPL > 0 ? 'ok' : 'bad',
    `Sobrou ${brl(i.resultadoPL)} depois das despesas e do seu salário.`,
    i.resultadoPL > 0 ? 'Mantenha: é o que mostra que a empresa se paga.' : 'Corte despesas, aumente a margem das ofertas ou reveja o valor do pró-labore.')

  add(2, `Margem bruta ≥ ${pct(meta)}`, 15, i.margemBruta != null && i.margemBruta >= meta ? 'ok' : i.margemBruta > 0 ? 'warn' : 'bad',
    `Margem bruta de ${i.margemBruta == null ? '—' : pct(i.margemBruta)}.`,
    i.margemBruta >= meta ? 'Continue escalando o que tem margem.' : 'Reduza o custo por venda (CPA) ou suba o ticket das ofertas com margem baixa.')

  const ms = i.margemSeguranca
  add(3, 'Margem de segurança ≥ 20%', 15, ms != null && ms >= 0.2 ? 'ok' : ms != null && ms >= 0 ? 'warn' : 'bad',
    ms == null ? 'Sem margem bruta positiva, não há ponto de equilíbrio.' : `A receita pode cair ${pct(Math.max(0, ms))} antes de dar prejuízo.`,
    ms != null && ms >= 0.2 ? 'Boa folga para meses ruins.' : 'Aumente a receita ou reduza custos fixos para ter mais folga.')

  const cob = i.coberturaMeses ?? 0
  add(4, `Reserva ≥ ${cfg.meta_reserva_meses} meses de custo`, 15, cob >= cfg.meta_reserva_meses ? 'ok' : cob >= 1 ? 'warn' : 'bad',
    `A reserva cobre ${mesesTxt(cob)} de custo (${brl(a.saldoReserva)}).`,
    cob >= cfg.meta_reserva_meses ? 'Reserva em dia.' : `Separe parte do lucro todo mês até chegar a ${brl(a.metaReserva)}.`)

  add(5, 'Nenhuma oferta validada em prejuízo por 2 meses seguidos', 10, a.validadasPrejuizo.length === 0 ? 'ok' : 'bad',
    a.validadasPrejuizo.length === 0 ? 'Todas as validadas se pagaram.' : `Em prejuízo: ${a.validadasPrejuizo.map(o => o.name).join(', ')}.`,
    a.validadasPrejuizo.length === 0 ? 'Siga acompanhando mês a mês.' : 'Reveja criativos e orçamento ou mude a fase dessas ofertas.')

  const conc = a.concentradas[0]
  add(6, 'Nenhuma oferta acima de 70% do faturamento', 5, conc ? 'bad' : 'ok',
    conc ? `${conc.name} é ${pct(conc.share)} do faturamento.` : 'Faturamento distribuído entre as ofertas.',
    conc ? 'Leve outra oferta a Validada para depender menos de uma só.' : 'Bom: menos risco se uma oferta cair.')

  const pf = div(i.fixas, i.receita)
  add(7, 'Despesas fixas ≤ 15% da receita', 5, pf != null && pf <= 0.15 ? 'ok' : 'bad',
    `As fixas são ${pf == null ? '—' : pct(pf)} da receita.`,
    pf != null && pf <= 0.15 ? 'Custos fixos sob controle.' : 'Cancele assinaturas e ferramentas que não trazem retorno.')

  add(8, 'Antecipações em aberto ≤ resultado após pró-labore', 10, a.totalAbertas <= Math.max(0, i.resultadoPL) ? 'ok' : 'bad',
    `Em aberto: ${brl(a.totalAbertas)} · resultado após pró-labore: ${brl(i.resultadoPL)}.`,
    a.totalAbertas <= Math.max(0, i.resultadoPL) ? 'O lucro do mês dá conta de compensar.' : 'Evite novas antecipações e compense as abertas com o lucro dos próximos meses.')

  // Rule 9 lost its 5 points to the test-budget rule (kept as information).
  const ult = serie.filter(s => s.mes <= a.mes.month_number).slice(-3)
  const queda = ult.length === 3 && ult[0].lucroLiquido > ult[1].lucroLiquido && ult[1].lucroLiquido > ult[2].lucroLiquido
  add(9, 'Lucro líquido dos últimos 3 meses não está em queda contínua', 0, ult.length < 3 ? 'warn' : queda ? 'bad' : 'ok',
    ult.length < 3 ? 'Ainda não há 3 meses para comparar.' : `${ult.map(s => `${s.nome.slice(0, 3)} ${brl(s.lucroLiquido)}`).join(' → ')}.`,
    queda ? 'Descubra o que mudou: oferta caindo, CPA subindo ou despesa nova.' : 'Sem tendência de queda.')

  add(10, 'Gasto com testes dentro do orçamento', 5, a.gastoTestes <= cfg.orcamento_testes ? 'ok' : 'bad',
    `Testes: ${brl(a.gastoTestes)} de ${brl(cfg.orcamento_testes)}.`,
    a.gastoTestes <= cfg.orcamento_testes ? 'Testando com disciplina.' : 'Pause os testes piores ou aumente o orçamento de propósito, não por acaso.')

  const nota = Math.round(R.reduce((s, r) => s + r.pontos, 0))
  const cor = nota >= 75 ? 'verde' : nota >= 50 ? 'amarelo' : 'vermelho'
  let frase
  if (i.resultadoPL < 0) frase = 'Empresa no vermelho: o lucro não cobre as despesas e o seu salário.'
  else if (i.margemFinal != null && i.margemFinal < 0.05) frase = 'Empresa no limite: paga suas contas e seu salário, mas não está gerando sobra.'
  else if (nota >= 75) frase = 'Empresa saudável: paga as contas, o seu salário e ainda gera sobra.'
  else frase = 'Empresa estável, com pontos de atenção: veja os itens abaixo.'
  return { nota, cor, frase, regras: R }
}

// ── Textos dos ⓘ ────────────────────────────────────────────────────────────
export const INFO = {
  margemBruta: { oque: 'Quanto sobra de cada R$ 1 vendido depois de pagar anúncios e impostos.', serve: 'Mostra se as ofertas, juntas, dão lucro antes das despesas da empresa.', calculo: 'Lucro bruto ÷ Receita total', meta: 'Igual ou acima da meta de margem (padrão 30%).' },
  margemLiquida: { oque: 'Quanto sobra de cada R$ 1 vendido depois de pagar também as despesas fixas e variáveis.', serve: 'Mostra se a empresa inteira dá lucro.', calculo: 'Lucro líquido ÷ Receita total', meta: 'Positiva; quanto maior, melhor.' },
  resultadoPL: { oque: 'O que sobra depois de pagar tudo, inclusive o seu salário (pró-labore).', serve: 'É o número que diz se a empresa se sustenta e ainda paga você.', calculo: 'Lucro líquido − Pró-labore', meta: 'Acima de zero todo mês.' },
  margemFinal: { oque: 'O resultado após pró-labore em porcentagem da receita.', serve: 'Compara meses com receitas diferentes.', calculo: 'Resultado após pró-labore ÷ Receita total', meta: 'Acima de 5% para ter sobra de verdade.' },
  pontoEquilibrio: { oque: 'A receita mínima do mês para não ter prejuízo, já contando o seu salário.', serve: 'Diz quanto você precisa vender só para empatar.', calculo: '(Despesas fixas + Despesas variáveis + Pró-labore) ÷ Margem bruta geral', meta: 'Receita do mês bem acima desse valor.' },
  margemSeguranca: { oque: 'Quanto a receita pode cair antes de chegar ao ponto de equilíbrio.', serve: 'Mede a folga da empresa para um mês ruim.', calculo: '(Receita − Ponto de equilíbrio) ÷ Receita', meta: '20% ou mais.' },
  reserva: { oque: 'Dinheiro guardado para emergências e quantos meses de custo ele paga.', serve: 'Garante que a empresa sobrevive a meses sem venda.', calculo: 'Meses de cobertura = Saldo da reserva ÷ (Despesas fixas + variáveis + Pró-labore)', meta: 'A meta de meses das configurações (padrão 3).' },
  geracaoCaixa: { oque: 'Quanto dinheiro ficou na empresa no mês depois de todas as suas retiradas.', serve: 'Mostra se você está tirando mais do que a empresa gera.', calculo: 'Lucro líquido − todas as retiradas do mês (pró-labore + antecipações + distribuições)', meta: 'Positiva: a empresa acumula caixa.' },
  resValidadas: { oque: 'Lucro das ofertas validadas (as que já provaram dar margem).', serve: 'É a base de lucro com que a empresa pode contar.', calculo: 'Soma de (Receita − Investido − Impostos) das ofertas Validadas', meta: 'Positivo e crescendo.' },
  resPre: { oque: 'Lucro das ofertas em pré-escala (aumentando o orçamento).', serve: 'Mostra se as próximas validadas estão no caminho.', calculo: 'Soma de (Receita − Investido − Impostos) das ofertas em Pré-escala', meta: 'Perto de zero ou positivo.' },
  custoTestes: { oque: 'Resultado das ofertas em teste: normalmente um custo.', serve: 'Separa o dinheiro de testes do lucro do negócio.', calculo: 'Soma de (Receita − Investido − Impostos) das ofertas em Teste', meta: 'Prejuízo dentro do orçamento de testes.' },
  orcamentoTestes: { oque: 'Quanto você gastou com ofertas em teste no mês, contra o limite que definiu.', serve: 'Evita que testes comam o lucro sem você perceber.', calculo: 'Investido + Impostos das ofertas em Teste', meta: 'Abaixo do orçamento (padrão R$ 500).' },
  receita: { oque: 'Tudo o que a oferta vendeu no mês.', serve: 'Base de todos os cálculos de margem.', calculo: 'Receita da oferta na planilha', meta: '—' },
  investido: { oque: 'Quanto foi gasto em anúncios na oferta.', serve: 'É o principal custo da oferta.', calculo: 'Investido da oferta na planilha', meta: 'O menor possível para a mesma receita.' },
  impostos: { oque: 'Impostos sobre os anúncios: IOF + spread (7,64%) ou PIS/COFINS e ISS (12,15%).', serve: 'Entram no custo real da oferta.', calculo: 'IOF + Imposto 12,15% lidos da aba da oferta', meta: '—' },
  lucro: { oque: 'O que a oferta deixou depois de anúncios e impostos.', serve: 'Diz se a oferta se paga.', calculo: 'Receita − Investido − Impostos', meta: 'Positivo.' },
  margemOferta: { oque: 'Quanto sobra de cada R$ 1 que a oferta vendeu.', serve: 'Compara ofertas de tamanhos diferentes.', calculo: '(Receita − Investido − Impostos) ÷ Receita', meta: 'Igual ou acima da meta de margem (padrão 30%).' },
  roas: { oque: 'Quantos reais voltam em vendas para cada R$ 1 em anúncio.', serve: 'Mede a eficiência dos anúncios.', calculo: 'Receita ÷ Investido', meta: 'Igual ou acima do ROAS mínimo.' },
  roasMin: { oque: 'O ROAS que a oferta precisa ter para bater a meta de margem.', serve: 'É a régua para decidir se vale escalar.', calculo: '(1 + taxa sobre anúncio) ÷ (1 − meta de margem)', meta: 'ROAS atual igual ou acima dele.' },
  status: { oque: 'Situação da oferta no mês.', serve: 'Mostra de relance quem precisa de atenção.', calculo: '✅ margem ≥ meta · ⚠️ entre 0 e a meta · ❌ margem negativa · ⏸ investiu e não vendeu', meta: '✅' },
  share: { oque: 'Quanto do faturamento da empresa veio desta oferta.', serve: 'Mostra se a empresa depende demais de uma oferta.', calculo: 'Receita da oferta ÷ Receita total da empresa', meta: 'Nenhuma acima de 70%.' },
  fixas: { oque: 'Custos que existem todo mês, vendendo ou não (ferramentas, contador…).', serve: 'Quanto menores, mais fácil dar lucro.', calculo: 'Total das despesas fixas da planilha', meta: 'Até 15% da receita; não subir mais de 10% de um mês para outro.' },
  variaveis: { oque: 'Custos que mudam com o volume de vendas.', serve: 'Mostra quanto o crescimento custa.', calculo: 'Total das despesas variáveis da planilha', meta: 'Crescer menos que a receita.' },
  retiradas: { oque: 'Tudo o que você tirou da empresa no mês.', serve: 'Separa salário de adiantamentos e distribuição de lucro.', calculo: 'Soma das retiradas com data no mês', meta: 'Retiradas extras só com lucro que sobrou.' },
  abertas: { oque: 'Antecipações que ainda não foram compensadas com o lucro de algum mês.', serve: 'É uma dívida da empresa com ela mesma.', calculo: 'Soma das antecipações sem mês de compensação', meta: 'Zero, ou menor que o resultado após pró-labore.' },
}
