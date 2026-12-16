// Aba "Fábrica" (perfil Empresa): painel da Fábrica de Ofertas.
// Os agentes rodam no Claude Code (pasta fabrica-ofertas), só quando a Rita
// manda. Cada etapa grava o status.json da oferta e o script
// ferramentas/sincronizar-painel.mjs copia para cá. Aqui só lemos, mais o
// vínculo com a planilha (aba Dados) para saber se a oferta vende.
import { useMemo, useState } from 'react'
import { RefreshCw, Copy, Check, ExternalLink, X, Terminal } from 'lucide-react'
import { useFabricaStore } from '../../hooks/useFabricaStore'
import {
  ETAPA, COLUNAS, AGENTES, filaPorAgente, proximoComando, numerosDaPlanilha, vereditoVendas,
  notaNivel, brl, dataCurta,
} from '../../lib/fabrica'
import { AvisoMigracao } from '../esteira/shared'
import sql035 from '../../../supabase/migrations/035_fabrica.sql?raw'
import Orbita from './Orbita'
import PainelVendas from './PainelVendas'
import s from './Fabrica.module.css'

const TIPOS = [
  { id: '', label: 'Todas' },
  { id: 'modelada', label: 'Modeladas' },
  { id: 'do-zero', label: 'Do zero' },
]

async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); return true } catch { return false }
}

function BotaoCopiar({ texto }) {
  const [ok, setOk] = useState(false)
  if (!texto) return null
  return (
    <button type="button" className={s.cmd} title="Copiar comando para colar no Claude Code"
      onClick={async e => { e.stopPropagation(); if (await copiar(texto)) { setOk(true); setTimeout(() => setOk(false), 1800) } }}>
      {ok ? <Check size={12} /> : <Terminal size={12} />}<code>{texto}</code>{!ok && <Copy size={11} className={s.cmdIcone} />}
    </button>
  )
}

function Nota({ nota }) {
  const n = notaNivel(nota)
  return <span className={`${s.nota} ${s[`nota_${n}`]}`}>{nota == null ? 'sem nota' : `${nota}/100`}</span>
}

function Cartao({ o, n, aberto, onAbrir }) {
  const v = ['em-teste', 'validada', 'morta'].includes(o.etapa) || n ? vereditoVendas(o, n) : null
  return (
    <button type="button" className={`${s.cartao} ${aberto ? s.cartaoAberto : ''}`} onClick={onAbrir}>
      <div className={s.cartaoTopo}>
        <strong className={s.cartaoNome}>{o.nome || o.slug}</strong>
        <Nota nota={o.nota} />
      </div>
      <div className={s.cartaoMeta}>
        <span>{o.tipo === 'do-zero' ? 'Do zero' : 'Modelada'}</span>
        <span>{o.formato === 'vsl' ? 'VSL' : 'Página aberta'}</span>
        {o.nicho && <span>{o.nicho}</span>}
      </div>
      <div className={s.cartaoMeta}>
        <span className={`${s.etapa} ${s[`etapa_${o.etapa}`] || ''}`}>{ETAPA[o.etapa]?.label || o.etapa}</span>
        {o.ticket_front != null && <span>{brl(o.ticket_front)}</span>}
        <span className={s.data}>{dataCurta(o.atualizado_em)}</span>
      </div>
      {v && <div className={`${s.veredito} ${s[`v_${v.id}`]}`}>{v.txt}</div>}
    </button>
  )
}

function Detalhe({ o, n, nomesPlanilha, onLigar, onFechar }) {
  const v = vereditoVendas(o, n)
  const agente = AGENTES.find(a => a.id === ETAPA[o.etapa]?.agente)
  const links = [
    ['Página da concorrente', o.link_referencia],
    ['Biblioteca de Anúncios', o.link_biblioteca],
    ['Minha página publicada', o.link_pagina_publicada],
  ].filter(([, u]) => u)
  return (
    <section className={s.detalhe} aria-label={`Detalhes de ${o.nome || o.slug}`}>
      <div className={s.detalheTopo}>
        <div>
          <h3 className={s.detalheNome}>{o.nome || o.slug}</h3>
          <span className={s.muted}>Pasta: ofertas/{o.slug}</span>
        </div>
        <button type="button" className={s.iconBtn} onClick={onFechar} aria-label="Fechar"><X size={16} /></button>
      </div>

      <div className={s.detalheGrade}>
        <div className={s.bloco}>
          <span className={s.blocoTit}>Situação</span>
          <p><span className={`${s.etapa} ${s[`etapa_${o.etapa}`] || ''}`}>{ETAPA[o.etapa]?.label || o.etapa}</span> <Nota nota={o.nota} /></p>
          {agente
            ? <p className={s.muted}>Próximo: <b>{agente.nome}</b> ({agente.papel}). Só roda quando você mandar:</p>
            : <p className={s.muted}>Oferta encerrada{o.resultado ? `: ${o.resultado}` : ''}.</p>}
          <BotaoCopiar texto={proximoComando(o)} />
          {o.aprendizado && <p className={s.aprendizado}>“{o.aprendizado}”</p>}
        </div>

        <div className={s.bloco}>
          <span className={s.blocoTit}>Funil planejado</span>
          <dl className={s.dl}>
            <dt>Front</dt><dd>{brl(o.ticket_front)}</dd>
            <dt>Ticket médio estimado</dt><dd>{brl(o.ticket_medio)}</dd>
            <dt>CPA máximo</dt><dd>{brl(o.cpa_maximo)}</dd>
          </dl>
          {links.length > 0 && (
            <div className={s.links}>
              {links.map(([rot, u]) => (
                <a key={rot} href={u} target="_blank" rel="noreferrer" className={s.link}><ExternalLink size={12} /> {rot}</a>
              ))}
            </div>
          )}
        </div>

        <div className={s.bloco}>
          <span className={s.blocoTit}>Vende ou não? (planilha)</span>
          <label className={s.muted} htmlFor={`pl-${o.id}`}>Nome desta oferta na planilha</label>
          <select id={`pl-${o.id}`} className={s.select} value={o.nome_planilha || ''} onChange={e => onLigar(o.id, e.target.value)}>
            <option value="">— escolher —</option>
            {nomesPlanilha.map(nm => <option key={nm} value={nm}>{nm}</option>)}
          </select>
          {o.nome_planilha && !n && <p className={s.muted}>Ainda sem linhas com esse nome na planilha.</p>}
          {n && (
            <dl className={s.dl}>
              <dt>Investido</dt><dd>{brl(n.investido)}</dd>
              <dt>Vendas</dt><dd>{n.vendas}</dd>
              <dt>Receita</dt><dd>{brl(n.receita)}</dd>
              <dt>Lucro bruto</dt><dd className={n.lucro >= 0 ? s.pos : s.neg}>{brl(n.lucro)}</dd>
              <dt>CPA real</dt><dd>{brl(n.cpa)}</dd>
              <dt>ROAS</dt><dd>{n.roas == null ? '—' : `${n.roas.toFixed(2).replace('.', ',')}x`}</dd>
            </dl>
          )}
          {o.nome_planilha && <div className={`${s.veredito} ${s[`v_${v.id}`]}`}>{v.txt}</div>}
        </div>
      </div>
    </section>
  )
}

export default function FabricaSection({ user }) {
  const store = useFabricaStore(user)
  const [tipo, setTipo] = useState('')
  const [agente, setAgente] = useState(null)
  const [aberta, setAberta] = useState(null)
  const [atualizando, setAtualizando] = useState(false)
  const [tela, setTela] = useState(() => { try { return sessionStorage.getItem('rm-fabrica-tela') || 'agentes' } catch { return 'agentes' } })
  function trocarTela(t) { setTela(t); try { sessionStorage.setItem('rm-fabrica-tela', t) } catch { /* storage unavailable */ } }

  const numeros = useMemo(() => {
    const m = new Map()
    for (const o of store.ofertas) m.set(o.id, numerosDaPlanilha(o.nome_planilha, store.planilha))
    return m
  }, [store.ofertas, store.planilha])
  const nomesPlanilha = useMemo(
    () => [...new Set(store.planilha.map(l => l.offer_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [store.planilha],
  )

  const fila = useMemo(() => filaPorAgente(store.ofertas), [store.ofertas])
  const lista = useMemo(() => store.ofertas.filter(o =>
    (!tipo || o.tipo === tipo) && (!agente || ETAPA[o.etapa]?.agente === agente)), [store.ofertas, tipo, agente])
  const porColuna = useMemo(() => {
    const m = Object.fromEntries(COLUNAS.map(c => [c.id, []]))
    for (const o of lista) (m[ETAPA[o.etapa]?.coluna] || m.analise).push(o)
    return m
  }, [lista])

  const resumo = useMemo(() => {
    const c = { fila: 0, teste: 0, validada: 0, vende: 0 }
    for (const o of store.ofertas) {
      if (ETAPA[o.etapa]?.agente && o.etapa !== 'em-teste') c.fila++
      if (o.etapa === 'em-teste') c.teste++
      if (o.etapa === 'validada') c.validada++
      if (vereditoVendas(o, numeros.get(o.id)).id === 'vende') c.vende++
    }
    return c
  }, [store.ofertas, numeros])

  const ofertaAberta = store.ofertas.find(o => o.id === aberta)
  const agenteSel = AGENTES.find(a => a.id === agente)

  async function atualizar() { setAtualizando(true); await store.reload(); setAtualizando(false) }

  return (
    <div className={s.wrap}>
      <div className={s.topbar}>
        <div>
          <h2 className={s.title}>Fábrica de Ofertas</h2>
          <span className={s.subtitle}>Os agentes trabalham no Claude Code, uma etapa por vez, só quando você manda.</span>
        </div>
        <div className={s.controls}>
          <div className={s.toggle} role="group" aria-label="Tela">
            <button type="button" className={tela === 'agentes' ? s.toggleOn : ''} onClick={() => trocarTela('agentes')}>Agentes</button>
            <button type="button" className={tela === 'vendas' ? s.toggleOn : ''} onClick={() => trocarTela('vendas')}>Vendas</button>
          </div>
          {tela === 'agentes' && <div className={s.toggle} role="group" aria-label="Tipo de oferta">
            {TIPOS.map(t => (
              <button key={t.id} type="button" className={tipo === t.id ? s.toggleOn : ''} onClick={() => setTipo(t.id)}>{t.label}</button>
            ))}
          </div>}
          <button type="button" className={s.syncBtn} onClick={atualizar} disabled={atualizando}>
            <RefreshCw size={14} className={atualizando ? s.spin : ''} /> Atualizar
          </button>
        </div>
      </div>

      {tela === 'vendas' ? (
        <div className={s.content}>
          <PainelVendas meses={store.meses} ofertasPlanilha={store.planilha} />
        </div>
      ) : (
      <div className={s.content}>
        {store.semTabela && <AvisoMigracao numero="035" sql={sql035} texto="Sem ela a aba Fábrica não recebe as ofertas da Fábrica de Ofertas." />}
        {store.erro && <div className={s.erro}>{store.erro}</div>}

        <div className={s.topo}>
          <div className={s.card}>
            <Orbita fila={fila} selecionado={agente} onSelecionar={setAgente} />
          </div>
          <div className={s.resumo}>
            <div className={s.kpi}><span className={s.kpiLabel}>Esperando seu OK</span><span className={s.kpiValor}>{resumo.fila}</span></div>
            <div className={s.kpi}><span className={s.kpiLabel}>Em teste</span><span className={s.kpiValor}>{resumo.teste}</span></div>
            <div className={s.kpi}><span className={s.kpiLabel}>Vendendo (planilha)</span><span className={s.kpiValor}>{resumo.vende}</span></div>
            <div className={s.kpi}><span className={s.kpiLabel}>Validadas</span><span className={s.kpiValor}>{resumo.validada}</span></div>
          </div>
        </div>

        {agenteSel && (
          <div className={s.filtroAgente}>
            Mostrando só as ofertas que esperam <b>{agenteSel.nome}</b> ({agenteSel.papel}).
            <button type="button" className={s.btnLink} onClick={() => setAgente(null)}>Mostrar todas</button>
          </div>
        )}

        {ofertaAberta && (
          <Detalhe o={ofertaAberta} n={numeros.get(ofertaAberta.id)} nomesPlanilha={nomesPlanilha}
            onLigar={store.ligarPlanilha} onFechar={() => setAberta(null)} />
        )}

        {store.loading ? (
          <div className={s.vazio}>Carregando…</div>
        ) : store.ofertas.length === 0 && !store.semTabela ? (
          <div className={s.vazio}>
            <p><b>Nenhuma oferta na Fábrica ainda.</b></p>
            <p className={s.muted}>Abra a pasta fabrica-ofertas no VS Code, rode no Claude Code:</p>
            <BotaoCopiar texto="/nova-oferta <link da página> <link da biblioteca> <dias no ar, nº de anúncios, preço>" />
            <p className={s.muted}>Cada etapa aparece aqui sozinha.</p>
          </div>
        ) : (
          <div className={s.quadro}>
            {COLUNAS.map(c => (
              <div key={c.id} className={s.coluna}>
                <div className={s.colunaTopo}><span>{c.label}</span><span className={s.contador}>{porColuna[c.id].length}</span></div>
                <div className={s.colunaLista}>
                  {porColuna[c.id].map(o => (
                    <Cartao key={o.id} o={o} n={numeros.get(o.id)} aberto={aberta === o.id}
                      onAbrir={() => setAberta(aberta === o.id ? null : o.id)} />
                  ))}
                  {porColuna[c.id].length === 0 && <span className={s.colunaVazia}>—</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  )
}
