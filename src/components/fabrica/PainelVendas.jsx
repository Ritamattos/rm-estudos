// Tela "Vendas" da Fábrica: fundo preto, cartões com mini-gráficos dourados à
// esquerda, a Terra girando à direita e o gráfico grande embaixo.
// Números da mesma planilha da aba Dados (rm_financial_data por mês e
// rm_financial_offers por oferta). A planilha é mensal, então os gráficos
// são por mês (não por hora).
import { useMemo, useState, useId } from 'react'
import { brl } from '../../lib/fabrica'
import Globo from './Globo'
import s from './Fabrica.module.css'

const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const semAcento = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const n = v => Number(v) || 0
const div = (a, b) => (b > 0 ? a / b : null)
const roasTxt = v => (v == null ? '—' : v.toFixed(2).replace('.', ','))

// Caminho suave (Catmull-Rom → Bézier) pelos pontos.
function caminho(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : ''
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`
  }
  return d
}

function Area({ valores, rotulos, destaque = -1, alto = 54, eixo = false, formato = v => v }) {
  const id = useId().replace(/:/g, '')
  const W = 300, H = alto, pad = eixo ? 18 : 4
  const vs = valores.map(v => (v == null ? 0 : v))
  const max = Math.max(...vs, 0) || 1
  const pts = vs.map((v, i) => [vs.length === 1 ? W / 2 : (i / (vs.length - 1)) * W, H - pad - (v / max) * (H - pad - 6)])
  const linha = caminho(pts)
  const area = pts.length ? `${linha} L${pts.at(-1)[0]},${H - pad} L${pts[0][0]},${H - pad} Z` : ''
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={eixo ? s.areaGrande : s.spark} aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f5a524" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#f5a524" stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#g${id})`} />}
      {linha && <path d={linha} fill="none" stroke="#f5b041" strokeWidth={eixo ? 2 : 1.6} vectorEffect="non-scaling-stroke" className={s.linhaOuro} />}
      {pts.map((p, i) => (eixo || i === destaque) && (
        <circle key={i} cx={p[0]} cy={p[1]} r={i === destaque ? 3.2 : 2.2} fill={i === destaque ? '#fff3d1' : '#f5b041'} vectorEffect="non-scaling-stroke">
          <title>{`${rotulos[i]}: ${formato(valores[i])}`}</title>
        </circle>
      ))}
      {eixo && rotulos.map((r, i) => (
        <text key={r + i} x={pts[i][0]} y={H - 4} className={s.eixoTxt} textAnchor={i === 0 ? 'start' : i === rotulos.length - 1 ? 'end' : 'middle'}>{r}</text>
      ))}
    </svg>
  )
}

const ABAS = [
  { id: 'lucro', label: 'Lucro', fmt: brl },
  { id: 'vendas', label: 'Vendas', fmt: v => (v == null ? '—' : String(Math.round(v))) },
  { id: 'receita', label: 'Faturamento', fmt: brl },
  { id: 'investido', label: 'Gasto', fmt: brl },
  { id: 'roas', label: 'ROAS', fmt: roasTxt },
]

export default function PainelVendas({ meses, ofertasPlanilha, pontos = [] }) {
  const nomes = useMemo(() => [...new Set(ofertasPlanilha.map(o => o.offer_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [ofertasPlanilha])
  const [oferta, setOferta] = useState('')
  const [aba, setAba] = useState('lucro')

  // Série mês a mês (só meses com algum dado).
  const serie = useMemo(() => {
    const porMes = new Map()
    const linha = m => { if (!porMes.has(m)) porMes.set(m, { mes: m, receita: 0, investido: 0, vendas: 0, bruto: 0, liquido: oferta ? null : 0 }); return porMes.get(m) }
    if (oferta) {
      for (const o of ofertasPlanilha) if (semAcento(o.offer_name) === semAcento(oferta)) {
        const l = linha(o.month_number); l.receita += n(o.receita_total); l.investido += n(o.investido); l.vendas += n(o.vendas); l.bruto += n(o.lucro_bruto)
      }
    } else {
      for (const m of meses) { const l = linha(m.month_number); l.receita += n(m.receita_total); l.investido += n(m.investido_ads); l.bruto += n(m.lucro_bruto); l.liquido += n(m.lucro_liquido) }
      for (const o of ofertasPlanilha) linha(o.month_number).vendas += n(o.vendas)
    }
    return [...porMes.values()].filter(l => l.receita || l.investido || l.vendas || l.bruto || l.liquido).sort((a, b) => a.mes - b.mes)
      .map(l => ({ ...l, lucro: l.liquido ?? l.bruto, roas: div(l.receita, l.investido), cpa: div(l.investido, l.vendas), rotulo: MES[(l.mes - 1) % 12] || String(l.mes) }))
  }, [meses, ofertasPlanilha, oferta])

  const [mesSel, setMesSel] = useState('')
  const mes = mesSel === '' ? serie.at(-1)?.mes ?? null : mesSel === 'ano' ? null : Number(mesSel)
  const atual = mes == null
    ? serie.reduce((t, l) => ({ receita: t.receita + l.receita, investido: t.investido + l.investido, vendas: t.vendas + l.vendas, bruto: t.bruto + l.bruto, lucro: t.lucro + l.lucro }), { receita: 0, investido: 0, vendas: 0, bruto: 0, lucro: 0 })
    : serie.find(l => l.mes === mes) || { receita: 0, investido: 0, vendas: 0, bruto: 0, lucro: 0 }
  const roas = div(atual.receita, atual.investido), cpa = div(atual.investido, atual.vendas)
  const idx = mes == null ? -1 : serie.findIndex(l => l.mes === mes)
  const rotulos = serie.map(l => l.rotulo)
  const sincronizado = meses.map(m => m.synced_at).filter(Boolean).sort().at(-1)
  const nomeMes = mes == null ? 'ano todo' : (meses.find(m => m.month_number === mes)?.month_name || rotulos[idx] || '')
  const abaAtual = ABAS.find(a => a.id === aba)

  // Lucro no topo: líquido para todas as ofertas (como na aba Dados); por
  // oferta a planilha só tem o bruto.
  const lucroCartao = oferta
    ? { rot: 'Lucro bruto', val: brl(atual.bruto), sub: 'a planilha não tem lucro líquido por oferta', num: atual.bruto }
    : { rot: 'Lucro líquido', val: brl(atual.lucro), sub: `lucro bruto ${brl(atual.bruto)}`, num: atual.lucro }
  const cartoes = [
    { ...lucroCartao, lucro: true, serie: serie.map(l => l.lucro), fmt: brl },
    { rot: 'Faturamento e vendas', val: brl(atual.receita), sub: `${atual.vendas} ${atual.vendas === 1 ? 'venda' : 'vendas'}`, serie: serie.map(l => l.receita), fmt: brl },
    { rot: 'Investimento', val: brl(atual.investido), sub: 'gasto em anúncios', serie: serie.map(l => l.investido), fmt: brl },
    { rot: 'ROAS', val: roasTxt(roas), sub: 'faturamento ÷ investimento', serie: serie.map(l => l.roas), fmt: roasTxt },
    { rot: 'Custo por compra', val: brl(cpa), sub: 'gasto ÷ compras', serie: serie.map(l => l.cpa), fmt: brl },
  ]

  return (
    <section className={s.vendas} aria-label="Vendas">
      <header className={s.vendasTopo}>
        <div>
          <span className={s.vendasMicro}>PLANILHA · {oferta || 'TODAS AS OFERTAS'} · {nomeMes.toUpperCase()}</span>
          <h3 className={s.vendasTitulo}>Vendas</h3>
        </div>
        <div className={s.vendasFiltros}>
          <select className={s.vendasSelect} value={oferta} onChange={e => setOferta(e.target.value)} aria-label="Oferta">
            <option value="">Todas as ofertas</option>
            {nomes.map(nm => <option key={nm} value={nm}>{nm}</option>)}
          </select>
          <select className={s.vendasSelect} value={mesSel} onChange={e => setMesSel(e.target.value)} aria-label="Período">
            <option value="">Último mês</option>
            <option value="ano">Ano todo</option>
            {serie.map(l => <option key={l.mes} value={l.mes}>{meses.find(m => m.month_number === l.mes)?.month_name || l.rotulo}</option>)}
          </select>
        </div>
      </header>

      <div className={s.vendasCorpo}>
        <div className={s.vendasCartoes}>
          {cartoes.map(c => (
            <div key={c.rot} className={`${s.vCartao} ${c.lucro ? s.vCartaoLucro : ''}`}>
              <span className={s.vRot}>{c.rot}</span>
              <span className={`${s.vVal} ${c.lucro ? (c.num < 0 ? s.vNeg : s.vPos) : ''}`}>{c.val}</span>
              <span className={s.vSub}>{c.sub}</span>
              <Area valores={c.serie} rotulos={rotulos} destaque={idx} formato={c.fmt} />
            </div>
          ))}
        </div>

        <div className={s.vendasMapa}>
          <Globo pontos={pontos} className={s.globo} />
          <p className={s.vendasLegenda}>
            <span className={s.legPonto} /> venda no período · local do comprador
            {pontos.length === 0 && <> — as vendas pelo WhatsApp não têm local; os pontos aparecem quando a Hotmart mandar a cidade</>}
          </p>
          <div className={s.vGrafico}>
            <div className={s.vGraficoTopo}>
              <div>
                <span className={s.vRot}>Resultado por mês</span>
                <span className={s.vSub}>{oferta || 'todas as ofertas'} · cada ponto é um mês da planilha</span>
              </div>
              <div className={s.vAbas} role="tablist">
                {ABAS.map(a => (
                  <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} className={aba === a.id ? s.vAbaOn : ''} onClick={() => setAba(a.id)}>{a.label}</button>
                ))}
              </div>
            </div>
            {serie.length
              ? <Area valores={serie.map(l => l[aba])} rotulos={rotulos} destaque={idx} eixo alto={120} formato={abaAtual.fmt} />
              : <p className={s.vSub}>Sem dados na planilha ainda.</p>}
          </div>
        </div>
      </div>
      <footer className={s.vendasRodape}>
        {sincronizado ? `Planilha sincronizada em ${new Date(sincronizado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · para atualizar, use o botão Atualizar da aba Dados` : 'A planilha ainda não foi sincronizada (aba Dados › Atualizar).'}
      </footer>
    </section>
  )
}
