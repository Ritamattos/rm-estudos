// Aba "Esteira" (perfil Empresa): biblioteca de ofertas de concorrentes.
// Nada é coletado automaticamente: tudo entra por link, upload ou digitação.
import { useState, useMemo, useEffect } from 'react'
import { Plus, LayoutGrid, Table2, Search, MoreHorizontal, Pencil, Trash2, Megaphone, Layers } from 'lucide-react'
import SideDrawer, { DrawerCloseButton } from '../SideDrawer'
import { useDragReorder } from '../../hooks/useDragReorder'
import { useEsteiraStore } from '../../hooks/useEsteiraStore'
import {
  STATUS, TIPOS_PAGINA, TIPO_PAGINA_LABEL, FILTRO_TEMPO, ORDENS,
  filtrarOfertas, ordenarOfertas, ordenarVerif, tendencia, semVerificar, nichosDaOferta,
} from '../../lib/esteira'
import { hojeSP } from '../../lib/periodo'
import { StatusChip, Estrelas, AvisoMigracao, Tendencia } from './shared'
import NovaOferta from './NovaOferta'
import { Capa, AtivaBadge, TrocarCapa, BotaoTrocarCapa } from './Capa'
import sql026 from '../../../supabase/migrations/026_esteira_capa.sql?raw'
import sql028 from '../../../supabase/migrations/028_esteira_varios_nichos.sql?raw'
import OfertaDetalhe from './OfertaDetalhe'
import PaginaSalva from './PaginaSalva'
import s from './Esteira.module.css'

const ler = (k, d) => { try { return sessionStorage.getItem(k) ?? d } catch { return d } }
const gravar = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v) } catch { /* storage unavailable */ } }
const VISTA_KEY = 'rm-esteira-vista'
const lerVista = () => { try { return localStorage.getItem(VISTA_KEY) || 'cards' } catch { return 'cards' } }


export default function EsteiraSection({ user, navOpen = false, onCloseNav }) {
  const store = useEsteiraStore(user)
  const { draggingId, overId, dragStart, dragOver, dragEnd, drop } = useDragReorder()
  const [nicho, setNicho] = useState(() => ler('rm-esteira-nicho', '') || '')
  const [aberta, setAberta] = useState(() => ler('rm-esteira-oferta', null))
  const [vista, setVista] = useState(lerVista)
  const [nova, setNova] = useState(false)
  const [trocarCapa, setTrocarCapa] = useState(null) // oferta
  const [aviso, setAviso] = useState(null) // mensagem ao abrir uma oferta (ex.: duplicada)
  const [menu, setMenu] = useState(null)
  const [editNicho, setEditNicho] = useState(null) // { id, nome } | { id: 'novo', nome }
  const [f, setF] = useState({ busca: '', status: '', pais: '', tipo: '', tag: '', tempo: '' })
  const [ordem, setOrdem] = useState('recente')
  const hoje = hojeSP()

  useEffect(() => { gravar('rm-esteira-nicho', nicho || null) }, [nicho])
  useEffect(() => { gravar('rm-esteira-oferta', aberta) }, [aberta])
  useEffect(() => { try { localStorage.setItem(VISTA_KEY, vista) } catch { /* storage unavailable */ } }, [vista])
  // A deleted offer (or one from another account) can't stay open.
  useEffect(() => { if (!store.loading && aberta && !store.ofertas.some(o => o.id === aberta)) setAberta(null) }, [store.loading, store.ofertas, aberta])

  const verifPorOferta = useMemo(() => {
    const m = new Map()
    for (const v of store.verificacoes) { if (!m.has(v.oferta_id)) m.set(v.oferta_id, []); m.get(v.oferta_id).push(v) }
    return m
  }, [store.verificacoes])
  const ultimaVerif = id => ordenarVerif(verifPorOferta.get(id) || []).at(-1)
  const nomeNicho = id => store.nichos.find(n => n.id === id)?.nome || 'Sem nicho'
  // Every niche of the offer, e.g. "Culinária + Renda extra".
  const nomesNichos = o => {
    const nomes = nichosDaOferta(o).map(id => store.nichos.find(n => n.id === id)?.nome).filter(Boolean)
    return nomes.length ? nomes.join(' + ') : 'Sem nicho'
  }
  const contagem = useMemo(() => {
    const c = {}
    for (const o of store.ofertas) {
      const ids = nichosDaOferta(o)
      if (!ids.length) c.null = (c.null || 0) + 1
      for (const id of ids) c[id] = (c[id] || 0) + 1
    }
    return c
  }, [store.ofertas])

  const paises = useMemo(() => [...new Set(store.ofertas.map(o => o.pais).filter(Boolean))].sort(), [store.ofertas])
  const tags = useMemo(() => [...new Set(store.ofertas.flatMap(o => o.tags || []))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [store.ofertas])
  const lista = useMemo(
    () => ordenarOfertas(filtrarOfertas(store.ofertas, { ...f, nicho }, { hoje }), ordem, ultimaVerif),
    [store.ofertas, f, nicho, ordem, hoje, verifPorOferta], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const filtrosAtivos = Object.values(f).some(Boolean)

  function abrir(id, msg = null) { setAberta(id); setAviso(msg); setNova(false); onCloseNav?.() }

  async function salvarNicho() {
    const nome = editNicho.nome.trim()
    if (!nome) { setEditNicho(null); return }
    if (editNicho.id === 'novo') await store.addNicho(nome)
    else await store.renameNicho(editNicho.id, nome)
    setEditNicho(null)
  }
  async function excluirNicho(n) {
    setMenu(null)
    const qtd = contagem[n.id] || 0
    if (!confirm(`Excluir o nicho "${n.nome}"?${qtd ? ` As ${qtd} oferta(s) dele continuam salvas, com os outros nichos que tiverem (ou sem nicho).` : ''}`)) return
    await store.deleteNicho(n.id)
    if (nicho === n.id) setNicho('')
  }

  const ofertaAberta = store.ofertas.find(o => o.id === aberta)

  return (
    <div className={s.wrapper} onClick={() => setMenu(null)}>
      <SideDrawer className={s.nav} open={navOpen} onClose={onCloseNav} belowTabs>
        <div className={s.navHeader}>
          <span className={s.navTitle}>Esteira</span>
          <span className={s.navAcoes}>
            <button type="button" className={s.navAdd} title="Novo nicho" aria-label="Novo nicho" onClick={e => { e.stopPropagation(); setEditNicho({ id: 'novo', nome: '' }) }}><Plus size={13} /></button>
            <DrawerCloseButton onClose={onCloseNav} />
          </span>
        </div>
        <button type="button" className={`${s.navItem} ${!nicho && !aberta ? s.navItemAtivo : ''}`} onClick={() => { setNicho(''); setAberta(null); onCloseNav?.() }}>
          <Layers size={15} /> <span className={s.navNome}>Todas as ofertas</span> <span className={s.navQtd}>{store.ofertas.length}</span>
        </button>
        <div className={s.navLista}>
          {store.nichos.map(n => (
            <div key={n.id}
              className={`${s.navItemWrap} ${draggingId === n.id ? s.arrastando : ''} ${overId === n.id ? s.arrastarSobre : ''}`}
              draggable={editNicho?.id !== n.id}
              onDragStart={e => dragStart(e, n.id)}
              onDragOver={e => dragOver(e, n.id)}
              onDrop={e => drop(e, n.id, store.nichos.map(x => x.id), store.reorderNichos)}
              onDragEnd={dragEnd}>
              {editNicho?.id === n.id ? (
                <input className={s.navInput} autoFocus value={editNicho.nome}
                  onChange={e => setEditNicho(p => ({ ...p, nome: e.target.value }))}
                  onBlur={salvarNicho} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditNicho(null) }} />
              ) : (
                <button type="button" className={`${s.navItem} ${nicho === n.id && !aberta ? s.navItemAtivo : ''}`} onClick={() => { setNicho(n.id); setAberta(null); onCloseNav?.() }}>
                  <span className={s.navNome}>{n.nome}</span>
                  <span className={s.navQtd}>{contagem[n.id] || 0}</span>
                  <span className={s.navMenuBtn} role="button" tabIndex={0} aria-label={`Opções de ${n.nome}`}
                    onClick={e => { e.stopPropagation(); setMenu(menu === n.id ? null : n.id) }}><MoreHorizontal size={13} /></span>
                </button>
              )}
              {menu === n.id && (
                <div className={s.navDropdown} onClick={e => e.stopPropagation()}>
                  <button type="button" onClick={() => { setEditNicho({ id: n.id, nome: n.nome }); setMenu(null) }}><Pencil size={12} /> Renomear</button>
                  <button type="button" className={s.perigo} onClick={() => excluirNicho(n)}><Trash2 size={12} /> Excluir</button>
                </div>
              )}
            </div>
          ))}
          {editNicho?.id === 'novo' && (
            <input className={s.navInput} autoFocus placeholder="Nome do nicho" value={editNicho.nome}
              onChange={e => setEditNicho(p => ({ ...p, nome: e.target.value }))}
              onBlur={salvarNicho} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditNicho(null) }} />
          )}
          {contagem.null > 0 && <span className={s.navNota}>{contagem.null} oferta(s) sem nicho aparecem em “Todas”.</span>}
        </div>
        <span className={s.navNota}>Arraste os nichos para reordenar.</span>
      </SideDrawer>

      <div className={s.main}>
        {store.loading ? (
          <div className={s.vazio}><span className={s.carregando}>◆</span></div>
        ) : ofertaAberta ? (
          <OfertaDetalhe key={ofertaAberta.id} oferta={ofertaAberta} store={store} aviso={aviso} onFecharAviso={() => setAviso(null)}
            verifs={verifPorOferta.get(ofertaAberta.id) || []} onVoltar={() => { setAberta(null); setAviso(null) }} />
        ) : (
          <>
            <div className={s.topbar}>
              <div>
                <h1 className={s.titulo}>{nicho ? nomeNicho(nicho) : 'Todas as ofertas'}</h1>
                <span className={s.subtitulo}>{lista.length} oferta{lista.length === 1 ? '' : 's'}{filtrosAtivos ? ' com os filtros' : ''} · biblioteca de ofertas de concorrentes</span>
              </div>
              <button type="button" className={s.btnNova} onClick={() => setNova(true)} disabled={store.semTabelas}><Plus size={18} /> Nova oferta</button>
            </div>

            <div className={s.conteudo}>
              {store.semTabelas && <AvisoMigracao />}
              {!store.semTabelas && store.semCapa && <AvisoMigracao numero="026" sql={sql026} texto="Sem ela a capa escolhida por você ainda funciona, mas fica sem o registro de origem." />}
              {!store.semTabelas && store.semNichosExtra && <AvisoMigracao numero="028" sql={sql028} texto="Sem ela cada oferta só pode ter um nicho." />}

              <div className={s.filtros}>
                <label className={s.busca}><Search size={15} /><input value={f.busca} onChange={e => setF(p => ({ ...p, busca: e.target.value }))} placeholder="Buscar por nome ou link" aria-label="Buscar" /></label>
                <select value={f.status} onChange={e => setF(p => ({ ...p, status: e.target.value }))} aria-label="Status"><option value="">Todos os status</option>{STATUS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                <select value={f.pais} onChange={e => setF(p => ({ ...p, pais: e.target.value }))} aria-label="País"><option value="">Todos os países</option>{paises.map(x => <option key={x}>{x}</option>)}</select>
                <select value={f.tipo} onChange={e => setF(p => ({ ...p, tipo: e.target.value }))} aria-label="Tipo de página"><option value="">Todos os tipos</option>{TIPOS_PAGINA.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                <select value={f.tag} onChange={e => setF(p => ({ ...p, tag: e.target.value }))} aria-label="Tag"><option value="">Todas as tags</option>{tags.map(x => <option key={x}>{x}</option>)}</select>
                <select className={f.tempo || ordem === 'antiga' ? s.filtroTempoAtivo : ''} value={f.tempo} onChange={e => setF(p => ({ ...p, tempo: e.target.value }))} aria-label="Tempo ativa">{FILTRO_TEMPO.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
                <select value={ordem} onChange={e => setOrdem(e.target.value)} aria-label="Ordenar">{ORDENS.map(x => <option key={x.id} value={x.id}>Ordenar: {x.label}</option>)}</select>
                <span className={s.filtrosFim}>
                  {filtrosAtivos && <button type="button" className={s.btnLink} onClick={() => setF({ busca: '', status: '', pais: '', tipo: '', tag: '', tempo: '' })}>Limpar filtros</button>}
                  <span className={s.vistaToggle} role="group" aria-label="Visualização">
                    <button type="button" aria-pressed={vista === 'cards'} onClick={() => setVista('cards')} title="Cartões"><LayoutGrid size={15} /></button>
                    <button type="button" aria-pressed={vista === 'tabela'} onClick={() => setVista('tabela')} title="Tabela"><Table2 size={15} /></button>
                  </span>
                </span>
              </div>

              {lista.length === 0 ? (
                <div className={s.vazio}>
                  <div className={s.vazioIcone}>◆</div>
                  <p>{store.ofertas.length === 0 ? 'Nenhuma oferta salva ainda. Toque em “Nova oferta” para começar.' : 'Nenhuma oferta com esses filtros.'}</p>
                </div>
              ) : vista === 'cards' ? (
                <div className={s.grade}>
                  {lista.map(o => {
                    const vs = verifPorOferta.get(o.id) || []
                    const ult = ordenarVerif(vs).at(-1)
                    const atraso = semVerificar(o, vs, hoje)
                    return (
                      <div key={o.id} className={s.card} role="button" tabIndex={0} aria-label={`Abrir ${o.nome}`} onClick={() => abrir(o.id)}
                        onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrir(o.id) } }}>
                        <span className={s.capa}><Capa oferta={o} nicho={nomeNicho(o.nicho_id)} /><BotaoTrocarCapa compacto onClick={() => setTrocarCapa(o)} /></span>
                        <span className={s.cardCorpo}>
                          <span className={s.cardTopo}><StatusChip status={o.status} /><Estrelas valor={o.nota} size={12} /></span>
                          <strong className={s.cardNome}>{o.nome}</strong>
                          <span className={s.cardNicho}>{nomesNichos(o)}{o.tipo_pagina ? ` · ${TIPO_PAGINA_LABEL[o.tipo_pagina]}` : ''}{o.pais ? ` · ${o.pais}` : ''}</span>
                          <span className={s.cardInfo}>
                            <AtivaBadge oferta={o} />
                            {ult && <span><Megaphone size={12} /> {ult.anuncios_ativos} anúncio{ult.anuncios_ativos === 1 ? '' : 's'} <Tendencia t={tendencia(vs)} /></span>}
                          </span>
                          {atraso && <span className={s.atraso}>Sem verificar há {atraso} dias</span>}
                          {/* Opens the saved page without entering the offer. */}
                          <PaginaSalva oferta={o} store={store} compacto />
                        </span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className={s.tabelaWrap}>
                  <table className={s.tabela}>
                    <thead><tr><th>Oferta</th><th>Nicho</th><th>Status</th><th className={ordem === 'antiga' || f.tempo ? s.colDestaque : ''}>Tempo ativa</th><th className={s.num}>Anúncios</th><th>Tipo</th><th>País</th><th>Nota</th></tr></thead>
                    <tbody>
                      {lista.map(o => {
                        const vs = verifPorOferta.get(o.id) || []
                        const ult = ordenarVerif(vs).at(-1)
                        const atraso = semVerificar(o, vs, hoje)
                        return (
                          <tr key={o.id} onClick={() => abrir(o.id)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') abrir(o.id) }}>
                            <td><strong>{o.nome}</strong>{atraso && <small className={s.atraso}>sem verificar há {atraso} dias</small>}<span className={s.tabelaPagina}><PaginaSalva oferta={o} store={store} compacto /></span></td>
                            <td>{nomesNichos(o)}</td>
                            <td><StatusChip status={o.status} /></td>
                            <td className={ordem === 'antiga' || f.tempo ? s.colDestaque : ''}><AtivaBadge oferta={o} /></td>
                            <td className={s.num}>{ult ? <>{ult.anuncios_ativos} <Tendencia t={tendencia(vs)} /></> : '—'}</td>
                            <td>{TIPO_PAGINA_LABEL[o.tipo_pagina] || '—'}</td>
                            <td>{o.pais || '—'}</td>
                            <td><Estrelas valor={o.nota} size={12} /></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {nova && (
        <NovaOferta store={store} nichoPadrao={nicho} onClose={() => setNova(false)}
          onCriada={id => abrir(id)}
          onDuplicada={o => abrir(o.id, 'Essa oferta já está na sua lista. Abrimos a que você já tinha salvo.')} />
      )}
      {trocarCapa && <TrocarCapa oferta={trocarCapa} store={store} onClose={() => setTrocarCapa(null)} />}
    </div>
  )
}
