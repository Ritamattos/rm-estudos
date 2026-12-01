// "Ver página salva": opens the file you pasted/uploaded in Arquivos, right
// from the top of the offer. Order: the newest .html (saved page, in the
// isolated viewer), else the newest PDF, else the newest print.
import { useState } from 'react'
import { FileSearch } from 'lucide-react'
import { ehHtml, ehPdf, ehImagem, lerHtml, paginaSegura, salvarBlob, mostrarNaAba } from '../../lib/esteiraArquivos'
import VisualizarPagina from './VisualizarPagina'
import { Ampliar } from './shared'
import s from './Esteira.module.css'

// compacto: smaller button for the list card / table row.
export default function PaginaSalva({ oferta, store, compacto = false }) {
  const [visor, setVisor] = useState(null) // { arq, html }
  const [ampliar, setAmpliar] = useState(null) // [arq]
  const [msg, setMsg] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  // Newest first (store keeps files sorted by creation date, newest first).
  const doArquivos = store.arquivos.filter(a => a.oferta_id === oferta.id && a.categoria === 'arquivo' && a.path)
  const arq = doArquivos.find(ehHtml) || doArquivos.find(ehPdf) || doArquivos.find(ehImagem)
  if (!arq) return null

  async function abrir() {
    setMsg(null)
    if (ehImagem(arq) && !ehHtml(arq)) { setAmpliar([arq]); return }
    // PDF: tab opened right on the click, so the browser doesn't block it.
    const aba = ehPdf(arq) ? window.open('', '_blank') : null
    setOcupado(true)
    try {
      const blob = await store.baixarArquivo(arq)
      if (ehHtml(arq)) setVisor({ arq, html: await lerHtml(blob) })
      else mostrarNaAba(aba, new Blob([blob], { type: 'application/pdf' }))
    } catch (e) {
      aba?.close()
      setMsg(`Não foi possível abrir (${e.message || 'erro'}).`)
    } finally {
      setOcupado(false)
    }
  }

  async function novaAba() {
    const aba = window.open('', '_blank')
    mostrarNaAba(aba, new Blob([paginaSegura(visor.html, visor.arq.nome)], { type: 'text/html;charset=utf-8' }))
  }

  return (
    // Clicks (also inside the viewer, which is a portal) must not open the offer card.
    <span className={s.paginaSalvaWrap} onClick={e => e.stopPropagation()}>
      <button type="button" className={`${s.btnPaginaSalva} ${compacto ? s.btnPaginaSalvaCompacto : ''}`} onClick={abrir} disabled={ocupado} title={`Abrir ${arq.nome}`}>
        <FileSearch size={compacto ? 13 : 15} /> {ocupado ? 'Abrindo…' : 'Ver página salva'}
        <small>{ehHtml(arq) ? '.html' : ehPdf(arq) ? 'PDF' : 'print'}</small>
      </button>
      {msg && <span className={s.erro}>{msg}</span>}
      {visor && (
        <VisualizarPagina nome={visor.arq.nome} html={visor.html} onClose={() => setVisor(null)}
          onBaixar={async () => salvarBlob(await store.baixarArquivo(visor.arq), visor.arq.nome)} onNovaAba={novaAba} />
      )}
      {ampliar && <Ampliar itens={ampliar} indice={0} onMudar={() => {}} onClose={() => setAmpliar(null)} />}
    </span>
  )
}
