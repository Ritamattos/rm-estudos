// Publicador — agenda e publica posts no Instagram e em páginas do Facebook
// usando só as APIs oficiais da Meta. Tokens ficam só no servidor.
import { useEffect, useState } from 'react'
import { CalendarDays, List, Users, FileUp, BookOpen, Plus, Loader2, RefreshCw } from 'lucide-react'
import sql027 from '../../../supabase/migrations/027_publicador.sql?raw'
import { usePublicador, api } from './publicador/usePublicador'
import NovoPost from './publicador/NovoPost'
import Contas from './publicador/Contas'
import Lista from './publicador/Lista'
import Calendario from './publicador/Calendario'
import Importar from './publicador/Importar'
import Guia from './publicador/Guia'
import { Aviso, AvisoMigracao, Janela, nomeConta } from './publicador/ui'
import s from './publicador/Publicador.module.css'

const ABAS = [
  { id: 'calendario', rotulo: 'Calendário', Icon: CalendarDays },
  { id: 'lista', rotulo: 'Lista', Icon: List },
  { id: 'contas', rotulo: 'Contas', Icon: Users },
  { id: 'importar', rotulo: 'Importar', Icon: FileUp },
  { id: 'guia', rotulo: 'Guia', Icon: BookOpen },
]

// Return from the Meta login: ?publicador=ig-ok|fb-escolher|erro (no token ever).
function lerRetorno() {
  const u = new URLSearchParams(window.location.search)
  const r = u.get('publicador')
  if (!r) return null
  const dados = { tipo: r, conta: u.get('conta') || '', aviso: u.get('aviso') || '', msg: u.get('msg') || '', pendente: u.get('p') || '' }
  for (const k of ['publicador', 'conta', 'aviso', 'msg', 'p']) u.delete(k)
  const resto = u.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${resto ? `?${resto}` : ''}${window.location.hash}`)
  return dados
}

function EscolherPaginas({ pendente, onFim }) {
  const [paginas, setPaginas] = useState(null)
  const [sel, setSel] = useState([])
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  useEffect(() => {
    api('fb-paginas', { pendente }).then(r => setPaginas(r.paginas || [])).catch(e => setErro(e.message))
  }, [pendente])
  async function conectar() {
    setSalvando(true)
    try {
      const r = await api('fb-conectar', { pendente, ids: sel })
      onFim(`Conectada(s): ${r.conectadas.join(', ')}.`, 'ok')
    } catch (e) { setErro(e.message); setSalvando(false) }
  }
  return (
    <Janela titulo="Escolha as páginas do Facebook" onFechar={() => onFim('', '')}>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {!paginas && !erro && <p className={s.muted}><Loader2 size={13} className={s.spin} /> Carregando páginas…</p>}
      {paginas && !paginas.length && <p className={s.muted}>Nenhuma página encontrada. Na hora do login, marque as páginas que o app pode usar.</p>}
      {paginas?.map(p => (
        <label key={p.id} className={s.check} style={{ opacity: p.podePublicar ? 1 : 0.55 }}>
          <input type="checkbox" disabled={!p.podePublicar} checked={sel.includes(p.id)} onChange={e => setSel(l => e.target.checked ? [...l, p.id] : l.filter(x => x !== p.id))} />
          {p.foto && <img src={p.foto} alt="" width={28} height={28} style={{ borderRadius: '50%' }} referrerPolicy="no-referrer" />}
          {p.nome}{!p.podePublicar && ' (sem permissão para publicar)'}
        </label>
      ))}
      <div className={s.linha} style={{ justifyContent: 'flex-end' }}>
        <button type="button" className={s.btn} onClick={() => onFim('', '')}>Cancelar</button>
        <button type="button" className={s.btnPrim} disabled={!sel.length || salvando} onClick={conectar}>{salvando && <Loader2 size={14} className={s.spin} />} Conectar {sel.length || ''}</button>
      </div>
    </Janela>
  )
}

export default function Publicador() {
  const store = usePublicador()
  const { contas: todasContas, posts, carregando, semMigracao, erro } = store
  const contas = todasContas.filter(c => c.status !== 'desconectada')
  const [retorno] = useState(lerRetorno)
  const [aba, setAba] = useState(retorno ? 'contas' : 'calendario')
  const [editor, setEditor] = useState(null)
  const [msg, setMsg] = useState(() => {
    if (!retorno) return null
    if (retorno.tipo === 'ig-ok') return { tipo: retorno.aviso ? 'aviso' : 'ok', texto: `Instagram @${retorno.conta} conectado!${retorno.aviso === 'nao-profissional' ? ' Atenção: a conta não parece profissional (Comercial/Criador): a Meta só deixa publicar em contas profissionais.' : ''}` }
    if (retorno.tipo === 'erro') return { tipo: 'erro', texto: retorno.msg || 'Não deu para conectar.' }
    return null
  })
  const [pendente, setPendente] = useState(retorno?.tipo === 'fb-escolher' ? retorno.pendente : null)
  const [config, setConfig] = useState(null)

  useEffect(() => {
    if (semMigracao || carregando) return
    api('config').then(setConfig).catch(() => setConfig(false))
  }, [semMigracao, carregando])
  useEffect(() => { if (retorno) store.carregar() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const onMsg = (texto, tipo = 'ok') => setMsg(texto ? { texto, tipo } : null)
  const abrirEditor = x => { setEditor(x); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  if (carregando) return <div className={s.vazioBox}><Loader2 size={20} className={s.spin} /> Carregando…</div>
  if (semMigracao) return <div className={s.wrap}><AvisoMigracao sql={sql027} /><Guia sql027={sql027} /></div>

  const problemas = contas.filter(c => ['vencendo', 'erro', 'pausada'].includes(c.status))
  return (
    <div className={s.wrap}>
      {msg && <Aviso tipo={msg.tipo} onFechar={() => setMsg(null)}>{msg.texto}</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {problemas.map(c => (
        <Aviso key={c.id} tipo={c.status === 'erro' ? 'erro' : 'aviso'}>
          <strong>{nomeConta(c)}</strong>: {c.status === 'vencendo' ? 'a renovação automática do acesso falhou — toque em Renovar ou Reconectar na aba Contas.' : c.status === 'erro' ? (c.ultimo_erro || 'acesso com erro — reconecte a conta.') : `pausada${c.pausa_motivo ? ` (${c.pausa_motivo})` : ''}.`}
          {' '}<button type="button" className={s.igMais} style={{ color: 'inherit', textDecoration: 'underline' }} onClick={() => { setEditor(null); setAba('contas') }}>Ver conta</button>
        </Aviso>
      ))}

      {editor ? (
        <NovoPost key={`${editor.modo}-${editor.post?.id || editor.data || ''}`} contas={contas} posts={posts} store={store} inicial={editor}
          onFechar={() => setEditor(null)} onPronto={(t, tipo = 'ok') => { setEditor(null); onMsg(t, tipo); setAba(a => (a === 'calendario' ? a : 'lista')) }} />
      ) : (
        <>
          <div className={s.topo}>
            <div className={s.abas} role="tablist">
              {ABAS.map(a => (
                <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} className={`${s.aba} ${aba === a.id ? s.abaAtiva : ''}`} onClick={() => setAba(a.id)}>
                  <a.Icon size={14} /> {a.rotulo}
                </button>
              ))}
            </div>
            <div className={s.linha}>
              <button type="button" className={s.btnSm} onClick={() => store.carregar()} title="Atualizar" aria-label="Atualizar"><RefreshCw size={14} /></button>
              <button type="button" className={s.btnPrim} onClick={() => abrirEditor({ modo: 'novo' })} disabled={!contas.length} title={contas.length ? '' : 'Conecte uma conta primeiro'}><Plus size={15} /> Novo post</button>
            </div>
          </div>
          {aba === 'calendario' && <Calendario posts={posts} todasContas={todasContas} store={store} onEditar={abrirEditor} onMsg={onMsg} onNovoNoDia={contas.length ? d => abrirEditor({ modo: 'novo', data: d }) : null} />}
          {aba === 'lista' && <Lista contas={contas} posts={posts} todasContas={todasContas} store={store} onEditar={abrirEditor} onMsg={onMsg} />}
          {aba === 'contas' && <Contas contas={contas} posts={posts} store={store} config={config} onMsg={onMsg} />}
          {aba === 'importar' && <Importar contas={contas} posts={posts} store={store} onMsg={onMsg} onPronto={(t, tipo) => { onMsg(t, tipo); setAba('lista') }} />}
          {aba === 'guia' && <Guia sql027={sql027} />}
        </>
      )}

      {pendente && <EscolherPaginas pendente={pendente} onFim={(t, tipo) => { setPendente(null); if (t) onMsg(t, tipo); store.carregar() }} />}
    </div>
  )
}
