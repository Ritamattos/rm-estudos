// Importar vários posts de uma vez (JSON ou CSV) com prévia e conferência.
// A mídia é ligada pelo nome do arquivo: arraste os arquivos aqui.
import { useMemo, useRef, useState } from 'react'
import { Upload, FileUp, Loader2, CalendarClock, Eye } from 'lucide-react'
import {
  lerLote, acharConta, normalizarFormato, tipoPara, validarDataHora, validarQuantidade, validarMidia, validarLegenda,
  checarAgenda, repeticoes, agoraSP, dataBR, TIPOS, MODELO_JSON, MODELO_CSV, PEDIDO_CLAUDE,
} from '../../../lib/publicador'
import { prepararArquivo } from './midia'
import PreviaIG from './PreviaIG'
import { Aviso, BotaoCopiar, Janela, nomeConta } from './ui'
import s from './Publicador.module.css'

const chaveNome = n => String(n || '').trim().toLowerCase()
const mimePorNome = n => (/\.(mp4)$/i.test(n) ? 'video/mp4' : /\.mov$/i.test(n) ? 'video/quicktime' : /\.png$/i.test(n) ? 'image/png' : 'image/jpeg')

export default function Importar({ contas, posts, store, onMsg, onPronto }) {
  const [texto, setTexto] = useState('')
  const [arquivos, setArquivos] = useState({}) // nome (minúsculo) → arquivo preparado
  const [preparando, setPreparando] = useState(0)
  const [arrastando, setArrastando] = useState(false)
  const [jitter, setJitter] = useState(false)
  const [enviando, setEnviando] = useState('')
  const [previa, setPrevia] = useState(null)
  const refLote = useRef(null)
  const refMidia = useRef(null)

  async function addMidias(files) {
    const lista = [...files].filter(f => /^(image|video)\//.test(f.type) || /\.(mov|mp4)$/i.test(f.name))
    setPreparando(n => n + lista.length)
    for (const f of lista) {
      try {
        const p = await prepararArquivo(f)
        setArquivos(a => ({ ...a, [chaveNome(f.name)]: p, [chaveNome(p.nome)]: p }))
      } catch (e) { onMsg(`${f.name}: ${e.message}`, 'erro') }
      setPreparando(n => n - 1)
    }
  }
  async function abrirLote(f) { if (f) setTexto(await f.text()) }

  const { linhas, erroLeitura } = useMemo(() => {
    try { return { linhas: lerLote(texto), erroLeitura: '' } } catch (e) { return { linhas: [], erroLeitura: `Não deu para ler: ${e.message}` } }
  }, [texto])

  const analise = useMemo(() => {
    const aceitos = []
    const agora = agoraSP()
    const out = linhas.map(l => {
      const erros = []
      const conta = acharConta(l.conta, contas.filter(c => c.status !== 'desconectada'))
      if (!conta) erros.push(l.conta ? `Conta "${l.conta}" não encontrada (use o apelido).` : 'Falta a conta.')
      const dh = validarDataHora(l.data, l.hora)
      if (dh.erro) erros.push(dh.erro)
      else if (dh.local <= agora) erros.push('Horário já passou.')
      const midias = [
        ...l.arquivos.map(n => arquivos[chaveNome(n)] ? { ...arquivos[chaveNome(n)], chave: chaveNome(n) } : { faltando: n }),
        ...l.urls.map(u => ({ nome: u.split('/').pop().split('?')[0] || 'link', url: u, mime: mimePorNome(u), externo: true })),
      ]
      midias.filter(m => m.faltando).forEach(m => erros.push(`Arquivo "${m.faltando}" não foi arrastado.`))
      const ok = midias.filter(m => !m.faltando)
      const formato = normalizarFormato(l.tipo) || (ok.length > 1 ? 'carrossel' : ok.some(m => m.mime?.startsWith('video/')) ? 'video' : ok.length ? 'foto' : 'texto')
      if (l.tipo && !normalizarFormato(l.tipo)) erros.push(`Tipo "${l.tipo}" desconhecido (use foto, carrossel, reels, story ou texto).`)
      let tipo = null
      if (conta) {
        const r = tipoPara(formato, conta, ok)
        if (r.erro) erros.push(r.erro)
        else {
          tipo = r.tipo
          const q = validarQuantidade(tipo, TIPOS[tipo].midia ? midias.length : 0)
          if (q) erros.push(q)
          if (TIPOS[tipo].midia) ok.filter(m => !m.externo).forEach(m => validarMidia(m, tipo).erros.forEach(e => erros.push(`${m.nome}: ${e}`)))
          erros.push(...validarLegenda(l.legenda, conta.plataforma, tipo))
        }
      }
      if (!erros.length && conta) {
        const novo = { id: `lote${l.linha}`, conta_id: conta.id, agendado_local: dh.local, jitter_min: 0 }
        const c = checarAgenda(conta, novo, [...posts, ...aceitos])
        if (c) erros.push(c)
        else aceitos.push({ ...novo, status: 'agendado' })
      }
      return { ...l, conta_texto: l.conta, conta, tipo, local: dh.local, midias: ok, erros }
    })
    const avisos = repeticoes(out.filter(r => r.conta && !r.erros.length).map(r => ({ conta_id: r.conta.id, legenda: r.legenda, hashes: r.midias.map(m => m.hash).filter(Boolean) })), posts, contas)
    return { linhas: out, avisos }
  }, [linhas, arquivos, contas, posts])

  const validas = analise.linhas.filter(r => !r.erros.length)

  async function agendar() {
    if (!window.confirm(`Agendar ${validas.length} post(s)? (as linhas com erro ficam de fora)`)) return
    const enviados = {} // nome → mídia já no bucket (o mesmo arquivo sobe uma vez só)
    let ok = 0
    const falhas = []
    try {
      for (const [i, r] of validas.entries()) {
        setEnviando(`Post ${i + 1} de ${validas.length}…`)
        try {
          const midias = []
          for (const m of TIPOS[r.tipo].midia ? r.midias : []) {
            if (m.externo) { midias.push({ nome: m.nome, path: '', url: m.url, mime: m.mime, tamanho: 0, hash: '' }); continue }
            enviados[m.chave] ||= await store.enviarArquivo(m)
            midias.push(enviados[m.chave])
          }
          const j = jitter ? (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 10)) : 0
          await store.criarPost({ conta_id: r.conta.id, tipo: r.tipo, legenda: r.legenda, link: r.tipo === 'fb_texto' ? r.link : '', agendado_local: r.local, jitter_min: j, manter_midia: false, midias })
          ok++
        } catch (e) { falhas.push(`linha ${r.linha}: ${e.message}`) }
      }
    } finally {
      setEnviando('')
      await store.carregar()
    }
    if (ok) setTexto('')
    onPronto(`${ok} post(s) agendado(s).${falhas.length ? ` Não entraram: ${falhas.join(' · ')}` : ''}`, falhas.length ? 'aviso' : 'ok')
  }

  const nArq = new Set(Object.values(arquivos)).size
  return (
    <div className={s.wrap}>
      <div className={s.card}>
        <h3 className={s.cardTitulo}>1. Cole ou abra a lista (JSON ou CSV)</h3>
        <p className={s.muted}>Colunas: conta (apelido), data (AAAA-MM-DD), hora (HH:mm, Brasília), tipo, legenda, arquivos (separe com | ), link. Até 3 posts por dia por conta e 2 h entre eles.</p>
        <div className={s.linha} style={{ margin: '8px 0' }}>
          <BotaoCopiar texto={MODELO_JSON} rotulo="Copiar modelo JSON" />
          <BotaoCopiar texto={MODELO_CSV} rotulo="Copiar modelo CSV" />
          <BotaoCopiar texto={`${PEDIDO_CLAUDE}\n\nApelidos das minhas contas: ${contas.filter(c => c.status !== 'desconectada').map(c => c.apelido).join(', ') || '(nenhuma ainda)'}\n\nModelo:\n${MODELO_JSON}`} rotulo="Copiar pedido para o Claude" />
          <button type="button" className={s.btnSm} onClick={() => refLote.current?.click()}><FileUp size={13} /> Abrir arquivo</button>
          <input ref={refLote} type="file" hidden accept=".json,.csv,.txt,application/json,text/csv" onChange={e => { abrirLote(e.target.files[0]); e.target.value = '' }} />
        </div>
        <textarea className={s.textarea} value={texto} onChange={e => setTexto(e.target.value)} placeholder={MODELO_CSV} spellCheck={false} style={{ fontFamily: 'monospace', fontSize: 12.5 }} />
        {erroLeitura && <p className={s.erroTxt}>{erroLeitura}</p>}
      </div>

      <div className={s.card}>
        <h3 className={s.cardTitulo}>2. Arraste as fotos e vídeos</h3>
        <div className={`${s.drop} ${arrastando ? s.dropAtivo : ''}`} role="button" tabIndex={0}
          onClick={() => refMidia.current?.click()} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && refMidia.current?.click()}
          onDragOver={e => { e.preventDefault(); setArrastando(true) }} onDragLeave={() => setArrastando(false)}
          onDrop={e => { e.preventDefault(); setArrastando(false); addMidias(e.dataTransfer.files) }}>
          <Upload size={20} /><br />
          {preparando ? <><Loader2 size={13} className={s.spin} /> Preparando {preparando}…</> : `Os nomes precisam bater com a coluna “arquivos”. ${nArq} arquivo(s) prontos.`}
        </div>
        <input ref={refMidia} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" onChange={e => { addMidias(e.target.files); e.target.value = '' }} />
      </div>

      {!!analise.linhas.length && (
        <div className={s.card}>
          <div className={s.entre}>
            <h3 className={s.cardTitulo} style={{ margin: 0 }}>3. Confira ({validas.length} de {analise.linhas.length} ok)</h3>
            <label className={s.check}><input type="checkbox" checked={jitter} onChange={e => setJitter(e.target.checked)} /> Variar horários em até ±10 min</label>
          </div>
          {analise.avisos.length > 0 && <div style={{ margin: '8px 0' }}><Aviso><ul className={s.lista}>{analise.avisos.map((a, i) => <li key={i}>Conteúdo repetido: {a}</li>)}</ul></Aviso></div>}
          <div className={s.tabelaWrap}>
            <table className={s.tabela}>
              <thead><tr><th>#</th><th>Conta</th><th>Quando</th><th>Tipo</th><th>Legenda</th><th>Mídia</th><th>Situação</th><th /></tr></thead>
              <tbody>
                {analise.linhas.map(r => (
                  <tr key={r.linha} className={r.erros.length ? s.linhaRuim : ''}>
                    <td>{r.linha}</td>
                    <td>{r.conta ? <><span className={s.bolinha} style={{ background: r.conta.cor }} /> {nomeConta(r.conta)}</> : (r.conta_texto || '—')}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.local ? dataBR(r.local) : `${r.data} ${r.hora}`}</td>
                    <td>{r.tipo ? TIPOS[r.tipo].rotulo : r.tipo || '—'}</td>
                    <td style={{ maxWidth: 220 }}><span className={s.postLegenda}>{r.legenda}</span></td>
                    <td>{r.midias.length}{r.erros.some(e => e.includes('não foi arrastado')) ? ' (falta)' : ''}</td>
                    <td>{r.erros.length ? <ul className={s.lista} style={{ color: 'var(--danger)' }}>{r.erros.map((e, i) => <li key={i}>{e}</li>)}</ul> : <span className={s.okTxt}>ok</span>}</td>
                    <td>{r.conta && r.tipo && <button type="button" className={s.btnSm} onClick={() => setPrevia(r)} aria-label="Ver prévia"><Eye size={13} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={s.acoesFim}>
            {enviando && <span className={s.muted} style={{ alignSelf: 'center' }}><Loader2 size={13} className={s.spin} /> {enviando}</span>}
            <button type="button" className={s.btnPrim} disabled={!validas.length || !!enviando || preparando > 0} onClick={agendar}><CalendarClock size={15} /> Agendar {validas.length} post(s)</button>
          </div>
        </div>
      )}

      {previa && (
        <Janela titulo={`Prévia — linha ${previa.linha}`} onFechar={() => setPrevia(null)}>
          <PreviaIG conta={previa.conta} tipo={previa.tipo} legenda={previa.legenda} link={previa.link} midias={previa.midias} />
        </Janela>
      )}
    </div>
  )
}
