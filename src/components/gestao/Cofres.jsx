// 5. Reserva e caixa: dois cofres com depósitos e saques (saques da reserva
// em amarelo). O saldo mostrado é o do fim do mês selecionado.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { COFRES } from '../../lib/gestao'
import { hojeSP } from '../../lib/periodo'
import { mesDe } from '../../lib/gestao'

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
import { parseNum } from '../criativos/shared'
import Info from './Info'
import { brl } from './GestaoView'
import d from '../DadosSection.module.css'
import s from './Gestao.module.css'

const dataBR = iso => iso.split('-').reverse().join('/')
const NOME = Object.fromEntries(COFRES.map(c => [c.id, c.label]))

export default function Cofres({ a, ges }) {
  const [form, setForm] = useState({ data: hojeSP(), cofre: 'reserva', tipo: 'deposito', valor: '', motivo: '' })
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const f = k => e => setForm(p => ({ ...p, [k]: e.target.value }))

  async function salvar(e) {
    e.preventDefault()
    const valor = parseNum(form.valor)
    if (!form.data) return setErro('Escolha a data.')
    if (!(valor > 0)) return setErro('Digite um valor maior que zero.')
    setSalvando(true)
    const res = await ges.addMov({ data: form.data, cofre: form.cofre, tipo: form.tipo, valor, motivo: form.motivo.trim() })
    setSalvando(false)
    if (res?.error) return setErro('Não foi possível salvar. Confira se a migration 024 foi rodada.')
    setErro(null)
    setForm(p => ({ ...p, valor: '', motivo: '' }))
  }

  async function apagar(m) {
    if (!confirm(`Excluir esta movimentação de ${brl(Number(m.valor))}?`)) return
    await ges.deleteMov(m.id)
  }

  return (
    <div className={s.bloco}>
      <div className={d.cards}>
        <div className={d.card}>
          <span className={s.cardHead}><span className={d.cardLabel}>Reserva da empresa</span><Info id="reserva" title="Reserva da empresa" /></span>
          <span className={d.cardValue}>{brl(a.saldoReserva)}</span>
          <span className={s.cardSub}>Emergência · saldo no fim de {a.mes.month_name}</span>
        </div>
        <div className={d.card}>
          <span className={s.cardHead}><span className={d.cardLabel}>Caixa para investimento</span>
            <Info id={{ oque: 'Dinheiro separado para testar ofertas e escalar.', serve: 'Evita usar a reserva de emergência em testes.', calculo: 'Depósitos − saques do cofre até o fim do mês', meta: 'Ter pelo menos o orçamento de testes do mês.' }} title="Caixa para investimento" /></span>
          <span className={d.cardValue}>{brl(a.saldoInvest)}</span>
          <span className={s.cardSub}>Testes de ofertas e escala</span>
        </div>
      </div>

      <form className={s.form} onSubmit={salvar}>
        <label className={s.campo}><span>Data</span><input type="date" value={form.data} onChange={f('data')} /></label>
        <label className={s.campo}>
          <span>Cofre</span>
          <select value={form.cofre} onChange={f('cofre')}>{COFRES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        </label>
        <label className={s.campo}>
          <span>Movimento</span>
          <select value={form.tipo} onChange={f('tipo')}><option value="deposito">Depósito</option><option value="saque">Saque</option></select>
        </label>
        <label className={s.campo}><span>Valor (R$)</span><input inputMode="decimal" value={form.valor} onChange={f('valor')} placeholder="Ex: 500" /></label>
        <label className={`${s.campo} ${s.campoLargo}`}><span>Motivo · opcional</span><input value={form.motivo} onChange={f('motivo')} placeholder={form.tipo === 'saque' ? 'Ex: conserto do computador' : 'Ex: 10% do lucro de novembro'} /></label>
        <button type="submit" className={d.syncBtn} disabled={salvando || ges.semTabelas}><Plus size={14} /> Registrar</button>
        {form.data && <span className={s.entraEm}>Conta no saldo a partir de {MESES[mesDe(form.data) - 1]} (pela data).</span>}
      </form>
      {erro && <p className={d.lossText}>{erro}</p>}

      <div className={s.subBloco}>
        <h3 className={s.subTitulo}>Histórico</h3>
        {ges.cofres.length === 0 ? <p className={d.emptyHint}>Nenhuma movimentação registrada.</p> : (
          <div className={d.tableWrap}>
            <table className={d.table}>
              <thead><tr><th>Data</th><th>Cofre</th><th>Movimento</th><th className={s.num}>Valor</th><th>Motivo</th><th></th></tr></thead>
              <tbody>
                {ges.cofres.map(m => {
                  const saqueReserva = m.cofre === 'reserva' && m.tipo === 'saque'
                  return (
                    <tr key={m.id} className={saqueReserva ? s.linhaAmarela : ''}>
                      <td>{dataBR(m.data)}</td>
                      <td>{NOME[m.cofre]}</td>
                      <td>{m.tipo === 'saque' ? '↓ Saque' : '↑ Depósito'}</td>
                      <td className={`${s.num} ${saqueReserva ? s.warnText : m.tipo === 'saque' ? '' : d.profitText}`}>{m.tipo === 'saque' ? '−' : '+'}{brl(Number(m.valor))}</td>
                      <td className={s.wrapCell}>{m.motivo}</td>
                      <td><button type="button" className={s.iconBtn} onClick={() => apagar(m)} aria-label="Excluir movimentação" title="Excluir"><Trash2 size={13} /></button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
