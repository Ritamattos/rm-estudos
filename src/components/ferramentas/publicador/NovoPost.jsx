// Novo post / editar / reagendar / duplicar.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, ArrowLeft, ArrowRight, X, Send, CalendarClock, Shuffle, Loader2 } from 'lucide-react'
import {
  FORMATOS, TIPOS, tipoPara, formatoDe, validarLegenda, validarMidia, validarQuantidade, contarHashtags,
  agoraSP, somarMin, validarDataHora, checarAgenda, repeticoes, gerarVariacao, dataBR, LEGENDA_MAX,
} from '../../../lib/publicador'
import { prepararArquivo } from './midia'
import { api } from './usePublicador'
import PreviaIG from './PreviaIG'
import { Aviso, nomeConta } from './ui'
import s from './Publicador.module.css'

function horarioPadrao() {
  const [d, h] = somarMin(agoraSP(), 30).split(' ')
  const [hh, mm] = h.split(':').map(Number)
  const m5 = Math.ceil(mm / 5) * 5
  return m5 === 60 ? somarMin(`${d} ${String(hh).padStart(2, '0')}:55`, 5).split(' ') : [d, `${String(hh).padStart(2, '0')}:${String(m5).padStart(2, '0')}`]
}
const ehUrl = u => /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(String(u || '').trim())
const ATIVA = c => ['ativa', 'vencendo'].includes(c?.status)

// inicial: { modo: 'novo'|'editar'|'duplicar', post? }
export default function NovoPost({ contas, posts, store, inicial = { modo: 'novo' }, onFechar, onPronto }) {
  const { modo, post } = inicial
  const editando = modo === 'editar'
  const [padraoD, padraoH] = useMemo(horarioPadrao, [])
  const [contasSel, setContasSel] = useState(() => post ? [post.conta_id] : contas.filter(ATIVA).length === 1 ? [contas.find(ATIVA).id] : [])
  const [formato, setFormato] = useState(() => post ? formatoDe(post.tipo) : 'foto')
  const [arquivos, setArquivos] = useState(() => (post?.rm_pub_midias || []).filter(m => !m.apagada).map(m => ({ ...m, chave: m.id, existente: true })))
  const [legenda, setLegenda] = useState(post?.legenda || '')
  const [porConta, setPorConta] = useState(false)
  const [legendas, setLegendas] = useState({})
  const [link, setLink] = useState(post?.link || '')
  const [data, setData] = useState(editando ? post.agendado_local.slice(0, 10) : inicial.data || padraoD)
  const [hora, setHora] = useState(editando ? post.agendado_local.slice(11) : padraoH)
  const [jitterOn, setJitterOn] = useState(editando ? !!post.jitter_min : false)
  const [jitterMax, setJitterMax] = useState(10)
  const [manter, setManter] = useState(!!post?.manter_midia)
  const [comVariacao, setComVariacao] = useState(false)
  const [preparando, setPreparando] = useState(0)
  const [arrastando, setArrastando] = useState(false)
  const [enviando, setEnviando] = useState('')
  const [erroEnvio, setErroEnvio] = useState('')
  const [contaPrevia, setContaPrevia] = useState(null)
  const inputRef = useRef(null)
  const midiaMudou = useRef(false)

  useEffect(() => () => arquivos.forEach(a => a.previa && URL.revokeObjectURL(a.previa)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const selecionadas = contas.filter(c => contasSel.includes(c.id))
  const legDe = c => (porConta && legendas[c.id] != null ? legendas[c.id] : legenda)
  const semMidia = formato === 'texto'

  async function adicionar(files) {
    const lista = [...files].filter(f => /^(image|video)\//.test(f.type) || /\.(mov|mp4|jpe?g|png|webp|heic)$/i.test(f.name))
    if (!lista.length) return
    setPreparando(n => n + lista.length)
    for (const f of lista) {
      try {
        const p = await prepararArquivo(f)
        midiaMudou.current = true
        setArquivos(a => [...a, { ...p, chave: crypto.randomUUID() }])
      } catch (e) { setErroEnvio(`${f.name}: ${e.message}`) }
      setPreparando(n => n - 1)
    }
  }
  const mover = (i, d) => { midiaMudou.current = true; setArquivos(a => { const b = [...a]; [b[i], b[i + d]] = [b[i + d], b[i]]; return b }) }
  const remover = i => { midiaMudou.current = true; setArquivos(a => a.filter((_, k) => k !== i)) }

  // ── Validação por conta ──
  const local = `${data} ${hora}`
  const dh = validarDataHora(data, hora)
  const analise = useMemo(() => selecionadas.map(c => {
    const erros = [], avisos = []
    const r = tipoPara(formato, c, arquivos)
    if (r.erro) return { conta: c, erros: [r.erro], avisos }
    const tipo = r.tipo
    const q = validarQuantidade(tipo, semMidia ? 0 : arquivos.length)
    if (q) erros.push(q)
    if (!semMidia) arquivos.forEach(a => {
      const v = validarMidia(a, tipo)
      v.erros.forEach(e => erros.push(`${a.nome}: ${e}`))
      v.avisos.forEach(e => avisos.push(`${a.nome}: ${e}`))
    })
    erros.push(...validarLegenda(legDe(c), c.plataforma, tipo))
    if (tipo === 'fb_texto' && link && !ehUrl(link)) erros.push('O link precisa começar com https://')
    if (TIPOS[tipo].story && legDe(c).trim()) avisos.push('Story não mostra legenda (a API não publica texto no Story).')
    if (!ATIVA(c)) avisos.push(`A conta está ${c.status === 'pausada' ? 'pausada' : 'com erro'}: o post fica Pausado até você retomar a conta.`)
    return { conta: c, tipo, erros, avisos }
  }), [selecionadas, formato, arquivos, legenda, legendas, porConta, link]) // eslint-disable-line react-hooks/exhaustive-deps

  const conflitoAgenda = quando => selecionadas.map(c => checarAgenda(c, { id: post && editando ? post.id : '__novo', conta_id: c.id, agendado_local: quando, jitter_min: 0 }, posts)).filter(Boolean)
  const errosAgenda = dh.erro ? [dh.erro] : [
    ...(local <= agoraSP() ? ['Esse horário já passou. Escolha um horário futuro ou use "Publicar agora".'] : []),
    ...conflitoAgenda(local),
  ]
  const repetidos = useMemo(() => repeticoes(
    selecionadas.map(c => ({ conta_id: c.id, legenda: legDe(c), hashes: arquivos.map(a => a.hash).filter(Boolean) })),
    posts.filter(p => !(editando && p.id === post.id)), contas,
  ), [selecionadas, arquivos, legenda, legendas, porConta, posts]) // eslint-disable-line react-hooks/exhaustive-deps

  const errosConta = analise.flatMap(a => a.erros.map(e => `${nomeConta(a.conta)}: ${e}`))
  const podeSalvar = selecionadas.length > 0 && !errosConta.length && !preparando && !enviando
  const n = [...legenda].length
  const nh = contarHashtags(legenda)
  const temIG = selecionadas.some(c => c.plataforma === 'instagram') || !selecionadas.length
  const max = temIG ? LEGENDA_MAX.instagram : LEGENDA_MAX.facebook
  const previaConta = contas.find(c => c.id === contaPrevia) || selecionadas[0] || contas[0]
  const previaTipo = analise.find(a => a.conta.id === previaConta?.id)?.tipo || tipoPara(formato, previaConta || { plataforma: 'instagram' }, arquivos).tipo || 'foto'

  async function enviarMidias() {
    const out = []
    for (let i = 0; i < arquivos.length; i++) {
      const a = arquivos[i]
      if (a.existente) { out.push(a); continue }
      setEnviando(`Enviando mídia ${i + 1} de ${arquivos.length}…`)
      const m = await store.enviarArquivo(a)
      out.push(m)
      setArquivos(lista => lista.map(x => x.chave === a.chave ? { ...x, ...m, existente: true, blob: undefined } : x))
    }
    return out
  }

  async function salvar(agora) {
    setErroEnvio('')
    const quando = agora ? agoraSP() : local
    if (!agora && errosAgenda.length) return setErroEnvio(errosAgenda[0])
    if (agora) {
      const c = conflitoAgenda(quando)
      if (c.length) return setErroEnvio(c[0])
      if (selecionadas.some(x => !ATIVA(x))) return setErroEnvio('Uma das contas está pausada ou com erro: retome a conta antes de publicar agora.')
      if (!window.confirm(`Publicar agora em ${selecionadas.map(nomeConta).join(', ')}?`)) return
    }
    try {
      const midias = semMidia ? [] : await enviarMidias()
      const jitter = () => (!agora && jitterOn ? (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * jitterMax)) : 0)
      if (editando) {
        setEnviando('Salvando…')
        const a = analise[0]
        const mudouHora = quando !== post.agendado_local
        await store.editarPost(post.id, {
          tipo: a.tipo, legenda: legDe(a.conta), link: a.tipo === 'fb_texto' ? link.trim() : '', agendado_local: quando,
          jitter_min: mudouHora || jitterOn !== !!post.jitter_min ? jitter() : post.jitter_min,
          manter_midia: manter, status: ATIVA(a.conta) ? 'agendado' : 'pausado', tentativas: 0, proxima_tentativa: null, ultimo_erro: '',
        }, midiaMudou.current ? midias : null)
        if (agora) { setEnviando('Publicando…'); await api('publicar-agora', { post_id: post.id }) }
        await store.carregar()
        return onPronto(agora ? 'Post enviado para publicar. Veja o status na lista.' : `Post salvo para ${dataBR(quando)}.`)
      }
      const grupo = selecionadas.length > 1 ? crypto.randomUUID() : null
      const criados = [], falhas = []
      for (const a of analise) {
        setEnviando(`Criando post em ${nomeConta(a.conta)}…`)
        try {
          const id = await store.criarPost({ conta_id: a.conta.id, tipo: a.tipo, legenda: legDe(a.conta), link: a.tipo === 'fb_texto' ? link.trim() : '', agendado_local: quando, jitter_min: jitter(), manter_midia: manter, grupo_id: grupo, midias })
          criados.push({ id, conta: a.conta })
        } catch (e) { falhas.push(`${nomeConta(a.conta)}: ${e.message}`) }
      }
      const resultados = []
      if (agora) {
        for (const c of criados) {
          setEnviando(`Publicando em ${nomeConta(c.conta)}… (pode levar até 1 minuto)`)
          try {
            const r = await api('publicar-agora', { post_id: c.id })
            const d = r?.detalhe
            resultados.push(d?.resultado === 'publicado' ? `${nomeConta(c.conta)}: publicado!` : d?.resultado === 'processando' ? `${nomeConta(c.conta)}: vídeo em processamento na Meta, o robô termina em alguns minutos.` : `${nomeConta(c.conta)}: ${d?.motivo || 'veja o status na lista.'}`)
          } catch (e) { falhas.push(`${nomeConta(c.conta)}: ${e.message}`) }
        }
      }
      await store.carregar()
      if (falhas.length && !criados.length) { setEnviando(''); return setErroEnvio(falhas.join(' · ')) }
      onPronto([
        agora ? resultados.join(' · ') : `${criados.length} post(s) agendado(s) para ${dataBR(quando)}${jitterOn ? ' (com variação de horário)' : ''}.`,
        falhas.length ? `Não deu em: ${falhas.join(' · ')}` : '',
      ].filter(Boolean).join(' '), falhas.length ? 'aviso' : 'ok')
    } catch (e) {
      setErroEnvio(e.message)
      setEnviando('')
    }
  }

  const titulo = editando ? 'Editar post' : modo === 'duplicar' ? 'Duplicar post' : 'Novo post'
  return (
    <div className={s.editor}>
      <div className={s.form}>
        <div className={s.entre}>
          <h2 className={s.cardTitulo} style={{ margin: 0, fontSize: 18 }}>{titulo}</h2>
          <button type="button" className={s.btnSm} onClick={onFechar}><X size={14} /> Fechar</button>
        </div>
        {editando && post.status !== 'agendado' && <Aviso>Este post está como “{post.status}”. Ao salvar ele volta para Agendado (com as tentativas zeradas).</Aviso>}

        <div className={s.campo}>
          <span className={s.rotulo}>Contas {!editando && <span className={s.contador}>{contasSel.length} escolhida(s)</span>}</span>
          {!contas.length ? <p className={s.muted}>Nenhuma conta conectada. Vá na aba Contas.</p> : (
            <div className={s.linha}>
              {contas.map(c => {
                const on = contasSel.includes(c.id)
                return (
                  <button key={c.id} type="button" disabled={editando && !on} aria-pressed={on}
                    className={`${s.chip} ${on ? s.chipAtivo : ''}`}
                    onClick={() => setContasSel(l => on ? l.filter(x => x !== c.id) : [...l, c.id])}
                    title={c.status !== 'ativa' ? `Conta ${c.status}` : ''}>
                    <span className={s.bolinha} style={{ background: c.cor }} /> {nomeConta(c)}
                    <span className={s.muted} style={{ fontSize: 11 }}>{c.plataforma === 'instagram' ? 'IG' : 'FB'}{!ATIVA(c) ? ' · pausada' : ''}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className={s.campo}>
          <span className={s.rotulo}>Tipo</span>
          <div className={s.linha}>
            {FORMATOS.map(f => (
              <button key={f.id} type="button" aria-pressed={formato === f.id} className={`${s.chip} ${formato === f.id ? s.chipAtivo : ''}`} onClick={() => setFormato(f.id)}>{f.rotulo}</button>
            ))}
          </div>
        </div>

        {!semMidia && (
          <div className={s.campo}>
            <span className={s.rotulo}>Mídia {formato === 'carrossel' ? '(2 a 10 imagens, na ordem)' : ''}</span>
            <div
              className={`${s.drop} ${arrastando ? s.dropAtivo : ''}`} role="button" tabIndex={0}
              onClick={() => inputRef.current?.click()} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setArrastando(true) }} onDragLeave={() => setArrastando(false)}
              onDrop={e => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files) }}>
              <ImagePlus size={20} /><br />
              {preparando ? <><Loader2 size={13} className={s.spin} /> Preparando {preparando} arquivo(s)…</> : 'Toque para escolher ou arraste fotos/vídeos aqui'}
              <br /><span style={{ fontSize: 11.5 }}>Foto: JPG ou PNG (PNG vira JPG). Vídeo: MP4 ou MOV. Até 50 MB por arquivo.</span>
            </div>
            <input ref={inputRef} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" onChange={e => { adicionar(e.target.files); e.target.value = '' }} />
            {!!arquivos.length && (
              <div className={s.miniaturas}>
                {arquivos.map((a, i) => {
                  const ruim = analise.some(x => x.erros.some(e => e.startsWith(`${a.nome}:`)))
                  return (
                    <div key={a.chave} className={`${s.mini} ${ruim ? s.miniRuim : ''}`}>
                      {(a.mime || '').startsWith('video/') ? <video src={a.previa || a.url} muted /> : <img src={a.previa || a.url} alt="" />}
                      <div className={s.miniAcoes}>
                        {i > 0 && <button type="button" onClick={() => mover(i, -1)} aria-label="Mover para antes"><ArrowLeft size={12} /></button>}
                        {i < arquivos.length - 1 && <button type="button" onClick={() => mover(i, 1)} aria-label="Mover para depois"><ArrowRight size={12} /></button>}
                        <button type="button" onClick={() => remover(i)} aria-label="Tirar"><X size={12} /></button>
                      </div>
                      <span className={s.miniNome} title={a.nome}>{i + 1}. {a.nome}</span>
                      <span>{a.tamanho >= 1048576 ? `${(a.tamanho / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(a.tamanho / 1024))} KB`}{a.largura ? ` · ${a.largura}×${a.altura}` : ''}{a.duracao ? ` · ${Math.round(a.duracao)}s` : ''}{a.convertida ? ' · JPG' : ''}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        <div className={s.campo}>
          <span className={s.rotulo}>
            {formato === 'texto' ? 'Texto do post' : 'Legenda'}
            <span className={`${s.contador} ${n > max || (temIG && nh > 30) ? s.contadorRuim : ''}`}>
              {n.toLocaleString('pt-BR')}/{max.toLocaleString('pt-BR')}{temIG ? ` · ${nh}/30 hashtags` : ''}
            </span>
          </span>
          <textarea className={s.textarea} value={legenda} onChange={e => setLegenda(e.target.value)} placeholder="Escreva a legenda… (#hashtags no fim, se quiser)" />
          {selecionadas.length > 1 && !editando && (
            <label className={s.check}><input type="checkbox" checked={porConta} onChange={e => setPorConta(e.target.checked)} /> Legenda diferente para cada conta</label>
          )}
          <label className={s.check}><input type="checkbox" checked={comVariacao} onChange={e => setComVariacao(e.target.checked)} /> Mostrar o botão “gerar variação” (embaralha a ordem das hashtags e muda o separador)</label>
          {porConta && selecionadas.map(c => (
            <div key={c.id} className={s.campo}>
              <span className={s.rotulo}><span><span className={s.bolinha} style={{ background: c.cor }} /> {nomeConta(c)}</span>
                {comVariacao && <button type="button" className={s.btnSm} onClick={() => setLegendas(l => ({ ...l, [c.id]: gerarVariacao(legenda) }))}><Shuffle size={13} /> Gerar variação</button>}
              </span>
              <textarea className={s.textarea} style={{ minHeight: 90 }} value={legendas[c.id] ?? legenda} onChange={e => setLegendas(l => ({ ...l, [c.id]: e.target.value }))} />
            </div>
          ))}
          {comVariacao && !porConta && <div><button type="button" className={s.btnSm} onClick={() => setLegenda(gerarVariacao(legenda))}><Shuffle size={13} /> Gerar variação</button></div>}
        </div>

        {formato === 'texto' && (
          <div className={s.campo}>
            <span className={s.rotulo}>Link (opcional)</span>
            <input className={s.input} type="url" inputMode="url" value={link} onChange={e => setLink(e.target.value)} placeholder="https://…" />
          </div>
        )}

        <div className={s.card}>
          <div className={s.dupla}>
            <label className={s.campo}><span className={s.rotulo}>Data</span>
              <input className={s.input} type="date" value={data} onChange={e => setData(e.target.value)} />
            </label>
            <label className={s.campo}><span className={s.rotulo}>Hora (Brasília)</span>
              <input className={s.input} type="time" value={hora} onChange={e => setHora(e.target.value)} />
            </label>
          </div>
          <p className={s.muted} style={{ marginTop: 6 }}>Horário de Brasília (America/Sao_Paulo): <strong>{local}</strong></p>
          <div className={s.linha} style={{ marginTop: 8 }}>
            <label className={s.check}><input type="checkbox" checked={jitterOn} onChange={e => setJitterOn(e.target.checked)} /> Variar o horário em até ±</label>
            <input className={s.input} style={{ width: 70, minHeight: 32 }} type="number" min={1} max={15} value={jitterMax} disabled={!jitterOn}
              onChange={e => setJitterMax(Math.min(15, Math.max(1, Number(e.target.value) || 1)))} /> <span className={s.muted}>min (cada conta sorteia o seu)</span>
          </div>
          <label className={s.check} style={{ marginTop: 6 }}><input type="checkbox" checked={manter} onChange={e => setManter(e.target.checked)} /> Guardar a mídia depois de publicar (padrão: apaga do Supabase)</label>
        </div>

        {(errosConta.length > 0 || errosAgenda.length > 0) && (
          <Aviso tipo="erro"><ul className={s.lista}>{[...errosConta, ...errosAgenda].map((e, i) => <li key={i}>{e}</li>)}</ul></Aviso>
        )}
        {(repetidos.length > 0 || analise.some(a => a.avisos.length)) && (
          <Aviso><ul className={s.lista}>
            {repetidos.map((e, i) => <li key={`r${i}`}>Conteúdo repetido: {e} Postar igual em várias contas pode parecer spam — prefira legendas diferentes.</li>)}
            {analise.flatMap(a => a.avisos.map((e, i) => <li key={`${a.conta.id}${i}`}>{nomeConta(a.conta)}: {e}</li>))}
          </ul></Aviso>
        )}
        {erroEnvio && <Aviso tipo="erro" onFechar={() => setErroEnvio('')}>{erroEnvio}</Aviso>}

        <div className={s.acoesFim}>
          {enviando && <span className={s.muted} style={{ alignSelf: 'center' }}><Loader2 size={13} className={s.spin} /> {enviando}</span>}
          <button type="button" className={s.btn} disabled={!podeSalvar} onClick={() => salvar(true)}><Send size={15} /> Publicar agora</button>
          <button type="button" className={s.btnPrim} disabled={!podeSalvar || errosAgenda.length > 0} onClick={() => salvar(false)}><CalendarClock size={15} /> {editando ? 'Salvar' : 'Agendar'}</button>
        </div>
      </div>

      <aside className={s.previa}>
        <div className={s.entre}>
          <span className={s.rotulo}>Prévia</span>
          {selecionadas.length > 1 && (
            <select className={s.select} style={{ width: 'auto', minHeight: 30, fontSize: 12 }} value={previaConta?.id || ''} onChange={e => setContaPrevia(e.target.value)}>
              {selecionadas.map(c => <option key={c.id} value={c.id}>{nomeConta(c)}</option>)}
            </select>
          )}
        </div>
        <PreviaIG conta={previaConta} tipo={previaTipo} legenda={previaConta ? legDe(previaConta) : legenda} link={link} midias={semMidia ? [] : arquivos} />
        <p className={s.muted}>Prévia aproximada: o Instagram pode cortar um pouco diferente.</p>
      </aside>
    </div>
  )
}
