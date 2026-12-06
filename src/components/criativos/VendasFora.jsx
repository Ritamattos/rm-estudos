// "Vendas fora da campanha" of one offer: referral, organic, a customer who
// passed the contact on… They belong to the OFFER, never to a criativo, so
// they only show up in the "Total da oferta" line — never in the ranking,
// CPA, ROAS, ROI, per-criativo profit or the verdicts.
import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2, Plus, X } from 'lucide-react'
import { todayISO, currency, integer } from '../../lib/criativosMetrics'
import { Field, InfoTip, SumInput, parseNum, numToInput, formatDate } from './shared'
import { filtrarPeriodo, periodoLabel } from '../../lib/periodo'
import styles from './Criativos.module.css'

const empty = data => ({ data, vendas: '', faturamento: '', observacao: '' })
const toForm = r => ({ data: r.data, vendas: numToInput(r.vendas), faturamento: numToInput(r.faturamento), observacao: r.observacao || '' })

export default function VendasFora({ oferta, rows, store, periodo = null }) {
  const money = v => currency(v, oferta.moeda || 'BRL')
  const ticket = Number(oferta.ticket_medio) || 0
  const [form, setForm] = useState(() => empty(todayISO()))
  // The form always creates a NEW entry (a day can have several). It only
  // edits when the pencil of a row is clicked.
  const [editandoId, setEditandoId] = useState(null)
  const [error, setError] = useState(null)
  const [flash, setFlash] = useState('')
  const [saving, setSaving] = useState(false)
  const formRef = useRef(null)
  const editando = editandoId ? rows.find(r => r.id === editandoId) : null
  // The history follows the screen's period filter; the form doesn't.
  const visiveis = filtrarPeriodo(rows, periodo)

  // If the entry being edited is deleted, go back to "new entry".
  useEffect(() => {
    if (editandoId && !rows.some(r => r.id === editandoId)) cancelarEdicao()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  function cancelarEdicao() {
    setEditandoId(null)
    setForm(f => empty(f.data))
    setError(null)
  }

  const vendasN = parseNum(form.vendas, false)
  const fatN = parseNum(form.faturamento)
  const fatPreview = String(form.faturamento).trim() ? fatN : (vendasN ?? 0) * ticket

  async function save(e) {
    e.preventDefault()
    if (!form.data) return
    if (String(form.vendas).trim() && vendasN == null) return setError(`"${form.vendas}" não é um número válido em Vendas.`)
    if (String(form.faturamento).trim() && fatN == null) return setError(`"${form.faturamento}" não é um número válido em Faturamento.`)
    if (!vendasN && !fatN) return setError('Informe as vendas (e, se quiser, o faturamento).')
    setSaving(true)
    setError(null)
    const fields = {
      data: form.data,
      vendas: vendasN ?? 0,
      faturamento: String(form.faturamento).trim() ? fatN : null,
      observacao: form.observacao.trim(),
    }
    const res = editando
      ? await store.updateVendaFora(editando.id, fields)
      : await store.saveVendaFora(oferta.id, fields)
    setSaving(false)
    if (res.error) {
      console.error('[saveVendaFora]', res.error)
      const msg = res.error.message || ''
      return setError(/relation|does not exist|schema cache/i.test(msg)
        ? 'A tabela de vendas fora da campanha ainda não existe: rode o SQL da migração 019 no Supabase.'
        : res.error.code === '23505' || /duplicate key|unique/i.test(msg)
          ? 'Já existe um lançamento nesta data e o banco ainda não aceita mais de um por dia: rode o SQL da migração 029 no Supabase.'
          : `Não foi possível salvar: ${msg || 'erro'}.`)
    }
    setFlash(editando ? 'Atualizado ✓' : 'Lançado ✓')
    setTimeout(() => setFlash(''), 2000)
    // Ready for the next entry, keeping the date.
    setEditandoId(null)
    setForm(f => empty(f.data))
  }

  async function remove(r) {
    const qual = r.observacao ? ` (${r.observacao})` : ''
    if (!confirm(`Excluir este lançamento de ${formatDate(r.data)}${qual}?`)) return
    const res = await store.deleteVendaFora(r.id)
    if (res?.error) alert('Não foi possível excluir. Tente de novo.')
  }

  function edit(r) {
    setEditandoId(r.id)
    setForm(toForm(r))
    setError(null)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className={styles.section}>
      <h2 className={styles.sectionTitle}>
        Vendas fora da campanha
        <InfoTip info="vendasFora" title="Vendas fora da campanha" />
      </h2>
      <p className={styles.hint}>
        Indicação, orgânico, cliente que passou o contato. Não são de nenhum criativo: entram só no “Total da oferta”.
      </p>

      <form ref={formRef} className={styles.foraForm} onSubmit={save}>
        <div className={styles.foraGrid}>
          <Field label="Data">
            <input type="date" value={form.data} max={todayISO()} onChange={e => e.target.value && setForm(p => ({ ...p, data: e.target.value }))} />
          </Field>
          <Field label="Vendas">
            <SumInput isDecimal={false} value={form.vendas} placeholder="0"
              onChange={v => setForm(p => ({ ...p, vendas: v }))} />
          </Field>
          <Field label={`Faturamento (${money(0).replace(/[\d\s.,]/g, '')}) · opcional`} info="faturamento">
            <SumInput value={form.faturamento} placeholder="vendas × ticket" format={money}
              onChange={v => setForm(p => ({ ...p, faturamento: v }))} />
          </Field>
          <Field label="Observação · opcional">
            <input value={form.observacao} placeholder="Ex: indicação da Ana" maxLength={120}
              onChange={e => setForm(p => ({ ...p, observacao: e.target.value }))} />
          </Field>
        </div>
        <div className={styles.foraActions}>
          <span className={styles.hint}>
            {editando ? <>Editando lançamento de <strong>{formatDate(editando.data)}</strong> · </> : null}
            Faturamento: <strong>{money(fatPreview)}</strong>
            {!String(form.faturamento).trim() && vendasN ? ' (vendas × ticket médio)' : ''}
          </span>
          {flash && <span className={styles.flash}>{flash}</span>}
          {editando && (
            <button type="button" className={styles.editBtn} onClick={cancelarEdicao} disabled={saving}>
              <X size={15} /> Cancelar edição
            </button>
          )}
          <button type="submit" className={styles.primaryBtn} disabled={saving}>
            {editando ? <Pencil size={15} /> : <Plus size={15} />} {saving ? 'Salvando…' : editando ? 'Atualizar' : 'Lançar'}
          </button>
        </div>
        {error && <div className={styles.error}>{error}</div>}
      </form>

      {periodo && rows.length > 0 && <p className={styles.hint}>Mostrando: <strong>{periodoLabel(periodo)}</strong></p>}
      {visiveis.length === 0 ? (
        <p className={styles.hint}>{periodo && rows.length ? 'Sem vendas fora da campanha neste período.' : 'Nenhuma venda fora da campanha lançada.'}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>Data</th><th className={styles.num}>Vendas</th><th className={styles.num}>Faturamento</th><th>Observação</th><th></th></tr>
            </thead>
            <tbody>
              {[...visiveis].reverse().map(r => (
                <tr key={r.id} className={r.id === editandoId ? styles.foraRowActive : ''}>
                  <td className={styles.strong}>{formatDate(r.data)}</td>
                  <td className={styles.num}>{integer(r.vendas)}</td>
                  <td className={styles.num}>
                    {r.faturamento == null
                      ? <span className={styles.muted} title="vendas × ticket médio">{money(Number(r.vendas || 0) * ticket)}</span>
                      : money(r.faturamento)}
                  </td>
                  <td className={styles.foraObs}>{r.observacao || '—'}</td>
                  <td>
                    <div className={styles.rowActions}>
                      <button className={styles.iconBtn} onClick={() => edit(r)} title="Editar" aria-label={`Editar ${formatDate(r.data)}`}><Pencil size={13} /></button>
                      <button className={`${styles.iconBtn} ${styles.iconBtnDanger}`} onClick={() => remove(r)} title="Excluir" aria-label={`Excluir ${formatDate(r.data)}`}><Trash2 size={13} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
