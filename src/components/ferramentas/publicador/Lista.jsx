// Lista de posts com filtros + o cartão de um post com as ações
// (editar, reagendar, duplicar, cancelar, publicar agora). Uma ação por vez:
// não há ações em massa.
import { useState } from 'react'
import { Pencil, CalendarClock, Copy, Ban, Send, ExternalLink, Image as ImageIcon, Film, Type, Loader2 } from 'lucide-react'
import { STATUS, TIPOS, statusDe, dataBR, horaEfetiva, agoraSP } from '../../../lib/publicador'
import { api } from './usePublicador'
import { StatusPost, nomeConta } from './ui'
import s from './Publicador.module.css'

export function CartaoPost({ post, conta, store, onEditar, onMsg }) {
  const [ocupado, setOcupado] = useState('')
  const st = statusDe(post, conta)
  const m = post.rm_pub_midias?.[0]
  const t = TIPOS[post.tipo]
  const podeMexer = ['agendado', 'pausado', 'erro'].includes(post.status)
  const ef = horaEfetiva(post)

  async function fazer(rotulo, fn) {
    setOcupado(rotulo)
    try { await fn() } catch (e) { onMsg(e.message, 'erro') }
    setOcupado('')
  }

  return (
    <div className={`${s.card} ${s.post}`} style={{ '--cor': conta?.cor }}>
      {m && !m.apagada
        ? ((m.mime || '').startsWith('video/') ? <video className={s.thumb} src={m.url} muted preload="metadata" /> : <img className={s.thumb} src={m.url} alt="" loading="lazy" />)
        : <span className={s.thumb}>{t?.midia === 'video' ? <Film size={18} /> : t?.midia ? <ImageIcon size={18} /> : <Type size={18} />}</span>}
      <div className={s.postInfo}>
        <div className={s.postMeta}>
          <StatusPost status={st} />
          <strong style={{ color: 'var(--text)' }}>{dataBR(post.agendado_local)}</strong>
          {post.jitter_min ? <span title="Horário com variação">≈ {ef.slice(11)}</span> : null}
          <span><span className={s.bolinha} style={{ background: conta?.cor || 'var(--text3)' }} /> {nomeConta(conta)}</span>
          <span>{conta?.plataforma === 'facebook' ? 'FB' : 'IG'} · {t?.rotulo || post.tipo}{post.rm_pub_midias?.length > 1 ? ` (${post.rm_pub_midias.length})` : ''}</span>
          {post.tentativas > 0 && post.status !== 'publicado' && <span>tentativa {post.tentativas}/2</span>}
        </div>
        {post.legenda && <div className={s.postLegenda}>{post.legenda}</div>}
        {post.ultimo_erro && post.status !== 'publicado' && <p className={post.status === 'erro' ? s.erroTxt : s.muted}>{post.ultimo_erro}</p>}
        {st === 'pausado' && post.status === 'agendado' && <p className={s.muted}>A conta está pausada: este post espera até você retomar a conta.</p>}
        <div className={s.linha}>
          {post.permalink && <a className={s.btnSm} href={post.permalink} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver post</a>}
          {podeMexer && <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => onEditar({ modo: 'editar', post })}><Pencil size={13} /> Editar</button>}
          {podeMexer && <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => onEditar({ modo: 'editar', post, foco: 'data' })}><CalendarClock size={13} /> Reagendar</button>}
          <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => onEditar({ modo: 'duplicar', post })}><Copy size={13} /> Duplicar</button>
          {post.status === 'agendado' && ['ativa', 'vencendo'].includes(conta?.status) && (
            <button type="button" className={s.btnSm} disabled={!!ocupado} onClick={() => {
              if (!window.confirm(`Publicar agora em ${nomeConta(conta)}?`)) return
              fazer('agora', async () => {
                if (post.agendado_local > agoraSP()) await store.editarPost(post.id, { agendado_local: agoraSP(), jitter_min: 0 })
                const r = await api('publicar-agora', { post_id: post.id })
                await store.carregar()
                const d = r?.detalhe
                onMsg(d?.resultado === 'publicado' ? 'Publicado!' : d?.resultado === 'processando' ? 'Vídeo em processamento na Meta: o robô termina em alguns minutos.' : (d?.motivo || 'Enviado. Veja o status.'), d?.resultado === 'erro' || d?.resultado === 'conta_pausada' ? 'erro' : 'ok')
              })
            }}>{ocupado === 'agora' ? <Loader2 size={13} className={s.spin} /> : <Send size={13} />} Publicar agora</button>
          )}
          {podeMexer && (
            <button type="button" className={s.btnPerigo} style={{ minHeight: 32, fontSize: 12.5 }} disabled={!!ocupado} onClick={() => {
              if (!window.confirm('Cancelar este post? Ele não será publicado.')) return
              fazer('cancelar', async () => { await store.cancelarPost(post); onMsg('Post cancelado.', 'ok') })
            }}><Ban size={13} /> Cancelar</button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Lista({ contas, posts, todasContas, store, onEditar, onMsg }) {
  const [filtroConta, setFiltroConta] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')
  const [verAntigos, setVerAntigos] = useState(false)
  const contaDe = id => todasContas.find(c => c.id === id)
  const limite = agoraSP().slice(0, 10)
  const lista = posts
    .filter(p => !filtroConta || p.conta_id === filtroConta)
    .filter(p => !filtroStatus || statusDe(p, contaDe(p.conta_id)) === filtroStatus)
    .filter(p => filtroStatus || verAntigos || p.status !== 'cancelado')
    .filter(p => verAntigos || filtroStatus || p.agendado_local.slice(0, 10) >= limite || ['erro', 'pausado', 'publicando'].includes(p.status))
    .sort((a, b) => (filtroStatus === 'publicado' ? b.agendado_local.localeCompare(a.agendado_local) : a.agendado_local.localeCompare(b.agendado_local)))

  return (
    <div className={s.wrap}>
      <div className={s.filtros}>
        <select className={s.select} value={filtroConta} onChange={e => setFiltroConta(e.target.value)} aria-label="Filtrar por conta">
          <option value="">Todas as contas</option>
          {contas.map(c => <option key={c.id} value={c.id}>{nomeConta(c)}</option>)}
        </select>
        <select className={s.select} value={filtroStatus} onChange={e => setFiltroStatus(e.target.value)} aria-label="Filtrar por status">
          <option value="">Todos os status</option>
          {['agendado', 'publicando', 'publicado', 'erro', 'pausado', 'cancelado'].map(k => <option key={k} value={k}>{STATUS[k].rotulo}</option>)}
        </select>
        <label className={s.check}><input type="checkbox" checked={verAntigos} onChange={e => setVerAntigos(e.target.checked)} /> Mostrar dias passados e cancelados</label>
      </div>
      {!lista.length ? <div className={s.vazioBox}>Nenhum post aqui.</div> : (
        <div className={s.posts}>
          {lista.map(p => <CartaoPost key={p.id} post={p} conta={contaDe(p.conta_id)} store={store} onEditar={onEditar} onMsg={onMsg} />)}
        </div>
      )}
    </div>
  )
}
