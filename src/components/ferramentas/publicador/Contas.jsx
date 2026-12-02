// Contas conectadas: status, painel do dia, ajustes e ações.
import { useState } from 'react'
import { Instagram, Facebook, Pause, Play, RefreshCw, Unplug, Loader2, User } from 'lucide-react'
import { CORES, LIMITE_MAX_DIA, resumoConta, limiteEfetivo, hojeLocal, agoraSP, dataBR } from '../../../lib/publicador'
import { api } from './usePublicador'
import { Aviso, StatusConta, nomeConta } from './ui'
import s from './Publicador.module.css'

const INTERVALOS = [30, 60, 90, 120, 180, 240, 360, 480, 720]
const fmtInt = m => (m % 60 === 0 ? `${m / 60} h` : `${m} min`)
const dataHora = iso => (iso ? dataBR(agoraSP(new Date(iso))) : '')

export async function conectar(plataforma) {
  // Back from Meta the app must reopen on this tool.
  try {
    sessionStorage.setItem('rm-estudos-workspace', 'ferramentas')
    sessionStorage.setItem('rm-ferramenta', 'publicador')
  } catch { /* sem storage */ }
  const { url } = await api('oauth-url', { plataforma })
  window.location.assign(url)
}

function CartaoConta({ conta, posts, store, onMsg }) {
  const [ocupado, setOcupado] = useState('')
  const [apelido, setApelido] = useState(conta.apelido)
  const r = resumoConta(conta, posts)
  const hoje = hojeLocal()

  async function fazer(rotulo, fn) {
    setOcupado(rotulo)
    try { await fn() } catch (e) { onMsg(e.message, 'erro') }
    setOcupado('')
  }
  const salvar = campos => fazer('salvar', () => store.atualizarConta(conta.id, campos))

  async function retomar() {
    await store.atualizarConta(conta.id, { status: 'ativa', pausa_motivo: '' })
    // Future posts paused with the account go back to the queue (one by one,
    // each re-checked against the limits). Past-due ones stay paused.
    const agora = agoraSP()
    const futuros = posts.filter(p => p.conta_id === conta.id && p.status === 'pausado' && p.agendado_local > agora)
    let voltaram = 0
    for (const p of futuros) {
      try { await store.editarPost(p.id, { status: 'agendado', ultimo_erro: '' }); voltaram++ } catch { /* fica pausado */ }
    }
    await store.carregar()
    const ficaram = futuros.length - voltaram
    onMsg(`Conta retomada.${voltaram ? ` ${voltaram} post(s) futuro(s) voltaram para a fila.` : ''}${ficaram ? ` ${ficaram} ficaram pausados (conflito de limite): reagende na lista.` : ''} Posts com horário que já passou continuam pausados — reagende se quiser.`, 'ok')
  }

  const expira = conta.token_expira_em ? Math.ceil((Date.parse(conta.token_expira_em) - Date.now()) / 86400000) : null
  const pausada = conta.status === 'pausada'
  return (
    <div className={`${s.card} ${s.conta}`} style={{ '--cor': conta.cor }}>
      <div className={s.contaTopo}>
        {conta.foto_url ? <img className={s.avatar} src={conta.foto_url} alt="" referrerPolicy="no-referrer" /> : <span className={s.avatar}><User size={18} /></span>}
        <div className={s.contaNome}>
          <strong>{nomeConta(conta)}</strong>
          <span>{conta.plataforma === 'instagram' ? <><Instagram size={11} /> @{conta.username}</> : <><Facebook size={11} /> {conta.nome}</>}
            {conta.tipo_conta && conta.tipo_conta !== 'PAGE' ? ` · ${conta.tipo_conta === 'BUSINESS' ? 'Comercial' : conta.tipo_conta === 'MEDIA_CREATOR' ? 'Criador' : conta.tipo_conta}` : ''}</span>
        </div>
        <StatusConta status={conta.status} />
      </div>

      {(conta.pausa_motivo || (conta.status !== 'ativa' && conta.ultimo_erro)) && (
        <Aviso tipo={conta.status === 'erro' ? 'erro' : 'aviso'}>{conta.pausa_motivo || conta.ultimo_erro}</Aviso>
      )}

      <div className={s.numeros}>
        <div className={s.numero}><b>{r.hoje}/{r.limiteHoje}</b><span>publicados hoje</span></div>
        <div className={s.numero}><b>{r.agendadosHoje}</b><span>na fila hoje</span></div>
        <div className={s.numero}><b>{r.semana}</b><span>últimos 7 dias</span></div>
      </div>
      <p className={s.muted}>
        Último erro: {conta.ultimo_erro_em ? `${dataHora(conta.ultimo_erro_em)} — ${conta.ultimo_erro || '—'}` : 'nenhum'}
        {expira != null && <><br />Acesso {expira > 0 ? `vence em ${expira} dia(s) (renova sozinho todo dia)` : 'vencido: toque em Renovar ou reconecte'}</>}
      </p>

      <div className={s.ajustes}>
        <label className={s.campo}><span className={s.rotulo}>Apelido</span>
          <input className={s.input} value={apelido} maxLength={40} onChange={e => setApelido(e.target.value)} onBlur={() => apelido.trim() !== conta.apelido && salvar({ apelido: apelido.trim() })} />
        </label>
        <label className={s.campo}><span className={s.rotulo}>Posts por dia</span>
          <select className={s.select} value={conta.limite_dia} onChange={e => salvar({ limite_dia: Number(e.target.value) })}>
            {Array.from({ length: LIMITE_MAX_DIA }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}{n === 3 ? ' (padrão)' : ''}</option>)}
          </select>
        </label>
        <label className={s.campo}><span className={s.rotulo}>Intervalo mínimo</span>
          <select className={s.select} value={conta.intervalo_min} onChange={e => salvar({ intervalo_min: Number(e.target.value) })}>
            {[...new Set([...INTERVALOS, conta.intervalo_min])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{fmtInt(m)}{m === 120 ? ' (padrão)' : ''}</option>)}
          </select>
        </label>
      </div>
      <label className={s.check}>
        <input type="checkbox" checked={conta.conta_nova} onChange={e => salvar({ conta_nova: e.target.checked, nova_desde: e.target.checked ? hoje : null })} />
        Conta nova (1 post/dia na 1ª semana, 2/dia na 2ª)
        {conta.conta_nova && <span className={s.muted}>· hoje: {limiteEfetivo(conta, hoje)}/dia</span>}
      </label>
      <div className={s.campo}>
        <span className={s.rotulo}>Cor</span>
        <div className={s.cores}>
          {CORES.map(c => <button key={c} type="button" aria-label={`Cor ${c}`} className={`${s.cor} ${conta.cor === c ? s.corAtiva : ''}`} style={{ background: c }} onClick={() => salvar({ cor: c })} />)}
        </div>
      </div>

      <div className={s.linha}>
        {pausada
          ? <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => fazer('retomar', retomar)}><Play size={13} /> Retomar</button>
          : <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => fazer('pausar', async () => {
            await store.atualizarConta(conta.id, { status: 'pausada', pausa_motivo: 'Pausada por você.' })
            onMsg('Conta pausada: nada será publicado nela até você retomar.', 'ok')
          })}><Pause size={13} /> Pausar</button>}
        <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => fazer('renovar', async () => {
          const r = await api('renovar', { conta_id: conta.id })
          await store.carregar()
          onMsg(r?.ok === false ? (r.motivo || 'Não deu para renovar: reconecte a conta.') : (r?.motivo || 'Acesso conferido/renovado.'), r?.ok === false ? 'erro' : 'ok')
        })}>{ocupado === 'renovar' ? <Loader2 size={13} className={s.spin} /> : <RefreshCw size={13} />} Renovar</button>
        <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => fazer('reconectar', () => conectar(conta.plataforma))}>Reconectar</button>
        <button type="button" className={s.btnPerigo} style={{ minHeight: 32, fontSize: 12.5 }} disabled={!!ocupado} onClick={() => {
          if (!window.confirm(`Desconectar ${nomeConta(conta)}? O acesso salvo é apagado e os posts agendados ficam pausados.`)) return
          fazer('desconectar', async () => { await api('desconectar', { conta_id: conta.id }); await store.carregar(); onMsg('Conta desconectada.', 'ok') })
        }}><Unplug size={13} /> Desconectar</button>
      </div>
    </div>
  )
}

export default function Contas({ contas, posts, store, config, onMsg }) {
  const [abrindo, setAbrindo] = useState('')
  async function ir(p) {
    setAbrindo(p)
    try { await conectar(p) } catch (e) { onMsg(e.message, 'erro'); setAbrindo('') }
  }
  return (
    <div className={s.wrap}>
      <div className={s.card}>
        <h3 className={s.cardTitulo}>Conectar conta</h3>
        <p className={s.muted}>Usa só o login oficial da Meta. O app nunca vê sua senha, e o acesso fica guardado só no servidor.</p>
        {config && (!config.instagram || !config.facebook || !config.robo) && (
          <div style={{ marginTop: 8 }}><Aviso>
            Falta configurar no Supabase: {[!config.instagram && 'META_APP_ID, META_APP_SECRET e META_IG_CONFIG_ID (Instagram)', !config.facebook && 'segredos do Facebook', !config.robo && 'PUBLICADOR_CRON_SECRET (robô)'].filter(Boolean).join(', ')}. Veja a aba Guia.
          </Aviso></div>
        )}
        {config === false && <div style={{ marginTop: 8 }}><Aviso>A função publicador-api ainda não respondeu (deploy pendente?). Veja a aba Guia.</Aviso></div>}
        <div className={s.linha} style={{ marginTop: 10 }}>
          <button type="button" className={s.btnPrim} disabled={!!abrindo} onClick={() => ir('instagram')}>{abrindo === 'instagram' ? <Loader2 size={15} className={s.spin} /> : <Instagram size={15} />} Conectar Instagram</button>
          <button type="button" className={s.btn} disabled={!!abrindo} onClick={() => ir('facebook')}>{abrindo === 'facebook' ? <Loader2 size={15} className={s.spin} /> : <Facebook size={15} />} Conectar página do Facebook</button>
        </div>
        <p className={s.muted} style={{ marginTop: 8 }}>Instagram: precisa ser conta profissional (Comercial ou Criador). Stories só em conta Comercial.</p>
      </div>
      {!contas.length ? <div className={s.vazioBox}>Nenhuma conta conectada ainda.</div> : (
        <div className={s.grade}>
          {contas.map(c => <CartaoConta key={c.id} conta={c} posts={posts} store={store} onMsg={onMsg} />)}
        </div>
      )}
    </div>
  )
}
