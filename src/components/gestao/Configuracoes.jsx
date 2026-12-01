// 1. Configurações (com valores padrão) + critérios das fases + taxa sobre
// anúncios por oferta.
import { useState, useEffect } from 'react'
import { X } from 'lucide-react'
import { CONFIG_PADRAO, CRITERIOS_PADRAO, TAXA_IOF, TAXA_IMPOSTO, taxaDaOferta } from '../../lib/gestao'
import { parseNum, numToInput } from '../criativos/shared'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

const CAMPOS = [
  { k: 'pro_labore', label: 'Pró-labore mensal (R$)', pct: false },
  { k: 'meta_margem', label: 'Meta de margem por oferta (%)', pct: true },
  { k: 'meta_reserva_meses', label: 'Meta de reserva (meses de custo)', pct: false },
  { k: 'orcamento_testes', label: 'Orçamento de testes por mês (R$)', pct: false },
]
const CRIT = [
  { k: 'teste_vendas_min', label: '🧪→🚀 Vendas mínimas no mês' },
  { k: 'pre_meses', label: '🚀→✅ Meses seguidos na meta' },
  { k: 'pre_receita_min', label: '🚀→✅ Receita mensal mínima (R$)' },
  { k: 'validada_meses_alerta', label: '✅ Alerta: meses seguidos abaixo da meta' },
]
const toIn = (v, isPct) => numToInput(isPct ? Math.round(v * 1000) / 10 : v)

export default function Configuracoes({ cfg, ges, catalog, offers, onClose }) {
  const inicial = () => ({
    ...Object.fromEntries(CAMPOS.map(c => [c.k, toIn(cfg[c.k], c.pct)])),
    ...Object.fromEntries(CRIT.map(c => [`c_${c.k}`, toIn(cfg.criterios[c.k], false)])),
    taxas: { ...cfg.taxas_oferta },
  })
  const [form, setForm] = useState(inicial)
  const [msg, setMsg] = useState(null)
  useEffect(() => { setForm(inicial()) }, [cfg]) // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar() {
    const out = {}
    for (const c of CAMPOS) {
      const v = parseNum(form[c.k])
      if (v == null || v < 0 || (c.pct && v >= 100)) return setMsg(`Valor inválido em “${c.label}”.`)
      out[c.k] = c.pct ? v / 100 : v
    }
    const criterios = {}
    for (const c of CRIT) {
      const v = parseNum(form[`c_${c.k}`])
      if (v == null || v < 0) return setMsg(`Valor inválido em “${c.label}”.`)
      criterios[c.k] = v
    }
    const res = await ges.saveConfig({ ...out, criterios, taxas_oferta: form.taxas })
    setMsg(res?.error ? 'Não foi possível salvar. Rode a migration 024 no Supabase.' : 'Configurações salvas.')
  }

  function padroes() {
    setForm({
      ...Object.fromEntries(CAMPOS.map(c => [c.k, toIn(CONFIG_PADRAO[c.k], c.pct)])),
      ...Object.fromEntries(CRIT.map(c => [`c_${c.k}`, toIn(CRITERIOS_PADRAO[c.k], false)])),
      taxas: {},
    })
    setMsg('Padrões carregados. Toque em “Salvar” para usar.')
  }

  const setTaxa = (key, v) => setForm(p => {
    const taxas = { ...p.taxas }
    if (v === '') delete taxas[key]
    else taxas[key] = Number(v)
    return { ...p, taxas }
  })

  return (
    <section className={s.painel}>
      <header className={s.painelHead}>
        <h2 className={d.sectionTitle}>Configurações</h2>
        <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Fechar configurações"><X size={16} /></button>
      </header>
      <div className={s.cfgGrid}>
        {CAMPOS.map(c => (
          <label key={c.k} className={s.campo}><span>{c.label}</span>
            <input inputMode="decimal" value={form[c.k]} onChange={e => setForm(p => ({ ...p, [c.k]: e.target.value }))} />
          </label>
        ))}
      </div>
      <h3 className={s.subTitulo}>Critérios das fases</h3>
      <div className={s.cfgGrid}>
        {CRIT.map(c => (
          <label key={c.k} className={s.campo}><span>{c.label}</span>
            <input inputMode="decimal" value={form[`c_${c.k}`]} onChange={e => setForm(p => ({ ...p, [`c_${c.k}`]: e.target.value }))} />
          </label>
        ))}
      </div>
      <h3 className={s.subTitulo}>Taxa sobre anúncios por oferta</h3>
      <p className={d.emptyHint}>Automático = a mesma regra da planilha: o último mês com imposto diz qual vale (IOF + spread 7,64% a partir do “IOF desde dia”, antes disso 12,15%). Usada no ROAS mínimo.</p>
      <div className={s.cfgGrid}>
        {catalog.map(c => {
          const auto = taxaDaOferta(c.key, offers, { taxas_oferta: {} })
          return (
            <label key={c.key} className={s.campo}><span>{c.name}</span>
              <select value={form.taxas[c.key] ?? ''} onChange={e => setTaxa(c.key, e.target.value)}>
                <option value="">Automático ({(auto.taxa * 100).toFixed(2).replace('.', ',')}%)</option>
                <option value={TAXA_IOF}>IOF + spread 7,64%</option>
                <option value={TAXA_IMPOSTO}>PIS/COFINS e ISS 12,15%</option>
              </select>
            </label>
          )
        })}
      </div>
      {msg && <p className={d.emptyHint} aria-live="polite">{msg}</p>}
      <div className={s.painelBtns}>
        <button type="button" className={s.btnLink} onClick={padroes}>Restaurar padrões</button>
        <button type="button" className={d.syncBtn} onClick={salvar} disabled={ges.semTabelas}>Salvar</button>
      </div>
    </section>
  )
}
