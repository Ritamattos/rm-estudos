// Prévia aproximada de como o post aparece no Instagram (feed ou Story).
import { useEffect, useState } from 'react'
import { Heart, MessageCircle, Send, Bookmark, ChevronLeft, ChevronRight, Link2 } from 'lucide-react'
import s from './Publicador.module.css'

function Midia({ m }) {
  if (!m) return <div className={s.igVazio}>Sem mídia ainda</div>
  const url = m.previa || m.url
  return (m.mime || '').startsWith('video/')
    ? <video src={url} muted loop autoPlay playsInline />
    : <img src={url} alt="" />
}

function Legenda({ usuario, texto }) {
  const [aberta, setAberta] = useState(false)
  const t = String(texto || '')
  const curta = t.length > 125 || t.split('\n').length > 2
  const mostrar = !curta || aberta ? t : t.split('\n').slice(0, 2).join('\n').slice(0, 125)
  const partes = mostrar.split(/((?:^|\s)[#@][\p{L}\p{N}_.]+)/u)
  return (
    <div className={s.igLegenda}>
      <b>{usuario}</b>
      {partes.map((p, i) => /^\s?[#@]/.test(p) ? <span key={i} className={s.igTag}>{p}</span> : p)}
      {curta && !aberta && <> … <button type="button" className={s.igMais} onClick={() => setAberta(true)}>mais</button></>}
    </div>
  )
}

export default function PreviaIG({ conta, tipo, legenda, link, midias = [] }) {
  const [i, setI] = useState(0)
  useEffect(() => { if (i >= midias.length) setI(0) }, [midias.length, i])
  const usuario = conta?.username || 'sua_conta'
  const foto = conta?.foto_url

  if (tipo === 'fb_texto' || tipo === 'fb_foto' || tipo === 'fb_video') {
    return (
      <div className={s.ig}>
        <div className={s.igTopo}>
          <div className={s.igAvatar}>{foto ? <img src={foto} alt="" /> : <span />}</div>
          <div>{conta?.nome || 'Sua página'}<div style={{ fontWeight: 400, fontSize: 11, color: '#65676b' }}>Agora · Público</div></div>
        </div>
        {legenda && <div className={s.igLegenda} style={{ paddingTop: 0 }}>{legenda}</div>}
        {tipo === 'fb_texto'
          ? link && <div style={{ margin: '0 10px 10px', border: '1px solid #dadde1', borderRadius: 8, padding: 10, color: '#65676b', display: 'flex', gap: 6, alignItems: 'center', overflowWrap: 'anywhere' }}><Link2 size={14} /> {link}</div>
          : <div className={s.igMidia} style={{ aspectRatio: '1 / 1' }}><Midia m={midias[0]} /></div>}
      </div>
    )
  }

  if (tipo === 'story_foto' || tipo === 'story_video') {
    return (
      <div className={s.story}>
        <Midia m={midias[0]} />
        <div className={s.storyTopo}>
          <div className={s.storyBarra} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div className={s.igAvatar} style={{ width: 24, height: 24 }}>{foto ? <img src={foto} alt="" /> : <span />}</div>
            {usuario} <span style={{ opacity: 0.7, fontWeight: 400 }}>agora</span>
          </div>
        </div>
      </div>
    )
  }

  const m = midias[i]
  const prop = m?.largura && m?.altura ? Math.min(1.91, Math.max(tipo === 'reels' ? 9 / 16 : 0.8, m.largura / m.altura)) : (tipo === 'reels' ? 9 / 16 : 1)
  return (
    <div className={s.ig}>
      <div className={s.igTopo}>
        <div className={s.igAvatar}>{foto ? <img src={foto} alt="" /> : <span />}</div>
        {usuario}
      </div>
      <div className={s.igMidia} style={{ aspectRatio: String(prop) }}>
        <Midia m={m} />
        {midias.length > 1 && <>
          <span className={s.igContagem}>{i + 1}/{midias.length}</span>
          {i > 0 && <button type="button" className={s.igSeta} style={{ left: 8 }} onClick={() => setI(i - 1)} aria-label="Anterior"><ChevronLeft size={16} /></button>}
          {i < midias.length - 1 && <button type="button" className={s.igSeta} style={{ right: 8 }} onClick={() => setI(i + 1)} aria-label="Próxima"><ChevronRight size={16} /></button>}
        </>}
      </div>
      {midias.length > 1 && <div className={s.igPontos}>{midias.map((_, k) => <i key={k} className={k === i ? s.on : ''} />)}</div>}
      <div className={s.igIcones}><Heart size={22} /><MessageCircle size={22} /><Send size={22} /><Bookmark size={22} style={{ marginLeft: 'auto' }} /></div>
      <Legenda usuario={usuario} texto={legenda} />
    </div>
  )
}
