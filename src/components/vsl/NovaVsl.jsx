// Nova VSL pelo painel: escolhe o vídeo, o nome e (se quiser) a capa.
// O arquivo vai direto ao R2 pelo Worker; o robô do GitHub converte.
import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, Upload, Film, ImageIcon } from 'lucide-react'
import { Field } from '../criativos/shared'
import styles from '../criativos/Criativos.module.css'
import v from './Vsl.module.css'

const LIMITE = 4 * 1024 ** 3   // 4 GB

// "Baralho Cigano — versão 2" → "baralho-cigano-versao-2"
export function nomeCurto(txt) {
  return String(txt || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
}

function prepararCapa(arquivo) {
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

export default function NovaVsl({ store, voltar }) {
  const [titulo, setTitulo] = useState('')
  const [id, setId] = useState('')
  const [idMexido, setIdMexido] = useState(false)
  const [arquivo, setArquivo] = useState(null)
  const [capa, setCapa] = useState(null)
  const [capaPrevia, setCapaPrevia] = useState('')
  const [progresso, setProgresso] = useState(null)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(false)
  const inVideo = useRef(null)
  const inCapa = useRef(null)

  useEffect(() => { if (!idMexido) setId(nomeCurto(titulo)) }, [titulo, idMexido])
  useEffect(() => () => { if (capaPrevia) URL.revokeObjectURL(capaPrevia) }, [capaPrevia])

  // Avisa se tentar fechar a página no meio do envio.
  const enviando = progresso !== null && !feito && !erro
  useEffect(() => {
    if (!enviando) return
    const h = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [enviando])

  const idOk = /^[a-z0-9][a-z0-9-]{1,60}$/.test(id)
  const idUsado = store.videos.some(x => x.id === id)
  const podeEnviar = arquivo && idOk && !idUsado && !enviando

  function escolherVideo(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)) { setErro('Escolha um arquivo de vídeo (MP4 de preferência).'); return }
    if (f.size > LIMITE) { setErro('O vídeo passa de 4 GB. Exporte com tamanho menor.'); return }
    setErro('')
    setArquivo(f)
    if (!titulo) setTitulo(f.name.replace(/\.[^.]+$/, ''))
  }

  async function escolherCapa(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      const b = await prepararCapa(f)
      setCapa(b)
      setCapaPrevia(URL.createObjectURL(b))
    } catch (err) { setErro(err.message) }
  }

  async function enviar() {
    if (!podeEnviar) return
    setErro(''); setProgresso(0)
    const { error } = await store.enviarVideo({
      id, nome: titulo.trim() || id, arquivo, capa, onProgresso: p => setProgresso(p),
    })
    if (error) { setErro(error.message); return }
    setProgresso(1)
    setFeito(true)
  }

  const mb = arquivo ? (arquivo.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : 0

  return (
    <div className={styles.content}>
      <div className={v.editorTopo}>
        <button className={v.botaoSec} onClick={voltar} disabled={enviando}><ArrowLeft size={15} /> Vídeos</button>
        <strong className={v.editorTitulo}>Nova VSL</strong>
      </div>

      {feito ? (
        <div className={v.grupo}>
          <span className={styles.sectionTitle}>Vídeo enviado! ✅</span>
          <p className={styles.hint}>
            Agora o robô está convertendo para as versões leves (720p e 360p). Leva de 5 a 15 minutos.
            Pode fechar o RM: quando terminar, a VSL aparece como pronta na lista, com o código para copiar.
          </p>
          <div><button className={styles.primaryBtn} onClick={voltar}>Ver lista de vídeos</button></div>
        </div>
      ) : (
        <div className={v.editor}>
          <div className={v.form}>
            <div className={v.grupo}>
              <span className={styles.sectionTitle}>1. Vídeo</span>
              <button className={v.escolherArquivo} onClick={() => inVideo.current?.click()} disabled={enviando}>
                <Film size={20} />
                {arquivo ? <span><strong>{arquivo.name}</strong> · {mb} MB</span> : <span>Escolher o arquivo da VSL (MP4)</span>}
              </button>
              <input ref={inVideo} type="file" accept="video/*,.mp4,.mov,.m4v" hidden onChange={escolherVideo} />
              <span className={styles.hint}>De preferência MP4 em 1080p ou 720p. Até 4 GB.</span>
            </div>

            <div className={v.grupo}>
              <span className={styles.sectionTitle}>2. Nome</span>
              <Field label="Nome da VSL (só para você)">
                <input value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ex.: Baralho Cigano v2" disabled={enviando} />
              </Field>
              <Field label="Nome curto (vai no código da página)">
                <input value={id} onChange={e => { setIdMexido(true); setId(nomeCurto(e.target.value)) }} placeholder="baralho-cigano-v2" disabled={enviando} />
                {id && !idOk && <span className={styles.fieldError}>Use pelo menos 2 letras/números (minúsculas e hífen).</span>}
                {idUsado && <span className={styles.fieldError}>Já existe uma VSL com esse nome curto.</span>}
              </Field>
            </div>

            <div className={v.grupo}>
              <span className={styles.sectionTitle}>3. Capa (opcional)</span>
              <div className={v.capaLinha}>
                {capaPrevia && <img src={capaPrevia} alt="" className={v.capaMini} />}
                <button className={v.botaoSec} onClick={() => inCapa.current?.click()} disabled={enviando}>
                  <ImageIcon size={15} /> {capa ? 'Trocar imagem' : 'Escolher imagem'}
                </button>
                <input ref={inCapa} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={escolherCapa} />
              </div>
              <span className={styles.hint}>Sem capa, o robô usa o segundo 3 do vídeo. Dá para trocar depois em Configurar.</span>
            </div>

            {erro && <div className={v.msgErro}>{erro}</div>}

            {progresso !== null && !erro ? (
              <div className={v.grupo}>
                <span className={styles.sectionTitle}>Enviando… {Math.floor(progresso * 100)}%</span>
                <div className={v.trilho}><div className={`${v.cheio} ${v.verde}`} style={{ width: `${progresso * 100}%` }} /></div>
                <span className={styles.hint}>Não feche esta página até terminar o envio.</span>
              </div>
            ) : (
              <div>
                <button className={styles.primaryBtn} onClick={enviar} disabled={!podeEnviar}>
                  <Upload size={15} /> Enviar e converter
                </button>
              </div>
            )}
          </div>

          <div className={v.lateral}>
            <div className={v.previaCaixa}>
              <span className={styles.chartLabel}>Como funciona</span>
              <ol className={v.passos}>
                <li>O vídeo sobe direto para o Cloudflare R2 (seu armazenamento grátis de 10 GB).</li>
                <li>O robô do GitHub converte para 720p e 360p (5 a 15 min) e apaga o arquivo original.</li>
                <li>A VSL aparece como pronta na lista, com o código para colar na página.</li>
              </ol>
              <span className={styles.hint}>Depois, em Configurar, você escolhe cores, textos e o botão.</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
