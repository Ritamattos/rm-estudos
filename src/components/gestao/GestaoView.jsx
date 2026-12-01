// Gestão: the whole screen. Receives the loaded data (`fin` = spreadsheet,
// read-only; `ges` = the Gestão records and actions) so it can be rendered
// with any data source.
import { useState, useEffect, useMemo } from 'react'
import { RefreshCw, Stethoscope, Settings, ChevronDown, AlertTriangle, TrendingUp } from 'lucide-react'
import {
  configEfetiva, analisarMes, serieMensal, diagnostico, mesesOrdenados, mesesTxt,
  FASES, FASE, STATUS,
} from '../../lib/gestao'
import { offerCatalog } from '../../lib/offers'
import Info from './Info'
import Retiradas from './Retiradas'
import Cofres from './Cofres'
import Configuracoes from './Configuracoes'
import DiagnosticoPainel from './DiagnosticoPainel'
import Graficos from './Graficos'
import PreEscalaSemanas from './PreEscalaSemanas'
import AvisoMigracao from './AvisoMigracao'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

export const brl = v => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
export const pct = (v, dig = 1) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(dig).replace('.', ',')}%`)
export const xx = v => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2).replace('.', ',')}×`)
const sinal = v => (v < 0 ? d.lossText : v > 0 ? d.profitText : '')

function Card({ label, info, value, sub, tone, destaque, children }) {
  return (
    <div className={`${d.card} ${destaque ? d.cardHighlight : ''} ${tone === 'bad' ? d.cardLoss : tone === 'good' ? d.cardProfit : ''}`}>
      <span className={s.cardHead}><span className={d.cardLabel}>{label}</span><Info id={info} title={label} /></span>
      <span className={`${d.cardValue} ${destaque ? s.cardValueBig : ''}`}>{value}</span>
      {sub && <span className={s.cardSub}>{sub}</span>}
      {children}
    </div>
  )
}

function FaseSelect({ oferta, ges }) {
  const [erro, setErro] = useState(null)
  async function mudar(nova) {
    const res = await ges.setFase(oferta.key, nova, oferta.fase)
    setErro(res?.error ? 'Não salvou. Rode a migration 024.' : null)
  }
  return (
    <span className={s.faseCell}>
      <select className={s.faseSelect} value={oferta.fase} onChange={e => mudar(e.target.value)} aria-label={`Fase de ${oferta.name}`} disabled={ges.semTabelas}>
        {FASES.map(f => <option key={f.id} value={f.id}>{f.emoji} {f.label}</option>)}
      </select>
      {erro && <small className={d.lossText}>{erro}</small>}
    </span>
  )
}

// Suggested phase change: you confirm.
function Sugestao({ oferta, ges }) {
  const sg = oferta.sugestao
  if (!sg) return null
  if (sg.alerta) return <div className={`${s.alerta} ${s.alertaWarn}`}><AlertTriangle size={14} /> {oferta.name}: {sg.alerta}</div>
  if (!sg.para) return null
  async function aplicar() {
    if (!confirm(`Mudar ${oferta.name} de ${FASE[oferta.fase].label} para ${FASE[sg.para].label}?`)) return
    await ges.setFase(oferta.key, sg.para, oferta.fase)
  }
  return (
    <div className={`${s.alerta} ${s.alertaOk}`}>
      <span>💡 <strong>{oferta.name}</strong> pode ir para {FASE[sg.para].emoji} {FASE[sg.para].label}: {sg.motivo}</span>
      <button type="button" className={s.btnSm} onClick={aplicar} disabled={ges.semTabelas}>Confirmar mudança</button>
    </div>
  )
}

function StatusTag({ status }) {
  if (!status) return <span className={s.muted}>—</span>
  const st = STATUS[status]
  return <span className={`${s.tag} ${s[`tag_${st.nivel}`]}`}>{st.emoji} {st.label}</span>
}

function TabelaValidadas({ a, ges, meta }) {
  const linhas = a.validadas
  const th = (label, info) => <th className={s.num}><span className={s.thInfo}>{label}<Info id={info} title={label} /></span></th>
  const total = (t, label, sub) => (
    <tr className={s.totalRow}>
      <td><strong>{label}</strong>{sub && <small className={s.cellSub}>{sub}</small>}</td>
      <td className={s.num}>{brl(t.receita)}</td>
      <td className={s.num}>{brl(t.investido)}</td>
      <td className={s.num}>{brl(t.impostos)}</td>
      <td className={`${s.num} ${sinal(t.lucro)}`}>{brl(t.lucro)}</td>
      <td className={`${s.num} ${t.margem < 0 ? d.lossText : ''}`}>{pct(t.margem)}</td>
      <td className={s.num}>{xx(t.roas)}</td>
      <td className={s.num}>—</td>
      <td></td>
    </tr>
  )
  return (
    <div className={d.tableWrap}>
      <table className={d.table}>
        <thead>
          <tr>
            <th>Oferta</th>
            {th('Receita', 'receita')}{th('Investido', 'investido')}{th('Impostos', 'impostos')}{th('Lucro', 'lucro')}
            {th('Margem %', 'margemOferta')}{th('ROAS atual', 'roas')}{th('ROAS mín. p/ meta', 'roasMin')}
            <th><span className={s.thInfo}>Status<Info id="status" title="Status" /></span></th>
          </tr>
        </thead>
        <tbody>
          {linhas.length === 0 && <tr><td colSpan={9} className={s.muted}>Nenhuma oferta validada com movimento neste mês.</td></tr>}
          {linhas.map(o => (
            <tr key={o.key}>
              <td className={s.ofertaCell}>
                <strong>{o.name}</strong>
                <FaseSelect oferta={o} ges={ges} />
              </td>
              <td className={s.num}>
                {brl(o.receita)}
                <small className={`${s.cellSub} ${o.share > 0.7 ? d.lossText : ''}`} title="% do faturamento da empresa">{pct(o.share)} do fat.</small>
              </td>
              <td className={s.num}>{brl(o.investido)}</td>
              <td className={s.num} title={`Taxa ${pct(o.taxa, 2)} (${o.taxaOrigem === 'config' ? 'configurada' : o.taxaOrigem === 'planilha' ? 'pela planilha' : 'padrão'})`}>{brl(o.impostos)}</td>
              <td className={`${s.num} ${sinal(o.lucro)}`}>{brl(o.lucro)}</td>
              <td className={`${s.num} ${o.margem != null && o.margem < meta ? (o.margem < 0 ? d.lossText : s.warnText) : ''}`}>{pct(o.margem)}</td>
              <td className={`${s.num} ${o.roas != null && o.roasMin != null && o.roas < o.roasMin ? s.warnText : ''}`}>{xx(o.roas)}</td>
              <td className={s.num}>{xx(o.roasMin)}</td>
              <td><StatusTag status={o.status} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {total(a.totValidadas, 'Total validadas')}
          {total(a.totAtivas, 'Total geral', 'todas as fases, menos pausadas')}
        </tfoot>
      </table>
    </div>
  )
}

function PreEscala({ a, ges, cfg, user }) {
  if (!a.pre.length) return <p className={d.emptyHint}>Nenhuma oferta em pré-escala com movimento neste mês.</p>
  return (
    <div className={s.preGrid}>
      {a.pre.map(o => {
        const sg = o.sugestao || {}
        return (
          <article key={o.key} className={s.preCard}>
            <header className={s.preHead}>
              <strong>{o.name}</strong>
              <FaseSelect oferta={o} ges={ges} />
            </header>
            <div className={s.preStats}>
              <div><small>Margem</small><span className={o.margem < cfg.meta_margem ? (o.margem < 0 ? d.lossText : s.warnText) : d.profitText}>{pct(o.margem)}</span></div>
              <div><small>ROAS × mínimo</small><span>{xx(o.roas)} <em className={s.muted}>/ {xx(o.roasMin)}</em></span></div>
              <div><small>Vendas</small><span>{o.vendas}</span></div>
              <div><small>Lucro</small><span className={sinal(o.lucro)}>{brl(o.lucro)}</span></div>
            </div>
            <div className={s.progressoWrap}>
              <span className={s.progressoLabel}>{sg.progresso ?? 0} de {sg.alvo ?? cfg.criterios.pre_meses} meses na meta (margem ≥ {pct(cfg.meta_margem, 0)} e receita ≥ {brl(cfg.criterios.pre_receita_min)})</span>
              <div className={s.barra}><span style={{ width: `${Math.min(100, ((sg.progresso ?? 0) / (sg.alvo || cfg.criterios.pre_meses)) * 100)}%` }} /></div>
            </div>
            <PreEscalaSemanas user={user} oferta={o} fetcher={ges.semanas} />
            <Sugestao oferta={o} ges={ges} />
          </article>
        )
      })}
    </div>
  )
}

function Testes({ a, ges }) {
  if (!a.testes.length) return <p className={d.emptyHint}>Nenhuma oferta em teste com movimento neste mês.</p>
  return (
    <>
      <div className={d.tableWrap}>
        <table className={d.table}>
          <thead>
            <tr>
              <th>Oferta</th>
              <th className={s.num}><span className={s.thInfo}>Investido<Info id="investido" title="Investido" /></span></th>
              <th className={s.num}><span className={s.thInfo}>Receita<Info id="receita" title="Receita" /></span></th>
              <th className={s.num}><span className={s.thInfo}>Resultado<Info id="lucro" title="Resultado" /></span></th>
              <th className={s.num}><span className={s.thInfo}>ROAS × mínimo<Info id="roasMin" title="ROAS mínimo" /></span></th>
              <th className={s.num}>Vendas</th>
            </tr>
          </thead>
          <tbody>
            {a.testes.map(o => (
              <tr key={o.key}>
                <td className={s.ofertaCell}><strong>{o.name}</strong><FaseSelect oferta={o} ges={ges} /></td>
                <td className={s.num}>{brl(o.investido + o.impostos)}<small className={s.cellSub}>com impostos</small></td>
                <td className={s.num}>{brl(o.receita)}</td>
                <td className={`${s.num} ${sinal(o.lucro)}`}>{brl(o.lucro)}</td>
                <td className={`${s.num} ${o.roas != null && o.roasMin != null && o.roas >= o.roasMin ? d.profitText : ''}`}>{xx(o.roas)} <span className={s.muted}>/ {xx(o.roasMin)}</span></td>
                <td className={s.num}>{o.vendas}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {a.testes.map(o => <Sugestao key={o.key} oferta={o} ges={ges} />)}
    </>
  )
}

function Despesas({ a }) {
  const dp = a.despesas
  const variacao = v => (v == null ? <span className={s.muted}>sem mês anterior</span>
    : <span className={v > 0 ? d.lossText : d.profitText}>{v > 0 ? '+' : ''}{pct(v)} vs {a.anterior.month_name.slice(0, 3)}</span>)
  return (
    <>
      <div className={d.cards}>
        <Card label="Despesas fixas" info="fixas" value={brl(dp.fixas)} sub={<>{pct(dp.pctFixas)} da receita · {variacao(dp.varFixas)}</>} tone={dp.alertaFixas ? 'bad' : null} />
        <Card label="Despesas variáveis" info="variaveis" value={brl(dp.variaveis)} sub={<>{pct(dp.pctVariaveis)} da receita · {variacao(dp.varVariaveis)}</>} />
        <Card label="Total de despesas" info={{ oque: 'Fixas + variáveis do mês.', serve: 'Quanto a empresa custa para funcionar, fora anúncios e impostos.', calculo: 'Despesas fixas + Despesas variáveis', meta: 'Crescer menos que a receita.' }} value={brl(dp.fixas + dp.variaveis)} sub={`${pct((dp.pctFixas ?? 0) + (dp.pctVariaveis ?? 0))} da receita`} />
      </div>
      {dp.alertaFixas && <div className={`${s.alerta} ${s.alertaBad}`}><AlertTriangle size={14} /> As despesas fixas subiram {pct(dp.varFixas)} em relação a {a.anterior.month_name}: mais de 10%.</div>}
    </>
  )
}

export default function GestaoView({ fin, ges, user }) {
  const cfg = useMemo(() => configEfetiva(ges.config), [ges.config])
  const meses = useMemo(() => mesesOrdenados(fin.months), [fin.months])
  const [mes, setMes] = useState(null)
  const [diagAberto, setDiagAberto] = useState(false)
  const [cfgAberta, setCfgAberta] = useState(false)

  useEffect(() => {
    if (meses.length && (mes == null || !meses.some(m => m.month_number === mes))) setMes(meses[meses.length - 1].month_number)
  }, [meses, mes])

  const a = useMemo(() => (mes == null ? null : analisarMes({ months: fin.months, offers: fin.offers, cfg, fasesSalvas: ges.fases, retiradas: ges.retiradas, cofres: ges.cofres, mes })),
    [fin.months, fin.offers, cfg, ges.fases, ges.retiradas, ges.cofres, mes])
  const serie = useMemo(() => serieMensal(fin.months, cfg, ges.cofres), [fin.months, cfg, ges.cofres])
  const diag = useMemo(() => (a ? diagnostico(a, cfg, serie) : null), [a, cfg, serie])
  const catalog = useMemo(() => offerCatalog(fin.offers), [fin.offers])

  if (fin.loading || ges.loading) return <div className={d.empty}><span className={d.loadingIcon}>◆</span></div>

  const i = a?.ind
  const histNome = k => catalog.find(c => c.key === k)?.name || k

  return (
    <div className={`${d.wrap} ${s.raiz}`}>
      <div className={d.topbar}>
        <div>
          <h1 className={d.title}>Gestão</h1>
          <span className={d.subtitle}>Saúde financeira da empresa{a ? ` · ${a.mes.month_name}` : ''} · lê os dados da aba Dados</span>
        </div>
        <div className={d.controls}>
          {meses.length > 0 && (
            <select className={d.monthSelect} value={mes ?? ''} onChange={e => setMes(Number(e.target.value))} aria-label="Mês">
              {meses.map(m => <option key={m.month_number} value={m.month_number}>{m.month_name}</option>)}
            </select>
          )}
          <button type="button" className={s.btnGhost} onClick={() => setCfgAberta(o => !o)} aria-expanded={cfgAberta}>
            <Settings size={14} /> Configurações
          </button>
          <button type="button" className={d.syncBtn} onClick={() => setDiagAberto(true)} disabled={!a}>
            <Stethoscope size={14} /> Diagnóstico da empresa
          </button>
          <button type="button" className={s.btnGhost} onClick={fin.sync} disabled={fin.syncing} title="Buscar os dados da planilha de novo">
            <RefreshCw size={14} className={fin.syncing ? d.spin : ''} /> {fin.syncing ? 'Sincronizando...' : 'Atualizar'}
          </button>
        </div>
      </div>

      <div className={`${d.content} ${s.conteudo}`}>
        {ges.semTabelas && <AvisoMigracao />}
        {cfgAberta && <Configuracoes cfg={cfg} ges={ges} catalog={catalog} offers={fin.offers} onClose={() => setCfgAberta(false)} />}

        {!a ? (
          <div className={d.empty}><div className={d.emptyIcon}>◆</div><p>Nenhum mês sincronizado ainda. Sincronize a planilha na aba Dados.</p></div>
        ) : (<>
          {/* 2. Cards principais */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>Resumo de {a.mes.month_name}</h2>
            <div className={`${d.cards} ${s.cards4}`}>
              <Card label="Resultado após pró-labore" info="resultadoPL" value={brl(i.resultadoPL)} destaque tone={i.resultadoPL < 0 ? 'bad' : null}
                sub={`Lucro líquido ${brl(i.lucroLiquido)} − pró-labore ${brl(i.proLabore)}`} />
              <Card label="Margem bruta geral" info="margemBruta" value={pct(i.margemBruta)} tone={i.margemBruta != null && i.margemBruta < cfg.meta_margem ? 'bad' : null}
                sub={`Lucro bruto ${brl(i.lucroBruto)} ÷ receita ${brl(i.receita)} · meta ${pct(cfg.meta_margem, 0)}`} />
              <Card label="Margem líquida" info="margemLiquida" value={pct(i.margemLiquida)} sub={`Lucro líquido ${brl(i.lucroLiquido)}`} />
              <Card label="Margem final" info="margemFinal" value={pct(i.margemFinal)} tone={i.margemFinal < 0 ? 'bad' : null} sub="Após o seu pró-labore" />
              <Card label="Ponto de equilíbrio" info="pontoEquilibrio" value={brl(i.pontoEquilibrio)}
                sub={i.pontoEquilibrio == null ? 'Margem bruta não é positiva' : `Custos ${brl(i.custoMensal)} ÷ ${pct(i.margemBruta)}`} />
              <Card label="Margem de segurança" info="margemSeguranca" value={pct(i.margemSeguranca)}
                tone={i.margemSeguranca == null || i.margemSeguranca < 0 ? 'bad' : null}
                sub={i.margemSeguranca == null ? '' : i.margemSeguranca >= 0.2 ? 'Folga boa (≥ 20%)' : 'Abaixo de 20%: pouca folga'} />
              <Card label="Reserva da empresa" info="reserva" value={brl(a.saldoReserva)}
                sub={`${mesesTxt(i.coberturaMeses)} de cobertura · meta ${cfg.meta_reserva_meses} (${brl(a.metaReserva)})`}>
                <div className={s.barra}><span style={{ width: `${Math.max(0, Math.min(100, (a.saldoReserva / (a.metaReserva || 1)) * 100))}%` }} /></div>
              </Card>
              <Card label="Geração de caixa do mês" info="geracaoCaixa" value={brl(a.geracaoCaixa)} tone={a.geracaoCaixa < 0 ? 'bad' : null}
                sub={`Lucro líquido − retiradas (${brl(a.totalRetirado)})`} />
            </div>
          </section>

          {/* Resultado por fase */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>Resultado por fase</h2>
            <div className={`${d.cards} ${s.cards4}`}>
              <Card label="Resultado das validadas" info="resValidadas" value={<span className={sinal(a.totValidadas.lucro)}>{brl(a.totValidadas.lucro)}</span>} sub={`${a.validadas.length} oferta(s) · margem ${pct(a.totValidadas.margem)}`} />
              <Card label="Resultado da pré-escala" info="resPre" value={<span className={sinal(a.totPre.lucro)}>{brl(a.totPre.lucro)}</span>} sub={`${a.pre.length} oferta(s)`} />
              <Card label="Custo dos testes" info="custoTestes" value={<span className={sinal(a.totTestes.lucro)}>{brl(a.totTestes.lucro)}</span>} sub={`${a.testes.length} oferta(s) em teste`} />
              <Card label="Orçamento de testes" info="orcamentoTestes" value={`${brl(a.gastoTestes)} / ${brl(cfg.orcamento_testes)}`} tone={a.gastoTestes > cfg.orcamento_testes ? 'bad' : null}
                sub={a.gastoTestes > cfg.orcamento_testes ? `Passou ${brl(a.gastoTestes - cfg.orcamento_testes)} do limite` : `Sobram ${brl(cfg.orcamento_testes - a.gastoTestes)}`}>
                <div className={`${s.barra} ${a.gastoTestes > cfg.orcamento_testes ? s.barraBad : ''}`}><span style={{ width: `${Math.min(100, (a.gastoTestes / (cfg.orcamento_testes || 1)) * 100)}%` }} /></div>
              </Card>
            </div>
            <p className={d.emptyHint}>O resultado geral da empresa (cards acima) inclui todas as fases: é dinheiro real. Ofertas pausadas saem das contas por oferta deste mês.</p>
          </section>

          {/* Alertas de concentração */}
          {(a.concentradas.length > 0 || a.validadas.length === 1) && (
            <div className={s.alertas}>
              {a.concentradas.map(o => (
                <div key={o.key} className={`${s.alerta} ${s.alertaWarn}`}><AlertTriangle size={14} /> {o.name} é {pct(o.share)} do faturamento do mês (acima de 70%).</div>
              ))}
              {a.validadas.length === 1 && <div className={`${s.alerta} ${s.alertaInfo}`}>ℹ️ Empresa depende de 1 oferta. Objetivo: ter 2 validadas.</div>}
            </div>
          )}

          {/* 3. Margem por oferta (validadas) */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>✅ Margem por oferta — validadas <span className={s.muted}>meta {pct(cfg.meta_margem, 0)}</span></h2>
            <TabelaValidadas a={a} ges={ges} meta={cfg.meta_margem} />
            {a.validadas.map(o => <Sugestao key={o.key} oferta={o} ges={ges} />)}
          </section>

          <section className={d.section}>
            <h2 className={d.sectionTitle}>🚀 Pré-escala</h2>
            <PreEscala a={a} ges={ges} cfg={cfg} user={user} />
          </section>

          <section className={d.section}>
            <h2 className={d.sectionTitle}>🧪 Testes</h2>
            <Testes a={a} ges={ges} />
          </section>

          <details className={s.recolhido}>
            <summary>⏸ Pausadas ({a.pausadas.length}) <ChevronDown size={14} /></summary>
            {a.pausadas.length === 0 ? <p className={d.emptyHint}>Nenhuma oferta pausada com movimento neste mês.</p> : (
              <ul className={s.lista}>
                {a.pausadas.map(o => (
                  <li key={o.key}><strong>{o.name}</strong> · receita {brl(o.receita)} · investido {brl(o.investido)} · lucro <span className={sinal(o.lucro)}>{brl(o.lucro)}</span> <FaseSelect oferta={o} ges={ges} /></li>
                ))}
              </ul>
            )}
          </details>

          <details className={s.recolhido}>
            <summary>Histórico de fases ({ges.fasesHist.length}) <ChevronDown size={14} /></summary>
            {ges.fasesHist.length === 0 ? <p className={d.emptyHint}>Nenhuma mudança de fase registrada.</p> : (
              <ul className={s.lista}>
                {ges.fasesHist.map(h => (
                  <li key={h.id}>{new Date(h.created_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} · <strong>{histNome(h.offer_key)}</strong>: {FASE[h.fase_anterior]?.emoji} {FASE[h.fase_anterior]?.label} → {FASE[h.fase_nova]?.emoji} {FASE[h.fase_nova]?.label}</li>
                ))}
              </ul>
            )}
          </details>

          {/* 6. Despesas */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>Despesas — {a.mes.month_name}</h2>
            <Despesas a={a} />
          </section>

          {/* 4. Retiradas */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>Retiradas do sócio <Info id="retiradas" title="Retiradas" /></h2>
            <Retiradas a={a} ges={ges} meses={meses} />
          </section>

          {/* 5. Reserva e caixa */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}>Reserva e caixa</h2>
            <Cofres a={a} ges={ges} />
          </section>

          {/* 9. Gráficos */}
          <section className={d.section}>
            <h2 className={d.sectionTitle}><TrendingUp size={15} /> Evolução</h2>
            <Graficos serie={serie} mes={mes} meta={cfg.meta_margem} onPick={setMes} />
          </section>
        </>)}
      </div>

      {diagAberto && diag && <DiagnosticoPainel diag={diag} mes={a.mes.month_name} onClose={() => setDiagAberto(false)} />}
    </div>
  )
}

