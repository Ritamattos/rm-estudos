// Cover of an offer (thumbnail, or the default cover in the niche color),
// the "ativa há X" badge and the "Trocar capa" dialog.
import { useState, useEffect } from 'react'
import { Clock, Flame, Star, ImagePlus, Wand2, Trash2, Check } from 'lucide-react'
import Modal from '../Modal'
import { ativaInfo } from '../../lib/esteira'
import { corDoNicho, iniciais } from '../../lib/esteiraCapa'
import { ehImagem } from '../../lib/esteiraArquivos'
import { useColarPrint, SoltarArquivos } from './shared'
import s from './Esteira.module.css'

export function AtivaBadge({ oferta, grande = false }) {
  const info = ativaInfo(oferta)
  if (!info) return null
  const Icon = info.nivel === 'n3' || info.nivel === 'n4' ? Flame : Clock
  const dica = info.parada ? 'Oferta parada' : info.nivel === 'n4' ? 'Mais de 6 meses no ar' : info.nivel === 'n3' ? 'Mais de 3 meses no ar: provavelmente validada' : undefined
  return (
    <span className={`${s.ativa} ${s[`ativa_${info.nivel}`]} ${grande ? s.ativaGrande : ''}`} title={dica}>
      <Icon size={grande ? 15 : 13} strokeWidth={2.5} />
      {info.texto}
      {info.nivel === 'n4' && <Star size={grande ? 14 : 12} className={s.ativaEstrela} />}
    </span>
  )
}

// Thumbnail, or the default cover: niche color + initials + name.
export function Capa({ oferta, nicho, pequena = false }) {
  const [falhou, setFalhou] = useState(false)
  useEffect(() => { setFalhou(false) }, [oferta.capa_url])
  if (oferta.capa_url && !falhou) return <img src={oferta.capa_url} alt="" loading="lazy" onError={() => setFalhou(true)} />
  const h = corDoNicho(nicho || 'Outro')
  return (
    <span className={s.capaPadrao} style={{ '--h': h }} aria-hidden="true">
      <span className={s.capaIniciais}>{iniciais(oferta.nome)}</span>
      {!pequena && <span className={s.capaNome}>{oferta.nome}</span>}
      {!pequena && nicho && <span className={s.capaNicho}>{nicho}</span>}
    </span>
  )
}

const ORIGEM = { manual: 'escolhida por você', auto_html: 'automática, do .html da página', auto_link: 'automática, do link da página' }

export function TrocarCapa({ oferta, store, onClose }) {
  const [msg, setMsg] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const imagens = store.arquivos.filter(a => a.oferta_id === oferta.id && a.path && ehImagem(a))
  const atual = store.ofertas.find(o => o.id === oferta.id) || oferta

  async function rodar(fn, ok) {
    setOcupado(true); setMsg('Gerando a capa…')
    const r = await fn()
    setOcupado(false)
    if (r?.erro) setMsg(`Não deu: ${r.erro}.`)
    else if (r?.pulou) setMsg(`Mantida a ${r.pulou}.`)
    else { setMsg(ok); setTimeout(onClose, 700) }
  }
  const usarArquivo = files => {
    const img = files.find(f => f.type.startsWith('image/'))
    if (img) rodar(() => store.salvarCapa(oferta.id, img, 'manual'), 'Capa trocada.')
  }
  useColarPrint(!ocupado, usarArquivo)

  return (
    <Modal title="Trocar capa" onClose={onClose} noFooter>
      <div className={s.formCol}>
        <p className={s.muted}>
          Capa atual: {atual.capa_url ? (ORIGEM[atual.cover_source] || 'escolhida por você') : 'padrão do nicho (sem imagem)'}.
          A capa que você escolhe aqui tem prioridade e não é trocada quando o link muda.
        </p>
        <SoltarArquivos onFiles={usarArquivo} multiple={false}>Cole uma imagem com Ctrl+V, arraste ou toque para escolher</SoltarArquivos>
        {imagens.length > 0 && (
          <>
            <span className={s.campoTitulo}>Ou use uma imagem de Arquivos ou Criativos</span>
            <div className={s.capaEscolha}>
              {imagens.map(a => (
                <button key={a.id} type="button" disabled={ocupado} onClick={() => rodar(() => store.capaDeArquivo(oferta.id, a), 'Capa trocada.')} title={`Usar ${a.nome} como capa`}>
                  <img src={a.url} alt={a.nome} loading="lazy" />
                </button>
              ))}
            </div>
          </>
        )}
        <div className={s.linha}>
          <button type="button" className={s.btnSm} disabled={ocupado} onClick={() => rodar(() => store.gerarCapaAuto(oferta.id, { forcar: true }), 'Capa automática gerada.')}>
            <Wand2 size={13} /> Gerar automaticamente
          </button>
          {atual.capa_url && (
            <button type="button" className={s.btnSm} disabled={ocupado} onClick={() => rodar(() => store.removerCapa(oferta.id), 'Capa removida: voltou a capa padrão.')}>
              <Trash2 size={13} /> Remover capa
            </button>
          )}
        </div>
        <p className={s.muted}>“Gerar automaticamente” usa o .html salvo em Arquivos (og:image ou a primeira imagem grande) e, se não houver, a imagem de pré-visualização do link.</p>
        {msg && <p className={s.muted} aria-live="polite">{msg.startsWith('Capa') ? <Check size={13} /> : null} {msg}</p>}
      </div>
    </Modal>
  )
}

export function BotaoTrocarCapa({ onClick, compacto }) {
  return (
    <button type="button" className={`${s.trocarCapa} ${compacto ? s.trocarCapaCompacto : ''}`} title="Trocar capa" aria-label="Trocar capa"
      onClick={e => { e.stopPropagation(); onClick() }}>
      <ImagePlus size={14} />{!compacto && ' Trocar capa'}
    </button>
  )
}
