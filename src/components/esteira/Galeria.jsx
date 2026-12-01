// "Arquivos" (prints, PDF, .html of the sales page) and "Criativos"
// (competitor ad images and video links), with notes and enlarged view.
import { useState } from 'react'
import { FileText, FileCode, Film, Trash2, ImageIcon, Link2, Plus } from 'lucide-react'
import { AVISO_BYTES, MAX_BYTES, tamanhoTxt, linkCompleto } from '../../lib/esteira'
import { useColarPrint, SoltarArquivos, Ampliar, LinkAbrir } from './shared'
import s from './Esteira.module.css'

const ehImagem = a => (a.mime || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|avif)$/i.test(a.url)
const ACCEPT = { arquivo: 'image/*,application/pdf,.pdf,.html,.htm,text/html,.mhtml', criativo: 'image/*,video/*' }

function Nota({ arq, store }) {
  const [v, setV] = useState(arq.nota || '')
  return (
    <textarea className={s.notaArq} rows={2} value={v} placeholder="Anotação" aria-label="Anotação"
      onChange={e => setV(e.target.value)} onBlur={() => v !== (arq.nota || '') && store.updateArquivo(arq.id, { nota: v })} />
  )
}

export default function Galeria({ oferta, store, categoria }) {
  const itens = store.arquivos.filter(a => a.oferta_id === oferta.id && a.categoria === categoria)
  const imagens = itens.filter(a => a.path && ehImagem(a))
  const outros = itens.filter(a => !(a.path && ehImagem(a)))
  const [enviando, setEnviando] = useState(null) // "2 de 3"
  const [msg, setMsg] = useState(null)
  const [ampliar, setAmpliar] = useState(null)
  const [link, setLink] = useState({ url: '', nota: '' })
  const total = itens.reduce((t, a) => t + (Number(a.tamanho) || 0), 0)

  async function enviar(files) {
    const grandes = files.filter(f => f.size > MAX_BYTES)
    let lista = files.filter(f => f.size <= MAX_BYTES)
    const pesados = lista.filter(f => f.size > AVISO_BYTES)
    if (pesados.length && !confirm(`${pesados.map(f => `${f.name} (${tamanhoTxt(f.size)})`).join(', ')} passa de ${tamanhoTxt(AVISO_BYTES)}. Enviar mesmo assim?`)) {
      lista = lista.filter(f => f.size <= AVISO_BYTES)
    }
    const erros = grandes.map(f => `${f.name}: acima do limite de ${tamanhoTxt(MAX_BYTES)}`)
    for (let i = 0; i < lista.length; i++) {
      setEnviando(`${i + 1} de ${lista.length}`)
      const r = await store.uploadArquivo(oferta.id, lista[i], categoria)
      if (r.error) erros.push(`${lista[i].name}: não enviou (${r.error.message || 'erro'})`)
      else if (categoria === 'arquivo' && !oferta.capa_url && ehImagem(r.data)) await store.updateOferta(oferta.id, { capa_url: r.data.url })
    }
    setEnviando(null)
    setMsg(erros.length ? erros.join(' · ') : lista.length ? `${lista.length} arquivo(s) enviado(s).` : null)
  }
  useColarPrint(!enviando, files => enviar(files))

  async function apagar(a) {
    if (!confirm(`Excluir ${a.nome || 'este item'}?`)) return
    await store.deleteArquivo(a)
    if (oferta.capa_url && oferta.capa_url === a.url) await store.updateOferta(oferta.id, { capa_url: imagens.find(x => x.id !== a.id && categoria === 'arquivo')?.url || '' })
  }

  async function addLink(e) {
    e.preventDefault()
    if (!linkCompleto(link.url)) return
    const r = await store.addLinkCriativo(oferta.id, link.url.trim(), link.nota.trim())
    if (r.error) setMsg('Não foi possível salvar o link.')
    else setLink({ url: '', nota: '' })
  }

  return (
    <div className={s.bloco}>
      <SoltarArquivos onFiles={enviar} accept={ACCEPT[categoria]}>
        {enviando ? `Enviando ${enviando}…` : categoria === 'arquivo'
          ? 'Cole um print com Ctrl+V, arraste ou toque para enviar imagens, PDF ou o .html da página'
          : 'Cole com Ctrl+V, arraste ou toque para enviar imagens dos anúncios'}
      </SoltarArquivos>
      <p className={s.muted}>Até {tamanhoTxt(MAX_BYTES)} por arquivo (aviso acima de {tamanhoTxt(AVISO_BYTES)}). {itens.length > 0 && `Total aqui: ${tamanhoTxt(total)}.`}</p>
      {msg && <p className={s.muted} aria-live="polite">{msg}</p>}

      {categoria === 'criativo' && (
        <form className={s.linkForm} onSubmit={addLink}>
          <label className={s.campo}><span>Link de vídeo ou anúncio</span><input inputMode="url" value={link.url} onChange={e => setLink(p => ({ ...p, url: e.target.value }))} placeholder="https://..." /></label>
          <label className={s.campo}><span>Anotação</span><input value={link.nota} onChange={e => setLink(p => ({ ...p, nota: e.target.value }))} placeholder="Ex: gancho nos 3 primeiros segundos" /></label>
          <button type="submit" className={s.btnSm} disabled={!link.url.trim()}><Plus size={13} /> Adicionar link</button>
        </form>
      )}

      {itens.length === 0 && <p className={s.muted}>{categoria === 'arquivo' ? 'Nenhum arquivo ainda.' : 'Nenhum criativo ainda.'}</p>}

      {imagens.length > 0 && (
        <div className={s.galeria}>
          {imagens.map((a, i) => (
            <figure key={a.id} className={s.thumb}>
              <button type="button" className={s.thumbImg} onClick={() => setAmpliar(i)} aria-label={`Ampliar ${a.nome}`}><img src={a.url} alt={a.nome} loading="lazy" /></button>
              <figcaption>
                <span className={s.thumbInfo}>
                  <span className={s.thumbNome} title={a.nome}>{a.nome}</span>
                  <span className={s.muted}>{tamanhoTxt(a.tamanho)}{a.tamanho > AVISO_BYTES ? ' ⚠' : ''}</span>
                </span>
                <span className={s.thumbAcoes}>
                  {categoria === 'arquivo' && (oferta.capa_url === a.url
                    ? <span className={s.capaTag}>capa</span>
                    : <button type="button" className={s.btnLink} onClick={() => store.updateOferta(oferta.id, { capa_url: a.url })}><ImageIcon size={12} /> capa</button>)}
                  <button type="button" className={`${s.iconBtn} ${s.iconPerigo}`} onClick={() => apagar(a)} aria-label="Excluir"><Trash2 size={13} /></button>
                </span>
                {categoria === 'criativo' && <Nota arq={a} store={store} />}
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {outros.length > 0 && (
        <ul className={s.arquivos}>
          {outros.map(a => {
            const Icon = !a.path ? Link2 : /pdf/i.test(a.mime) || /\.pdf$/i.test(a.nome) ? FileText : /html/i.test(a.mime) || /\.html?$/i.test(a.nome) ? FileCode : Film
            return (
              <li key={a.id} className={s.arquivo}>
                <Icon size={18} className={s.arquivoIcone} />
                <span className={s.arquivoInfo}>
                  <span className={s.thumbNome}>{a.nome || a.url}</span>
                  <span className={s.muted}>{a.path ? tamanhoTxt(a.tamanho) : 'link'}{a.tamanho > AVISO_BYTES ? ' · arquivo grande' : ''}</span>
                  {categoria === 'criativo' && <Nota arq={a} store={store} />}
                </span>
                <LinkAbrir url={a.url} />
                <button type="button" className={`${s.iconBtn} ${s.iconPerigo}`} onClick={() => apagar(a)} aria-label="Excluir"><Trash2 size={13} /></button>
              </li>
            )
          })}
        </ul>
      )}

      {ampliar != null && <Ampliar itens={imagens} indice={ampliar} onMudar={setAmpliar} onClose={() => setAmpliar(null)} />}
    </div>
  )
}
