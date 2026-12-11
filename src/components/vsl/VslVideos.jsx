// Vídeos da VSL: lista com capa e código de incorporação, e a tela de
// configuração (aparência, textos, botão/CTA, capa) com prévia ao vivo.
import { useState, useEffect, useMemo, useRef } from 'react'
import { Copy, Check, Settings2, ArrowLeft, Upload, Plus, RotateCcw, Trash2, Loader2 } from 'lucide-react'
import { Field } from '../criativos/shared'
import { CONFIG_PADRAO, PLAYER_URL, configDe, codigoEmbed, mmss, paraSegundos } from './vsl'
import NovaVsl from './NovaVsl'
import styles from '../criativos/Criativos.module.css'
import v from './Vsl.module.css'

export default function VslVideos({ store }) {
  const [editando, setEditando] = useState(null)
  const [nova, setNova] = useState(false)
  const convertendo = store.videos.some(x => x.status === 'convertendo')

  // Enquanto o robô converte, confere a cada 15 s.
  useEffect(() => {
    if (!convertendo) return
    const t = setInterval(() => store.atualizarVideos(), 15000)
    return () => clearInterval(t)
  }, [convertendo, store.atualizarVideos])

  const video = store.videos.find(x => x.id === editando)
  if (video) return <EditorVideo video={video} store={store} voltar={() => setEditando(null)} />
  if (nova) return <NovaVsl store={store} voltar={() => setNova(false)} />

  return (
    <div className={styles.content}>
      <div className={v.editorTopo}>
        <span className={styles.hint}>{store.videos.length} VSL{store.videos.length === 1 ? '' : 's'}</span>
        <span style={{ flex: 1 }} />
        <button className={styles.primaryBtn} onClick={() => setNova(true)}><Plus size={15} /> Nova VSL</button>
      </div>
      {store.videos.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}>◆</div>
          <p>Nenhuma VSL cadastrada ainda.</p>
        </div>
      ) : (
        <div className={v.gradeVideos}>
          {store.videos.map(x => (
            <CartaoVideo key={x.id} video={x} store={store} configurar={() => setEditando(x.id)} />
          ))}
        </div>
      )}
    </div>
  )
}

function BotaoCopiar({ texto, rotulo = 'Copiar código' }) {
  const [ok, setOk] = useState(false)
  async function copiar() {
    try { await navigator.clipboard.writeText(texto) } catch {
      const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setOk(true); setTimeout(() => setOk(false), 1800)
  }
  return (
    <button className={styles.primaryBtn} onClick={copiar}>
      {ok ? <Check size={15} /> : <Copy size={15} />} {ok ? 'Copiado!' : rotulo}
    </button>
  )
}

function CartaoVideo({ video, store, configurar }) {
  const cfg = configDe(video)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const status = video.status || 'pronta'
  async function tentarDeNovo() {
    setOcupado(true); setErro('')
    const { error } = await store.reconverter(video)
    if (error) setErro(error.message)
    setOcupado(false)
  }
  async function excluir() {
    if (!window.confirm(`Excluir "${video.nome || video.id}"?`)) return
    setOcupado(true)
    const { error } = await store.excluirVideo(video.id)
    if (error) { setErro(error.message); setOcupado(false) }
  }
  if (status !== 'pronta') {
    return (
      <div className={v.cartao}>
        <div className={v.capaBox}>
          {video.capa_url ? <img src={video.capa_url} alt="" loading="lazy" /> : null}
          <div className={v.statusCapa}>
            {status === 'convertendo' && <><Loader2 size={22} className={v.girando} /><span>Convertendo… (5 a 15 min)</span></>}
            {status === 'enviando' && <span>Envio não terminou</span>}
            {status === 'erro' && <span>Deu erro na conversão</span>}
          </div>
        </div>
        <div className={v.cartaoInfo}>
          <strong>{video.nome || video.id}</strong>
          <span className={styles.hint}><code>{video.id}</code></span>
          {status === 'erro' && video.erro && <span className={v.erroTexto}>{video.erro}</span>}
          {status === 'enviando' && <span className={styles.hint}>A página foi fechada durante o envio. Exclua e envie de novo.</span>}
          {status === 'convertendo' && <span className={styles.hint}>Pode fechar o RM: a conversão continua sozinha.</span>}
          {erro && <span className={v.erroTexto}>{erro}</span>}
        </div>
        {status !== 'convertendo' && (
          <div className={v.cartaoAcoes}>
            {status === 'erro' && video.original && (
              <button className={styles.primaryBtn} onClick={tentarDeNovo} disabled={ocupado}><RotateCcw size={15} /> Tentar de novo</button>
            )}
            <button className={v.botaoSec} onClick={excluir} disabled={ocupado}><Trash2 size={15} /> Excluir</button>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className={v.cartao}>
      <div className={`${v.capaBox} ${cfg.formato === 'vertical' ? v.capaVertical : ''}`}>
        {video.capa_url ? <img src={video.capa_url} alt="" loading="lazy" /> : <span>sem capa</span>}
        <span className={v.duracao}>{mmss(video.duracao_seg)}</span>
      </div>
      <div className={v.cartaoInfo}>
        <strong>{video.nome || video.id}</strong>
        <span className={styles.hint}>
          <code>{video.id}</code> · {new Date(video.criado_em).toLocaleDateString('pt-BR')}
          {cfg.cta_tempo !== null ? ` · botão em ${mmss(cfg.cta_tempo)}` : ''}
        </span>
      </div>
      <div className={v.cartaoAcoes}>
        <BotaoCopiar texto={codigoEmbed(video.id)} />
        <button className={v.botaoSec} onClick={configurar}><Settings2 size={15} /> Configurar</button>
      </div>
    </div>
  )
}

// Redimensiona a imagem no navegador (até 1280 px, JPEG) antes de enviar.
function prepararImagem(arquivo) {
  return new Promise((ok, erro) => {
    const img = new Image()
    img.onload = () => {
      const esc = Math.min(1, 1280 / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * esc); c.height = Math.round(img.height * esc)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      c.toBlob(b => (b ? ok(b) : erro(new Error('Não consegui ler a imagem.'))), 'image/jpeg', 0.86)
      URL.revokeObjectURL(img.src)
    }
    img.onerror = () => erro(new Error('Arquivo de imagem inválido.'))
    img.src = URL.createObjectURL(arquivo)
  })
}

function EditorVideo({ video, store, voltar }) {
  const [nome, setNome] = useState(video.nome || '')
  const [cfg, setCfg] = useState(() => configDe(video))
  const [ctaTxt, setCtaTxt] = useState(cfg.cta_tempo !== null ? mmss(cfg.cta_tempo) : '')
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState(null)
  const [enviandoCapa, setEnviandoCapa] = useState(false)
  const [versaoPrevia, setVersaoPrevia] = useState(0)
  const arquivo = useRef(null)
  const muda = (k, val) => setCfg(c => ({ ...c, [k]: val }))

  const ctaSeg = paraSegundos(ctaTxt)
  const ctaInvalido = ctaTxt.trim() !== '' && (ctaSeg === null || ctaSeg > video.duracao_seg)
  const linkInvalido = cfg.cta_link && !/^https?:\/\//i.test(cfg.cta_link)

  // Prévia: o player de verdade num iframe, com a config do formulário (não conta visita).
  const [previa, setPrevia] = useState('')
  const configFinal = useMemo(() => ({ ...cfg, cta_tempo: ctaInvalido ? null : ctaSeg }), [cfg, ctaSeg, ctaInvalido])
  useEffect(() => {
    const t = setTimeout(() => setPrevia(htmlPrevia(video.id, configFinal, versaoPrevia)), 500)
    return () => clearTimeout(t)
  }, [video.id, configFinal, versaoPrevia])

  async function salvar() {
    if (ctaInvalido || linkInvalido) return
    setSalvando(true); setMsg(null)
    const limpo = {}
    for (const k of Object.keys(CONFIG_PADRAO)) limpo[k] = configFinal[k]
    const { error } = await store.salvarVideo(video.id, { nome: nome.trim() || video.id, config: limpo })
    setSalvando(false)
    setMsg(error ? { erro: true, texto: 'Não salvou: ' + error.message } : { texto: 'Salvo! As páginas já usam a nova configuração.' })
  }

  async function trocarCapa(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setEnviandoCapa(true); setMsg(null)
    try {
      const blob = await prepararImagem(f)
      const { error } = await store.enviarCapa(video.id, blob)
      setMsg(error ? { erro: true, texto: error.message } : { texto: 'Capa trocada! Já aparece nas páginas.' })
      if (!error) setVersaoPrevia(n => n + 1)
    } catch (err) {
      setMsg({ erro: true, texto: err.message })
    }
    setEnviandoCapa(false)
  }

  return (
    <div className={styles.content}>
      <div className={v.editorTopo}>
        <button className={v.botaoSec} onClick={voltar}><ArrowLeft size={15} /> Vídeos</button>
        <strong className={v.editorTitulo}>{video.nome || video.id}</strong>
        <button className={styles.primaryBtn} onClick={salvar} disabled={salvando || ctaInvalido || linkInvalido}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
      {msg && <div className={msg.erro ? v.msgErro : v.msgOk}>{msg.texto}</div>}

      <div className={v.editor}>
        <div className={v.form}>
          <Grupo titulo="Vídeo">
            <Field label="Nome (só para você)">
              <input value={nome} onChange={e => setNome(e.target.value)} placeholder={video.id} />
            </Field>
            <Field label="Capa">
              <div className={v.capaLinha}>
                {video.capa_url && <img src={video.capa_url} alt="" className={v.capaMini} />}
                <button className={v.botaoSec} onClick={() => arquivo.current?.click()} disabled={enviandoCapa}>
                  <Upload size={15} /> {enviandoCapa ? 'Enviando…' : 'Trocar capa'}
                </button>
                <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={trocarCapa} />
              </div>
              <span className={styles.hint}>JPG ou PNG. Use o mesmo formato do vídeo (16:9 ou 9:16).</span>
            </Field>
            <Field label="Formato">
              <Alternar valor={cfg.formato} onChange={x => muda('formato', x)}
                opcoes={[['horizontal', 'Horizontal 16:9'], ['vertical', 'Vertical 9:16']]} />
            </Field>
          </Grupo>

          <Grupo titulo="Cores">
            <div className={v.duasColunas}>
              <Cor label="Botão de play e aviso" valor={cfg.cor} onChange={x => muda('cor', x)} />
              <Cor label="Barra de progresso" valor={cfg.cor_barra || cfg.cor} onChange={x => muda('cor_barra', x)} />
            </div>
            <Field label={`Altura da barra: ${cfg.altura_barra}px`}>
              <input type="range" min="0" max="14" value={cfg.altura_barra} onChange={e => muda('altura_barra', Number(e.target.value))} />
            </Field>
          </Grupo>

          <Grupo titulo="Começo do vídeo">
            <Liga label="Começar sozinho sem som (autoplay inteligente)" valor={cfg.autoplay} onChange={x => muda('autoplay', x)} />
            {cfg.autoplay && (
              <div className={v.duasColunas}>
                <Field label="Aviso (linha 1)">
                  <input value={cfg.texto_aviso} onChange={e => muda('texto_aviso', e.target.value)} maxLength={80} />
                </Field>
                <Field label="Aviso (linha 2)">
                  <input value={cfg.texto_aviso2} onChange={e => muda('texto_aviso2', e.target.value)} maxLength={80} />
                </Field>
              </div>
            )}
            <Liga label='Perguntar "Continuar?" para quem volta' valor={cfg.continuar} onChange={x => muda('continuar', x)} />
            {cfg.continuar && (
              <Field label="Texto da pergunta">
                <input value={cfg.texto_continuar} onChange={e => muda('texto_continuar', e.target.value)} maxLength={100} />
              </Field>
            )}
          </Grupo>

          <Grupo titulo="Botão abaixo do vídeo (CTA)">
            <div className={v.duasColunas}>
              <Field label="Aparece em (min:seg)">
                <input value={ctaTxt} onChange={e => setCtaTxt(e.target.value)} placeholder="ex.: 9:00" inputMode="numeric" />
                {ctaInvalido && <span className={styles.fieldError}>Use min:seg, até {mmss(video.duracao_seg)}.</span>}
              </Field>
              <Field label="Texto do botão">
                <input value={cfg.cta_texto} onChange={e => muda('cta_texto', e.target.value)} maxLength={80} />
              </Field>
            </div>
            <Field label="Link (checkout)">
              <input value={cfg.cta_link} onChange={e => muda('cta_link', e.target.value.trim())} placeholder="https://pay.hotmart.com/..." />
              {linkInvalido && <span className={styles.fieldError}>O link precisa começar com https://</span>}
            </Field>
            <div className={v.duasColunas}>
              <Cor label="Cor do botão" valor={cfg.cta_cor || cfg.cor} onChange={x => muda('cta_cor', x)} />
              <Cor label="Cor do texto" valor={cfg.cta_cor_texto} onChange={x => muda('cta_cor_texto', x)} />
            </div>
            <Liga label="Levar as UTMs da página para o link" valor={cfg.passar_utms} onChange={x => muda('passar_utms', x)} />
            <Liga label="Abrir o link em nova aba" valor={cfg.cta_nova_aba} onChange={x => muda('cta_nova_aba', x)} />
            <span className={styles.hint}>Sem link, o botão não aparece. O tempo do botão também é usado na métrica "Chegaram no pitch".</span>
          </Grupo>
        </div>

        <div className={v.lateral}>
          <div className={v.previaCaixa}>
            <span className={styles.chartLabel}>Prévia (não conta visita)</span>
            <iframe title="Prévia do player" className={`${v.previa} ${cfg.formato === 'vertical' ? v.previaVertical : ''}`}
              srcDoc={previa} allow="autoplay" />
            <span className={styles.hint}>A prévia mostra as cores e os textos. O botão aparece no tempo escolhido.</span>
          </div>

          <div className={v.previaCaixa}>
            <span className={styles.chartLabel}>Código para colar na página</span>
            <pre className={v.codigo}>{codigoEmbed(video.id)}</pre>
            <BotaoCopiar texto={codigoEmbed(video.id)} />
            <span className={styles.hint}>
              Para mostrar preço ou botões da página só depois do pitch, coloque no elemento
              <code> data-vsl-aparecer=""</code> (usa o tempo do botão) ou
              <code> data-vsl-aparecer="540"</code> (segundos).
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function htmlPrevia(id, cfg, versao) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const attrs = {
    formato: cfg.formato, cor: cfg.cor, 'cor-barra': cfg.cor_barra || cfg.cor, 'altura-barra': cfg.altura_barra,
    autoplay: cfg.autoplay ? 'sim' : 'nao', 'texto-aviso': cfg.texto_aviso, 'texto-aviso2': cfg.texto_aviso2,
    continuar: 'nao', 'cta-tempo': cfg.cta_tempo ?? '', 'cta-texto': cfg.cta_texto, 'cta-link': cfg.cta_link,
    'cta-cor': cfg.cta_cor || cfg.cor, 'cta-cor-texto': cfg.cta_cor_texto,
  }
  const a = Object.entries(attrs).filter(([, val]) => val !== '' && val !== null && val !== undefined)
    .map(([k, val]) => ` data-${k}="${esc(val)}"`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:10px;background:transparent;font-family:system-ui}</style></head>
<body><div data-vsl="${esc(id)}" data-teste${a}></div>
<script src="${PLAYER_URL}/player.js?p=${versao}" async></script></body></html>`
}

function Grupo({ titulo, children }) {
  return (
    <div className={v.grupo}>
      <span className={styles.sectionTitle}>{titulo}</span>
      {children}
    </div>
  )
}

function Cor({ label, valor, onChange }) {
  const ok = /^#[0-9a-f]{6}$/i.test(valor) ? valor : '#000000'
  return (
    <Field label={label}>
      <div className={v.corLinha}>
        <input type="color" value={ok} onChange={e => onChange(e.target.value)} className={v.corAmostra} />
        <input value={valor} onChange={e => onChange(e.target.value.trim())} maxLength={9} className={v.corTexto} />
      </div>
    </Field>
  )
}

function Liga({ label, valor, onChange }) {
  return (
    <label className={v.liga}>
      <input type="checkbox" checked={!!valor} onChange={e => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

function Alternar({ valor, onChange, opcoes }) {
  return (
    <div className={styles.viewToggle}>
      {opcoes.map(([id, rot]) => (
        <button key={id} type="button" className={valor === id ? styles.viewToggleActive : ''} onClick={() => onChange(id)}>{rot}</button>
      ))}
    </div>
  )
}
