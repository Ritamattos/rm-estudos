// Detail of one competitor offer, in tabs. Fields save when you leave them.
import { useState, useEffect } from 'react'
import { ArrowLeft, Trash2, Plus, X, Archive, History, Info } from 'lucide-react'
import {
  STATUS, TIPOS_PAGINA, MOEDAS, ETAPAS_FUNIL, ETAPA_LABEL,
  linkBibliotecaAnuncios, linkSalvarArquivo, linkCopiasArquivo, dataBR, normalizarLink,
} from '../../lib/esteira'
import { parseNum, numToInput } from '../criativos/shared'
import { StatusChip, Estrelas, LinkAbrir } from './shared'
import Anotacoes from './Anotacoes'
import Galeria from './Galeria'
import Evolucao from './Evolucao'
import { Capa, AtivaBadge, TrocarCapa, BotaoTrocarCapa } from './Capa'
import s from './Esteira.module.css'

// Offers that already had one automatic-cover try in this session.
const TENTOU_CAPA = new Set()

const ABAS = [
  { id: 'resumo', label: 'Resumo' },
  { id: 'esteira', label: 'Esteira' },
  { id: 'anotacoes', label: 'Anotações' },
  { id: 'arquivos', label: 'Arquivos' },
  { id: 'criativos', label: 'Criativos' },
  { id: 'evolucao', label: 'Evolução' },
]

// Text field that saves on blur (Enter also leaves the field).
function Campo({ label, valor, onSalvar, placeholder, inputMode, className, tipo = 'text', dica }) {
  const [v, setV] = useState(valor ?? '')
  useEffect(() => { setV(valor ?? '') }, [valor])
  return (
    <label className={`${s.campo} ${className || ''}`}>
      <span>{label}</span>
      <input type={tipo} value={v} placeholder={placeholder} inputMode={inputMode}
        onChange={e => setV(e.target.value)}
        onBlur={() => { if (String(v) !== String(valor ?? '')) onSalvar(v) }}
        onKeyDown={e => { if (e.key === 'Enter' && tipo !== 'date') e.currentTarget.blur() }} />
      {dica && <small className={s.muted}>{dica}</small>}
    </label>
  )
}

function CampoLink({ label, valor, onSalvar, placeholder }) {
  return (
    <div className={s.campoLink}>
      <Campo label={label} valor={valor} onSalvar={onSalvar} placeholder={placeholder} inputMode="url" />
      <LinkAbrir url={valor} />
    </div>
  )
}

// "Ativa desde": month+year or full date, saved as local text.
function DataFlex({ label, valor, onSalvar }) {
  const completa = /^\d{4}-\d{2}-\d{2}$/.test(valor || '')
  const [modo, setModo] = useState(completa ? 'dia' : 'mes')
  return (
    <div className={s.campo}>
      <span>{label}</span>
      <span className={s.dataFlex}>
        {modo === 'mes'
          ? <input type="month" value={(valor || '').slice(0, 7)} onChange={e => onSalvar(e.target.value)} />
          : <input type="date" value={completa ? valor : ''} onChange={e => onSalvar(e.target.value)} />}
        <select value={modo} onChange={e => setModo(e.target.value)} aria-label="Precisão da data">
          <option value="mes">Mês/ano</option><option value="dia">Data completa</option>
        </select>
        {valor && <button type="button" className={s.iconBtn} onClick={() => onSalvar('')} aria-label="Limpar data" title="Limpar"><X size={14} /></button>}
      </span>
    </div>
  )
}

function Funil({ oferta, salvar }) {
  const itens = Array.isArray(oferta.funil) ? oferta.funil : []
  const gravar = next => salvar({ funil: next })
  const add = etapa => gravar([...itens, { id: crypto.randomUUID?.() || String(Date.now()), etapa, nome: '', preco: null, link: '', nota: '' }])
  const mudar = (id, patch) => gravar(itens.map(i => (i.id === id ? { ...i, ...patch } : i)))
  const ordem = Object.fromEntries(ETAPAS_FUNIL.map((e, i) => [e.id, i]))
  const lista = [...itens].sort((a, b) => (ordem[a.etapa] ?? 9) - (ordem[b.etapa] ?? 9))
  return (
    <div className={s.bloco}>
      <p className={s.muted}>Os produtos da oferta, na ordem em que aparecem para o cliente.</p>
      {lista.length === 0 && <p className={s.muted}>Nada na esteira ainda.</p>}
      <ol className={s.funil}>
        {lista.map(i => (
          <li key={i.id} className={`${s.funilItem} ${s[`etapa_${i.etapa}`]}`}>
            <div className={s.funilHead}>
              <select value={i.etapa} onChange={e => mudar(i.id, { etapa: e.target.value })} aria-label="Etapa">
                {ETAPAS_FUNIL.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
              <button type="button" className={s.iconBtn} onClick={() => { if (confirm(`Remover ${ETAPA_LABEL[i.etapa]}${i.nome ? ` "${i.nome}"` : ''}?`)) gravar(itens.filter(x => x.id !== i.id)) }} aria-label="Remover da esteira"><Trash2 size={14} /></button>
            </div>
            <div className={s.formGrid}>
              <Campo label="Nome" valor={i.nome} onSalvar={v => mudar(i.id, { nome: v.trim() })} placeholder="Ex: Baralho + bônus" />
              <Campo label={`Preço (${oferta.moeda})`} valor={numToInput(i.preco)} inputMode="decimal" onSalvar={v => mudar(i.id, { preco: parseNum(v) })} placeholder="Ex: 27" />
              <div className={`${s.campoLink} ${s.span2}`}>
                <Campo label="Link" valor={i.link} onSalvar={v => mudar(i.id, { link: v.trim() })} inputMode="url" placeholder="https://..." />
                <LinkAbrir url={i.link} />
              </div>
              <Campo label="Nota" className={s.span2} valor={i.nota} onSalvar={v => mudar(i.id, { nota: v })} placeholder="O que chamou atenção" />
            </div>
          </li>
        ))}
      </ol>
      <div className={s.linha}>
        {ETAPAS_FUNIL.map(e => <button key={e.id} type="button" className={s.btnSm} onClick={() => add(e.id)}><Plus size={13} /> {e.label}</button>)}
      </div>
    </div>
  )
}

export default function OfertaDetalhe({ oferta, store, verifs, aviso, onFecharAviso, onVoltar }) {
  const [aba, setAba] = useState('resumo')
  const [erro, setErro] = useState(null)
  const [trocarCapa, setTrocarCapa] = useState(false)
  const [capaMsg, setCapaMsg] = useState(null)
  const o = oferta
  const nomeNicho = store.nichos.find(n => n.id === o.nicho_id)?.nome

  async function capaAuto(opts, motivo) {
    setCapaMsg('Gerando capa…')
    const r = await store.gerarCapaAuto(o.id, opts)
    setCapaMsg(r?.data ? `Capa gerada ${motivo}.` : r?.erro ? `Capa automática não gerada: ${r.erro}. Use “Trocar capa”.` : null)
    if (r?.data) setTimeout(() => setCapaMsg(null), 3000)
  }

  // Offer without a cover: one try per session when it's opened (never in bulk).
  useEffect(() => {
    if (o.capa_url || store.semTabelas || TENTOU_CAPA.has(o.id)) return
    TENTOU_CAPA.add(o.id)
    capaAuto({}, 'automaticamente')
  }, [o.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar(patch) {
    const res = await store.updateOferta(o.id, patch)
    if (res?.duplicada) setErro(`Esse link já é de outra oferta: “${res.duplicada.nome}”.`)
    else if (res?.error) setErro('Não foi possível salvar. Verifique a conexão.')
    else {
      setErro(null)
      // New link: cover from its preview image (a manual cover is kept).
      if ('link_vendas' in patch) capaAuto({ so: 'link' }, 'pelo link')
    }
  }
  async function excluir() {
    if (!confirm(`Excluir a oferta "${o.nome}" com todos os arquivos, criativos e verificações?`)) return
    await store.deleteOferta(o.id)
    onVoltar()
  }
  const salvarPageId = v => {
    const id = v.replace(/\D/g, '')
    salvar({ fb_page_id: id, ...(id ? { link_ads_library: linkBibliotecaAnuncios(id) } : {}) })
  }

  return (
    <div className={s.detalhe}>
      <div className={s.detTopo}>
        <button type="button" className={s.voltar} onClick={onVoltar} aria-label="Voltar para a lista" title="Voltar"><ArrowLeft size={18} /></button>
        <span className={s.detCapa}>
          <Capa oferta={o} nicho={nomeNicho} pequena />
          <BotaoTrocarCapa compacto onClick={() => setTrocarCapa(true)} />
        </span>
        <div className={s.detTitulo}>
          <input className={s.nomeInput} defaultValue={o.nome} key={o.nome} aria-label="Nome da oferta"
            onBlur={e => { const v = e.target.value.trim(); if (v && v !== o.nome) salvar({ nome: v }); else e.target.value = o.nome }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          <span className={s.detMeta}>
            <StatusChip status={o.status} />
            <Estrelas valor={o.nota} onChange={v => salvar({ nota: v })} />
            <AtivaBadge oferta={o} grande />
            <LinkAbrir url={o.link_vendas}>Página de vendas</LinkAbrir>
            <button type="button" className={s.btnLink} onClick={() => setTrocarCapa(true)}>Trocar capa</button>
          </span>
          {capaMsg && <span className={s.muted} aria-live="polite">{capaMsg}</span>}
        </div>
        <button type="button" className={`${s.iconBtn} ${s.iconPerigo}`} onClick={excluir} title="Excluir oferta" aria-label="Excluir oferta"><Trash2 size={16} /></button>
      </div>

      {aviso && <div className={s.alertaDup}><Info size={15} /> {aviso} <button type="button" className={s.iconBtn} onClick={onFecharAviso} aria-label="Fechar aviso"><X size={14} /></button></div>}
      {erro && <p className={s.erro}>{erro}</p>}

      <div className={s.abas} role="tablist">
        {ABAS.map(a => (
          <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} className={aba === a.id ? s.abaAtiva : ''} onClick={() => setAba(a.id)}>
            {a.label}
            {a.id === 'evolucao' && verifs.length > 0 && <span className={s.abaQtd}>{verifs.length}</span>}
            {a.id === 'esteira' && (o.funil || []).length > 0 && <span className={s.abaQtd}>{o.funil.length}</span>}
          </button>
        ))}
      </div>

      {aba === 'resumo' && (
        <div className={s.bloco}>
          <section className={s.painel}>
            <h3 className={s.painelTitulo}>Dados</h3>
            <div className={s.formGrid}>
              <Campo label="Nome" valor={o.nome} onSalvar={v => v.trim() && salvar({ nome: v.trim() })} />
              <label className={s.campo}><span>Nicho</span>
                <select value={o.nicho_id || ''} onChange={e => salvar({ nicho_id: e.target.value || null })}>
                  <option value="">Sem nicho</option>
                  {store.nichos.map(n => <option key={n.id} value={n.id}>{n.nome}</option>)}
                </select>
              </label>
              <label className={s.campo}><span>Status</span>
                <select value={o.status} onChange={e => salvar({ status: e.target.value })}>{STATUS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
              </label>
              <label className={s.campo}><span>Tipo</span>
                <select value={o.tipo_pagina} onChange={e => salvar({ tipo_pagina: e.target.value })}><option value="">—</option>{TIPOS_PAGINA.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
              </label>
              <Campo label="País" valor={o.pais} onSalvar={v => salvar({ pais: v.trim().toUpperCase() })} placeholder="Ex: BR" />
              <Campo label="Idioma" valor={o.idioma} onSalvar={v => salvar({ idioma: v.trim() })} placeholder="Ex: Português" />
              <Campo label="Ticket aproximado" valor={numToInput(o.ticket)} inputMode="decimal" onSalvar={v => salvar({ ticket: v.trim() ? parseNum(v) : null })} placeholder="Ex: 47" />
              <label className={s.campo}><span>Moeda</span><select value={o.moeda} onChange={e => salvar({ moeda: e.target.value })}>{MOEDAS.map(m => <option key={m}>{m}</option>)}</select></label>
              <Campo label="Plataforma de checkout" valor={o.checkout_plataforma} onSalvar={v => salvar({ checkout_plataforma: v.trim() })} placeholder="Ex: Kiwify" />
              <Campo label="De onde achei" valor={o.origem} onSalvar={v => salvar({ origem: v.trim() })} placeholder="Ex: Biblioteca de Anúncios" />
              <Campo label="Tags (separe por vírgula)" className={s.span2} valor={(o.tags || []).join(', ')} onSalvar={v => salvar({ tags: v.split(',').map(t => t.trim()).filter(Boolean) })} placeholder="Ex: low ticket, baralho" />
            </div>
          </section>

          <section className={s.painel}>
            <h3 className={s.painelTitulo}>Tempo ativa</h3>
            <div className={s.formGrid}>
              <DataFlex label="Ativa desde" valor={o.ativa_desde} onSalvar={v => salvar({ ativa_desde: v })} />
              <DataFlex label="Parou em · opcional" valor={o.parou_em} onSalvar={v => salvar({ parou_em: v })} />
            </div>
            <p className={s.destaqueTempo}>{o.ativa_desde ? <AtivaBadge oferta={o} grande /> : 'Informe “Ativa desde” para ver há quanto tempo está no ar.'}{o.parou_em ? <span className={s.muted}> parou em {dataBR(o.parou_em)}</span> : ''}</p>
          </section>

          <section className={s.painel}>
            <h3 className={s.painelTitulo}>Links</h3>
            <div className={s.formGrid}>
              <CampoLink label="Página de vendas" valor={o.link_vendas} onSalvar={v => v.trim() && normalizarLink(v) && salvar({ link_vendas: v.trim() })} />
              <CampoLink label="Checkout" valor={o.link_checkout} onSalvar={v => salvar({ link_checkout: v.trim() })} />
              <CampoLink label="Página do Facebook" valor={o.link_facebook} onSalvar={v => salvar({ link_facebook: v.trim() })} />
              <CampoLink label="Perfil do Instagram" valor={o.link_instagram} onSalvar={v => salvar({ link_instagram: v.trim() })} />
              <CampoLink label="VSL ou vídeo" valor={o.link_video} onSalvar={v => salvar({ link_video: v.trim() })} />
              <Campo label="ID da página do Facebook" valor={o.fb_page_id} inputMode="numeric" onSalvar={salvarPageId} placeholder="Ex: 116700222203350"
                dica="Preencha e o link da Biblioteca de Anúncios é montado sozinho." />
              <CampoLink label="Biblioteca de Anúncios da Meta" valor={o.link_ads_library} onSalvar={v => salvar({ link_ads_library: v.trim() })} />
            </div>
          </section>

          <section className={s.painel}>
            <h3 className={s.painelTitulo}><Archive size={15} /> Guardar a página</h3>
            <p className={s.muted}>Salva uma cópia da página de vendas no arquivo da internet (web.archive.org), para não perder se ela sair do ar. Depois, cole aqui o link da cópia gerada.</p>
            <div className={s.linha}>
              <a className={s.btnPrim} href={linkSalvarArquivo(o.link_vendas)} target="_blank" rel="noopener noreferrer"><Archive size={14} /> Arquivar a página</a>
              <a className={s.btnSm} href={linkCopiasArquivo(o.link_vendas)} target="_blank" rel="noopener noreferrer"><History size={13} /> Ver cópias já salvas</a>
            </div>
            <CampoLink label="Link da cópia arquivada" valor={o.link_arquivo} onSalvar={v => salvar({ link_arquivo: v.trim() })} placeholder="https://web.archive.org/web/..." />
          </section>
        </div>
      )}
      {aba === 'esteira' && <Funil oferta={o} salvar={salvar} />}
      {aba === 'anotacoes' && <Anotacoes oferta={o} salvar={salvar} />}
      {aba === 'arquivos' && <Galeria oferta={o} store={store} categoria="arquivo" />}
      {aba === 'criativos' && <Galeria oferta={o} store={store} categoria="criativo" />}
      {aba === 'evolucao' && <Evolucao oferta={o} store={store} verifs={verifs} />}
      {trocarCapa && <TrocarCapa oferta={o} store={store} onClose={() => setTrocarCapa(false)} />}
    </div>
  )
}
