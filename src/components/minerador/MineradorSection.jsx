// "Minerador" tab: offers found by the local scraper (minerador/ folder, run
// on the PC). Lists, filters, opens an offer with its ads, sends it to the
// Esteira or discards it, and shows unknown video players.
import { useState, useMemo, useEffect } from 'react'
import { Search, ArrowLeft, ExternalLink, Send, EyeOff, Eye, RotateCcw, Pickaxe, Megaphone, CalendarDays, Globe2, Users, Check, X, Terminal } from 'lucide-react'
import { useMineradorStore } from '../../hooks/useMineradorStore'
import { TIPO_LABEL, ORDENS_MIN, FILTRO_VAZIO, filtrarMinerador, ordenarMinerador, unicosDe, nomeOferta, brl, dataBR, ehPerfil } from '../../lib/minerador'
import s from './Minerador.module.css'

function Imagem({ src, alt, className }) {
  const [erro, setErro] = useState(false)
  if (!src || erro) return <span className={`${className} ${s.semImagem}`}><Pickaxe size={22} /></span>
  return <img className={className} src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setErro(true)} />
}

function Selos({ o }) {
  return (
    <span className={s.selos}>
      {o.tipo_pagina === 'vsl' && <span className={`${s.selo} ${s.seloVsl}`}>VSL</span>}
      {o.low_ticket && <span className={`${s.selo} ${s.seloLow}`}>Low ticket</span>}
      {o.validada && <span className={`${s.selo} ${s.seloVal}`}>Validada</span>}
      {o.status === 'enviada' && <span className={s.selo}>Na Esteira</span>}
      {o.sumiu_em && <span className={`${s.selo} ${s.seloSumiu}`}>Saiu do ar</span>}
    </span>
  )
}

function Forca({ valor }) {
  const v = Math.max(0, Math.min(100, valor || 0))
  const nivel = v >= 60 ? s.forcaAlta : v >= 35 ? s.forcaMedia : s.forcaBaixa
  return <span className={`${s.forca} ${nivel}`} title="Pontuação de força (0 a 100): dias no ar, anúncios com o mesmo criativo, nº de páginas e de países">{v}</span>
}

export default function MineradorSection({ user }) {
  const store = useMineradorStore(user)
  const [f, setF] = useState(FILTRO_VAZIO)
  const [ordem, setOrdem] = useState('forca')
  const [aberta, setAberta] = useState(null)
  const [verPlayers, setVerPlayers] = useState(false)

  const lista = useMemo(() => ordenarMinerador(filtrarMinerador(store.ofertas, f), ordem), [store.ofertas, f, ordem])
  const palavras = useMemo(() => unicosDe(store.ofertas, 'palavras'), [store.ofertas])
  const paises = useMemo(() => unicosDe(store.ofertas, 'paises'), [store.ofertas])
  const nichos = useMemo(() => unicosDe(store.ofertas, 'nicho'), [store.ofertas])
  const playersNovos = store.players.filter(p => p.status === 'novo')
  const ultimaColeta = store.coletas[0]
  const filtrosAtivos = JSON.stringify(f) !== JSON.stringify(FILTRO_VAZIO)
  const ofertaAberta = store.ofertas.find(o => o.id === aberta)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  useEffect(() => { window.scrollTo?.(0, 0) }, [aberta])

  if (store.loading) return <div className={s.vazio}><span className={s.carregando}>◆</span></div>
  if (ofertaAberta) return <Detalhe oferta={ofertaAberta} store={store} onVoltar={() => setAberta(null)} />

  return (
    <div className={s.pagina}>
      <div className={s.topbar}>
        <div>
          <h1 className={s.titulo}>Minerador</h1>
          <span className={s.subtitulo}>
            {lista.length} oferta{lista.length === 1 ? '' : 's'}{filtrosAtivos ? ' com os filtros' : ''}
            {ultimaColeta && <> · última coleta {dataBR(String(ultimaColeta.iniciada_em).slice(0, 10))} ({ultimaColeta.palavra}, {ultimaColeta.pais})</>}
          </span>
        </div>
        <button type="button" className={s.btnSec} onClick={() => store.reload()}><RotateCcw size={14} /> Atualizar</button>
      </div>

      {store.semTabelas ? (
        <div className={s.aviso}>As tabelas do Minerador ainda não existem. Rode a migration <b>034_minerador.sql</b> no SQL Editor do Supabase.</div>
      ) : store.ofertas.length === 0 ? (
        <ComoRodar />
      ) : (
        <>
          <div className={s.filtros}>
            <label className={s.busca}><Search size={15} /><input value={f.busca} onChange={e => set('busca', e.target.value)} placeholder="Buscar por página ou site" aria-label="Buscar" /></label>
            <select value={f.palavra} onChange={e => set('palavra', e.target.value)} aria-label="Palavra-chave"><option value="">Todas as palavras</option>{palavras.map(x => <option key={x}>{x}</option>)}</select>
            <select value={f.pais} onChange={e => set('pais', e.target.value)} aria-label="País"><option value="">Todos os países</option>{paises.map(x => <option key={x}>{x}</option>)}</select>
            {nichos.length > 0 && <select value={f.nicho} onChange={e => set('nicho', e.target.value)} aria-label="Nicho"><option value="">Todos os nichos</option>{nichos.map(x => <option key={x}>{x}</option>)}</select>}
            <select value={f.status} onChange={e => set('status', e.target.value)} aria-label="Situação">
              <option value="nova">Novas</option><option value="enviada">Enviadas à Esteira</option><option value="descartada">Descartadas</option><option value="">Todas</option>
            </select>
            <label className={s.dias}>Mín. dias <input type="number" min="0" inputMode="numeric" value={f.diasMin} onChange={e => set('diasMin', e.target.value)} aria-label="Mínimo de dias ativo" /></label>
            <select value={ordem} onChange={e => setOrdem(e.target.value)} aria-label="Ordenar">{ORDENS_MIN.map(x => <option key={x.id} value={x.id}>Ordenar: {x.label}</option>)}</select>
          </div>
          <div className={s.chips}>
            {[['vsl', 'Só VSL'], ['low', 'Só low ticket'], ['validada', 'Só validadas'], ['perfis', 'Mostrar perfis (WhatsApp, Instagram)']].map(([k, label]) => (
              <button key={k} type="button" className={`${s.chip} ${f[k] ? s.chipAtivo : ''}`} aria-pressed={f[k]} onClick={() => set(k, !f[k])}>{label}</button>
            ))}
            {filtrosAtivos && <button type="button" className={s.btnLink} onClick={() => setF(FILTRO_VAZIO)}>Limpar filtros</button>}
          </div>

          {lista.length === 0 ? (
            <div className={s.vazio}><p>Nenhuma oferta com esses filtros.</p></div>
          ) : (
            <div className={s.grade}>
              {lista.map(o => (
                <button key={o.id} type="button" className={`${s.card} ${o.status === 'descartada' ? s.cardDescartada : ''}`} onClick={() => setAberta(o.id)}>
                  <span className={s.capa}>
                    <Imagem className={s.capaImg} src={o.print_url || o.thumb_url} alt="" />
                    <Forca valor={o.forca} />
                  </span>
                  <span className={s.cardCorpo}>
                    <Selos o={o} />
                    <strong className={s.cardNome}>{nomeOferta(o)}</strong>
                    <span className={s.cardSub}>{o.pagina_nome}{o.dominio && !ehPerfil(o) ? ` · ${o.dominio}` : ''}</span>
                    <span className={s.cardInfo}>
                      <span><CalendarDays size={12} /> {o.max_dias_ativo || 0} dias</span>
                      <span><Megaphone size={12} /> {o.total_anuncios} anúncio{o.total_anuncios === 1 ? '' : 's'}</span>
                      <span><Users size={12} /> {o.paginas} pág.</span>
                      <span><Globe2 size={12} /> {(o.paises || []).join(', ') || '–'}</span>
                    </span>
                    <span className={s.cardInfo}>
                      {o.player && <span>Player: <b>{o.player}</b></span>}
                      {o.preco_brl != null && <span>{brl(o.preco_brl)}</span>}
                      {o.checkout && <span>{o.checkout}</span>}
                      {!o.analisada_em && !ehPerfil(o) && <span className={s.pendente}>página ainda não analisada</span>}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <section className={s.players}>
            <button type="button" className={s.playersTopo} onClick={() => setVerPlayers(v => !v)}>
              <span>Players desconhecidos {playersNovos.length > 0 && <span className={s.qtd}>{playersNovos.length}</span>}</span>
              <span className={s.btnLink}>{verPlayers ? 'Esconder' : 'Ver'}</span>
            </button>
            {verPlayers && (
              store.players.length === 0 ? <p className={s.nota}>Nenhum domínio de vídeo desconhecido até agora.</p> : (
                <>
                  <p className={s.nota}>Domínios de vídeo que o raspador não reconheceu. Se for um player, adicione no arquivo <code>minerador/players.json</code> e marque como adicionado.</p>
                  <ul className={s.playersLista}>
                    {store.players.map(p => (
                      <li key={p.id} className={p.status !== 'novo' ? s.playerFeito : ''}>
                        <span className={s.playerNome}><b>{p.dominio}</b> <small>{p.vezes}× · {p.status === 'novo' ? 'novo' : p.status}</small>
                          {p.exemplo_url && <a href={p.exemplo_url} target="_blank" rel="noreferrer" className={s.playerUrl}>{p.exemplo_url}</a>}</span>
                        {p.status === 'novo' ? (
                          <span className={s.playerAcoes}>
                            <button type="button" className={s.btnSm} onClick={() => store.marcarPlayer(p.id, 'adicionado')}><Check size={12} /> Adicionado</button>
                            <button type="button" className={s.btnSm} onClick={() => store.marcarPlayer(p.id, 'ignorado')}><X size={12} /> Ignorar</button>
                          </span>
                        ) : <button type="button" className={s.btnSm} onClick={() => store.marcarPlayer(p.id, 'novo')}>Desfazer</button>}
                      </li>
                    ))}
                  </ul>
                </>
              )
            )}
          </section>
          <ComoRodar compacto />
        </>
      )}
    </div>
  )
}

function ComoRodar({ compacto }) {
  const [aberto, setAberto] = useState(!compacto)
  return (
    <section className={s.comoRodar}>
      <button type="button" className={s.playersTopo} onClick={() => setAberto(v => !v)}>
        <span><Terminal size={14} /> Como buscar novas ofertas</span>
        {compacto && <span className={s.btnLink}>{aberto ? 'Esconder' : 'Ver'}</span>}
      </button>
      {aberto && (
        <>
          <p className={s.nota}>A busca roda no seu computador. No VS Code, abra o terminal (Ctrl + ') e digite:</p>
          <pre className={s.codigo}>cd minerador{'\n'}npm run minerar -- --palavras "chá emagrecedor,renda extra" --paises "BR,MX,ES,US,PT"</pre>
          <p className={s.nota}>Depois toque em “Atualizar”. Para baixar os criativos das ofertas enviadas à Esteira: <code>npm run minerar -- --baixar</code></p>
        </>
      )}
    </section>
  )
}

function Detalhe({ oferta: o, store, onVoltar }) {
  const [anuncios, setAnuncios] = useState(null)
  const [erro, setErro] = useState('')
  const [msg, setMsg] = useState(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    store.anunciosDa(o.id).then(setAnuncios).catch(e => { setErro(e.message); setAnuncios([]) })
  }, [o.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function enviar() {
    setEnviando(true); setMsg(null)
    const r = await store.enviarParaEsteira(o, anuncios || [])
    setEnviando(false)
    if (r.error) setMsg({ tipo: 'erro', texto: `Não foi possível enviar (${r.error.message}).` })
    else if (r.duplicada) setMsg({ tipo: 'ok', texto: `Essa página já estava na Esteira (“${r.duplicada.nome}”). Marquei como enviada.` })
    else setMsg({ tipo: 'ok', texto: 'Enviada para a Esteira, com a página salva e o print. O vídeo do criativo é baixado na próxima vez que você rodar o minerador no PC.' })
  }

  const precos = Array.isArray(o.precos) ? o.precos : []
  const sinais = o.sinais_vsl || []

  return (
    <div className={s.pagina}>
      <div className={s.detalheTopo}>
        <button type="button" className={s.btnSec} onClick={onVoltar}><ArrowLeft size={15} /> Voltar</button>
        <span className={s.detalheAcoes}>
          {o.status === 'descartada'
            ? <button type="button" className={s.btnSec} onClick={() => store.restaurar(o.id)}><Eye size={14} /> Restaurar</button>
            : o.status !== 'enviada' && <button type="button" className={s.btnSec} onClick={() => { store.descartar(o.id); onVoltar() }}><EyeOff size={14} /> Descartar</button>}
          {o.status === 'enviada'
            ? <span className={s.enviada}><Check size={14} /> Na Esteira</span>
            : <button type="button" className={s.btnPrim} disabled={enviando || anuncios === null || ehPerfil(o)} onClick={enviar}><Send size={14} /> {enviando ? 'Enviando…' : 'Enviar para Esteira'}</button>}
        </span>
      </div>
      {msg && <div className={msg.tipo === 'erro' ? s.avisoErro : s.avisoOk}>{msg.texto}</div>}

      <div className={s.detalheCabeca}>
        <Selos o={o} />
        <h1 className={s.titulo}>{nomeOferta(o)}</h1>
        <span className={s.subtitulo}>{o.pagina_nome}{o.paginas > 1 ? ` e mais ${o.paginas - 1} página(s)` : ''}</span>
      </div>

      <div className={s.numeros}>
        <div><span>Pontuação</span><b>{o.forca}/100</b></div>
        <div><span>Dias no ar</span><b>{o.max_dias_ativo || 0}</b></div>
        <div><span>Anúncios</span><b>{o.total_anuncios}</b><small>{o.anuncios_ativos} ativos</small></div>
        <div><span>Mesmo criativo</span><b>{o.max_criativos_iguais || 0}</b></div>
        <div><span>Países</span><b>{(o.paises || []).join(', ') || '–'}</b></div>
        <div><span>Preço</span><b>{brl(o.preco_brl)}</b></div>
      </div>

      <div className={s.blocos}>
        <section className={s.bloco}>
          <h2>Página de vendas</h2>
          <dl className={s.dados}>
            <dt>Link</dt><dd>{o.link_destino ? <a href={o.link_destino} target="_blank" rel="noreferrer">{o.link_destino} <ExternalLink size={11} /></a> : '–'}</dd>
            <dt>Tipo</dt><dd>{TIPO_LABEL[o.tipo_pagina] || (ehPerfil(o) ? 'Perfil (sem página de vendas)' : 'Ainda não analisada')}</dd>
            <dt>Player</dt><dd>{o.player || '–'}</dd>
            {sinais.length > 0 && <><dt>Sinais de VSL</dt><dd>{sinais.join(' · ')}</dd></>}
            <dt>Checkout</dt><dd>{o.checkout || '–'}{o.link_checkout && <> · <a href={o.link_checkout} target="_blank" rel="noreferrer">abrir <ExternalLink size={11} /></a></>}</dd>
            {precos.length > 0 && <><dt>Preços vistos</dt><dd>{precos.slice(0, 8).map(p => `${p.texto}${p.moeda !== 'BRL' && p.brl ? ` (${brl(p.brl)})` : ''}`).join(' · ')}</dd></>}
            {o.data_inicio && <><dt>No ar desde</dt><dd>{dataBR(o.data_inicio)}</dd></>}
            {o.analisada_em && <><dt>Analisada em</dt><dd>{dataBR(String(o.analisada_em).slice(0, 10))}</dd></>}
            {o.erro_analise && <><dt>Erro</dt><dd className={s.erroTxt}>{o.erro_analise}</dd></>}
          </dl>
        </section>
        {o.print_url && (
          <section className={s.bloco}>
            <h2>Print salvo</h2>
            <a href={o.print_url} target="_blank" rel="noreferrer" className={s.printLink}><img src={o.print_url} alt="Print da página de vendas" className={s.print} loading="lazy" /></a>
          </section>
        )}
      </div>

      <section className={s.bloco}>
        <h2>Anúncios ({anuncios ? anuncios.length : '…'})</h2>
        {erro && <p className={s.erroTxt}>{erro}</p>}
        {anuncios === null ? <p className={s.nota}>Carregando…</p> : (
          <div className={s.anuncios}>
            {anuncios.map(a => (
              <article key={a.id} className={`${s.anuncio} ${!a.ativo ? s.anuncioInativo : ''}`}>
                <Imagem className={s.anuncioImg} src={a.thumb_url} alt="" />
                <div className={s.anuncioCorpo}>
                  <span className={s.cardInfo}>
                    <span><CalendarDays size={12} /> {a.dias_ativo} dias{a.ativo ? '' : ' · saiu do ar'}</span>
                    {a.criativos_iguais > 1 && <span>{a.criativos_iguais} anúncios com este criativo</span>}
                    <span>{a.formato}</span>
                    {(a.paises || []).length > 0 && <span>{a.paises.join(', ')}</span>}
                  </span>
                  <strong>{a.page_nome}</strong>
                  {a.titulo && <span className={s.anuncioTitulo}>{a.titulo}</span>}
                  {a.texto && <p className={s.copy}>{a.texto}</p>}
                  <span className={s.anuncioLinks}>
                    {a.cta && <span className={s.selo}>{a.cta}</span>}
                    <a href={`https://www.facebook.com/ads/library/?id=${a.ad_id}`} target="_blank" rel="noreferrer">Ver na Biblioteca <ExternalLink size={11} /></a>
                    {a.video_url && <a href={a.video_url} target="_blank" rel="noreferrer">Vídeo <ExternalLink size={11} /></a>}
                    {a.page_link && <a href={a.page_link} target="_blank" rel="noreferrer">Página <ExternalLink size={11} /></a>}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
