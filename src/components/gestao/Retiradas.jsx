// 4. Retiradas do sócio: registro manual, totais do mês e antecipações em aberto.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { TIPOS_RETIRADA, TIPO_RETIRADA } from '../../lib/gestao'
import { hojeSP } from '../../lib/periodo'
import { mesDe } from '../../lib/gestao'

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
import { parseNum } from '../criativos/shared'
import Info from './Info'
import { brl } from './GestaoView'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

const dataBR = iso => iso.split('-').reverse().join('/')

export default function Retiradas({ a, ges, meses }) {
  const [form, setForm] = useState({ data: hojeSP(), tipo: 'pro_labore', valor: '', observacao: '' })
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const [compMes, setCompMes] = useState({}) // antecipação id → mês escolhido
  const f = k => e => setForm(p => ({ ...p, [k]: e.target.value }))
  const nomeMes = n => meses.find(m => m.month_number === n)?.month_name || `mês ${n}`

  async function salvar(e) {
    e.preventDefault()
    const valor = parseNum(form.valor)
    if (!form.data) return setErro('Escolha a data.')
    if (!(valor > 0)) return setErro('Digite um valor maior que zero. Ex: 2000 ou 1.500,50')
    setSalvando(true)
    const res = await ges.addRetirada({ data: form.data, tipo: form.tipo, valor, observacao: form.observacao.trim() })
    setSalvando(false)
    if (res?.error) return setErro('Não foi possível salvar. Confira se a migration 024 foi rodada.')
    setErro(null)
    setForm(p => ({ ...p, valor: '', observacao: '' }))
  }

  async function apagar(r) {
    if (!confirm(`Excluir a retirada de ${brl(Number(r.valor))} em ${dataBR(r.data)}?`)) return
    await ges.deleteRetirada(r.id)
  }

  async function compensar(r) {
    const m = Number(compMes[r.id] || a.mes.month_number)
    await ges.updateRetirada(r.id, { compensada_mes: m })
  }

  return (
    <div className={s.bloco}>
      <div className={d.cards}>
        <div className={d.card}>
          <span className={s.cardHead}><span className={d.cardLabel}>Total retirado no mês</span><Info id="retiradas" title="Total retirado" /></span>
          <span className={d.cardValue}>{brl(a.totalRetirado)}</span>
        </div>
        {TIPOS_RETIRADA.map(t => (
          <div key={t.id} className={d.card}>
            <span className={d.cardLabel}>{t.label}</span>
            <span className={d.cardValue}>{brl(a.porTipo[t.id])}</span>
            <span className={s.cardSub}>{t.dica}</span>
          </div>
        ))}
        <div className={`${d.card} ${a.totalAbertas > Math.max(0, a.ind.resultadoPL) ? d.cardLoss : ''}`}>
          <span className={s.cardHead}><span className={d.cardLabel}>Antecipações em aberto</span><Info id="abertas" title="Antecipações em aberto" /></span>
          <span className={d.cardValue}>{brl(a.totalAbertas)}</span>
          <span className={s.cardSub}>{a.antecipacoesAbertas.length} antecipação(ões)</span>
        </div>
      </div>

      <form className={s.form} onSubmit={salvar}>
        <label className={s.campo}><span>Data</span><input type="date" value={form.data} onChange={f('data')} /></label>
        <label className={s.campo}>
          <span>Tipo</span>
          <select value={form.tipo} onChange={f('tipo')}>
            {TIPOS_RETIRADA.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label className={s.campo}><span>Valor (R$)</span><input inputMode="decimal" value={form.valor} onChange={f('valor')} placeholder="Ex: 2000" /></label>
        <label className={`${s.campo} ${s.campoLargo}`}><span>Observação · opcional</span><input value={form.observacao} onChange={f('observacao')} placeholder={TIPO_RETIRADA[form.tipo].dica} /></label>
        <button type="submit" className={d.syncBtn} disabled={salvando || ges.semTabelas}><Plus size={14} /> Registrar retirada</button>
        {form.data && <span className={s.entraEm}>Entra no mês de {MESES[mesDe(form.data) - 1]} (pela data).</span>}
      </form>
      {erro && <p className={d.lossText}>{erro}</p>}

      {a.antecipacoesAbertas.length > 0 && (
        <div className={s.subBloco}>
          <h3 className={s.subTitulo}>Antecipações em aberto</h3>
          <ul className={s.lista}>
            {a.antecipacoesAbertas.map(r => (
              <li key={r.id} className={s.listaLinha}>
                <span>{dataBR(r.data)} · <strong>{brl(Number(r.valor))}</strong>{r.observacao ? ` · ${r.observacao}` : ''}</span>
                <span className={s.compensar}>
                  compensar com lucro de
                  <select value={compMes[r.id] ?? a.mes.month_number} onChange={e => setCompMes(p => ({ ...p, [r.id]: e.target.value }))} aria-label="Mês da compensação">
                    {meses.map(m => <option key={m.month_number} value={m.month_number}>{m.month_name}</option>)}
                  </select>
                  <button type="button" className={s.btnSm} onClick={() => compensar(r)}>Compensar</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={s.subBloco}>
        <h3 className={s.subTitulo}>Retiradas de {a.mes.month_name}</h3>
        {a.retMes.length === 0 ? <p className={d.emptyHint}>Nenhuma retirada registrada neste mês.</p> : (
          <div className={d.tableWrap}>
            <table className={d.table}>
              <thead><tr><th>Data</th><th>Tipo</th><th className={s.num}>Valor</th><th>Observação</th><th></th></tr></thead>
              <tbody>
                {a.retMes.map(r => (
                  <tr key={r.id}>
                    <td>{dataBR(r.data)}</td>
                    <td>
                      {TIPO_RETIRADA[r.tipo]?.label}
                      {r.tipo === 'antecipacao' && <small className={s.cellSub}>{r.compensada_mes ? `compensada com ${nomeMes(r.compensada_mes)}` : 'em aberto'}</small>}
                    </td>
                    <td className={s.num}>{brl(Number(r.valor))}</td>
                    <td className={s.wrapCell}>{r.observacao}</td>
                    <td>
                      <span className={s.acoesLinha}>
                        {r.tipo === 'antecipacao' && r.compensada_mes && (
                          <button type="button" className={s.btnLink} onClick={() => ges.updateRetirada(r.id, { compensada_mes: null })}>reabrir</button>
                        )}
                        <button type="button" className={s.iconBtn} onClick={() => apagar(r)} aria-label="Excluir retirada" title="Excluir"><Trash2 size={13} /></button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={d.emptyHint}>As retiradas entram no mês pela data. Os meses da planilha não têm ano, então só o mês conta.</p>
      </div>
    </div>
  )
}
