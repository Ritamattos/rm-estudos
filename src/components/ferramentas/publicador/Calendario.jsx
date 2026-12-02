// Calendário (mês e semana). Tocar num post abre o cartão com as ações.
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { hojeLocal, statusDe, minutos, deMinutos, STATUS } from '../../../lib/publicador'
import { CartaoPost } from './Lista'
import { Janela, nomeConta } from './ui'
import s from './Publicador.module.css'

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const somarDias = (dia, n) => deMinutos(minutos(`${dia} 00:00`) + n * 1440).slice(0, 10)
const diaSemana = dia => new Date(`${dia}T12:00:00Z`).getUTCDay()

export default function Calendario({ posts, todasContas, store, onEditar, onMsg, onNovoNoDia }) {
  const hoje = hojeLocal()
  const [modo, setModo] = useState(() => (window.innerWidth < 640 ? 'semana' : 'mes'))
  const [ref, setRef] = useState(hoje)
  const [aberto, setAberto] = useState(null)
  const contaDe = id => todasContas.find(c => c.id === id)

  let dias, titulo
  if (modo === 'mes') {
    const inicioMes = `${ref.slice(0, 7)}-01`
    const ini = somarDias(inicioMes, -diaSemana(inicioMes))
    dias = Array.from({ length: 42 }, (_, i) => somarDias(ini, i))
    if (dias[35].slice(0, 7) !== ref.slice(0, 7)) dias = dias.slice(0, 35)
    titulo = `${MESES[Number(ref.slice(5, 7)) - 1]} ${ref.slice(0, 4)}`
  } else {
    const ini = somarDias(ref, -diaSemana(ref))
    dias = Array.from({ length: 7 }, (_, i) => somarDias(ini, i))
    titulo = `${dias[0].slice(8)}/${dias[0].slice(5, 7)} a ${dias[6].slice(8)}/${dias[6].slice(5, 7)}`
  }
  const andar = d => {
    if (modo === 'semana') return setRef(somarDias(ref, 7 * d))
    const [Y, M] = ref.split('-').map(Number)
    const t = new Date(Date.UTC(Y, M - 1 + d, 1))
    setRef(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-01`)
  }
  const porDia = {}
  for (const p of posts) {
    if (p.status === 'cancelado') continue
    ;(porDia[p.agendado_local.slice(0, 10)] ||= []).push(p)
  }
  const postAberto = posts.find(p => p.id === aberto)

  return (
    <div className={s.wrap}>
      <div className={s.calTopo}>
        <div className={s.abas}>
          <button type="button" className={`${s.aba} ${modo === 'mes' ? s.abaAtiva : ''}`} onClick={() => setModo('mes')}>Mês</button>
          <button type="button" className={`${s.aba} ${modo === 'semana' ? s.abaAtiva : ''}`} onClick={() => setModo('semana')}>Semana</button>
        </div>
        <div className={s.linha}>
          <button type="button" className={s.btnSm} onClick={() => andar(-1)} aria-label="Anterior"><ChevronLeft size={15} /></button>
          <span className={s.calTitulo}>{titulo}</span>
          <button type="button" className={s.btnSm} onClick={() => andar(1)} aria-label="Próximo"><ChevronRight size={15} /></button>
          <button type="button" className={s.btnSm} onClick={() => setRef(hoje)}>Hoje</button>
        </div>
      </div>
      <div className={modo === 'mes' ? s.mes : s.semana}>
        {modo === 'mes' && DIAS.map(d => <div key={d} className={s.diaSemana}>{d}</div>)}
        {dias.map(d => {
          const lista = (porDia[d] || []).sort((a, b) => a.agendado_local.localeCompare(b.agendado_local))
          return (
            <div key={d} className={`${s.dia} ${modo === 'mes' && d.slice(0, 7) !== ref.slice(0, 7) ? s.diaFora : ''} ${d === hoje ? s.diaHoje : ''}`}>
              <div className={s.entre}>
                <span className={s.diaNum}>{modo === 'semana' ? `${DIAS[diaSemana(d)]} ${d.slice(8)}/${d.slice(5, 7)}` : Number(d.slice(8))}</span>
                {d >= hoje && onNovoNoDia && <button type="button" className={s.fechar} style={{ fontSize: 14, lineHeight: 1 }} onClick={() => onNovoNoDia(d)} aria-label={`Novo post em ${d}`} title="Novo post neste dia">+</button>}
              </div>
              {lista.map(p => {
                const c = contaDe(p.conta_id)
                const st = statusDe(p, c)
                return (
                  <button key={p.id} type="button" className={`${s.evento} ${st === 'erro' ? s.eventoRiscado : ''}`} style={{ '--cor': c?.cor || 'var(--text3)' }}
                    onClick={() => setAberto(p.id)} title={`${p.agendado_local.slice(11)} · ${nomeConta(c)} · ${STATUS[st]?.rotulo}`}>
                    <span className={s.bolinha} style={{ background: STATUS[st]?.cor, width: 7, height: 7 }} />
                    <span><span className={s.eventoHora}>{p.agendado_local.slice(11)} </span>{nomeConta(c)}</span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      <p className={s.muted}>A bolinha mostra o status: {Object.entries(STATUS).filter(([k]) => k !== 'cancelado').map(([, v]) => v.rotulo).join(' · ')}.</p>
      {postAberto && (
        <Janela titulo="Post" onFechar={() => setAberto(null)}>
          <CartaoPost post={postAberto} conta={contaDe(postAberto.conta_id)} store={store} onMsg={onMsg}
            onEditar={x => { setAberto(null); onEditar(x) }} />
        </Janela>
      )}
    </div>
  )
}
