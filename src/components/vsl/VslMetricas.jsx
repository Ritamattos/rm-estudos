// Métricas da VSL: resumo, curva de retenção e tabela por campanha/criativo.
import { useState, useEffect, useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import PeriodoFiltro from '../criativos/PeriodoFiltro'
import { InfoTip } from '../criativos/shared'
import { mesAtual, periodoLabel } from '../../lib/periodo'
import { buscarMetricas, buscarCurva } from '../../hooks/useVslStore'
import { INFO, intervaloDe, resumo, inteiro, pct, pctValor, mmss, configDe } from './vsl'
import CurvaRetencao from './CurvaRetencao'
import styles from '../criativos/Criativos.module.css'
import v from './Vsl.module.css'

const AGRUPAR = [
  { id: 'utm_campaign', label: 'Campanha' },
  { id: 'utm_content', label: 'Criativo' },
  { id: 'utm_source', label: 'Origem' },
  { id: 'dispositivo', label: 'Aparelho' },
  { id: 'dia', label: 'Dia' },
  { id: 'video', label: 'Vídeo' },
]

const normal = s => String(s || '').trim().toLowerCase()

export default function VslMetricas({ store, irParaVideos }) {
  const { videos, criativos } = store
  const [periodo, setPeriodo] = useState(mesAtual)
  const [videoId, setVideoId] = useState(videos.length === 1 ? videos[0].id : '')
  const [source, setSource] = useState('')
  const [campaign, setCampaign] = useState('')
  const [content, setContent] = useState('')
  const [agrupar, setAgrupar] = useState('utm_campaign')
  const [dados, setDados] = useState(null)
  const [atualizar, setAtualizar] = useState(0)

  const filtros = useMemo(() => ({
    ...intervaloDe(periodo),
    p_video: videoId || null,
    p_source: source || null,
    p_campaign: campaign || null,
    p_content: content || null,
  }), [periodo, videoId, source, campaign, content])

  // Vídeo da curva: o escolhido, ou o único que existe.
  const videoCurva = videoId || (videos.length === 1 ? videos[0].id : '')

  useEffect(() => {
    let vivo = true
    setDados(d => (d ? { ...d, carregando: true } : null))
    const base = { ...intervaloDe(periodo), p_video: videoId || null }
    const semPeriodo = { ...filtros, p_inicio: null, p_fim: null }
    Promise.all([
      buscarMetricas(filtros),
      buscarMetricas(filtros, agrupar),
      videoCurva ? buscarCurva({ ...filtros, p_video: videoCurva }) : Promise.resolve([]),
      buscarMetricas(base, 'utm_source'),
      buscarMetricas(base, 'utm_campaign'),
      buscarMetricas(base, 'utm_content'),
      buscarMetricas(semPeriodo, 'dia'),
    ]).then(([total, grupos, curva, srcs, camps, conts, dias]) => {
      if (!vivo) return
      setDados({
        total: resumo(total[0]),
        grupos,
        curva,
        opcoes: { source: srcs.map(r => r.grupo), campaign: camps.map(r => r.grupo), content: conts.map(r => r.grupo) },
        dias: new Set(dias.map(r => r.grupo)),
        carregando: false,
      })
    })
    return () => { vivo = false }
  }, [filtros, agrupar, videoCurva, periodo, videoId, atualizar])

  // utm_content → nome do criativo (mesmo nome na UTM e na sub-aba Criativos).
  const criativoDe = useMemo(() => {
    const m = new Map()
    for (const c of criativos) if (c.nome) m.set(normal(c.nome), c.nome)
    return txt => m.get(normal(txt))
  }, [criativos])

  if (!videos.length) {
    return (
      <div className={styles.empty}>
        <div className={styles.emptyIcon}>◆</div>
        <p>Nenhuma VSL cadastrada ainda.</p>
        <button className={styles.primaryBtn} onClick={irParaVideos}>Ver vídeos</button>
      </div>
    )
  }

  const t = dados?.total
  const video = videos.find(x => x.id === videoCurva)
  const cfg = video ? configDe(video) : null

  return (
    <div className={styles.content}>
      <div className={v.filtros}>
        <label className={v.filtro}>
          <span>Vídeo</span>
          <select value={videoId} onChange={e => setVideoId(e.target.value)}>
            <option value="">Todos os vídeos</option>
            {videos.map(x => <option key={x.id} value={x.id}>{x.nome || x.id}</option>)}
          </select>
        </label>
        <FiltroUtm label="Origem" valor={source} onChange={setSource} opcoes={dados?.opcoes.source} />
        <FiltroUtm label="Campanha" valor={campaign} onChange={setCampaign} opcoes={dados?.opcoes.campaign} />
        <FiltroUtm label="Criativo" valor={content} onChange={setContent} opcoes={dados?.opcoes.content} nomeDe={criativoDe} />
        <div className={v.periodo}>
          <PeriodoFiltro periodo={periodo} onChange={setPeriodo} datasComDados={dados?.dias || new Set()} />
          <button className={styles.iconBtn} title="Atualizar" onClick={() => setAtualizar(n => n + 1)}>
            <RefreshCw size={15} className={dados?.carregando ? v.girando : ''} />
          </button>
        </div>
      </div>

      {!dados ? (
        <div className={styles.empty}><span className={styles.loadingIcon}>◆</span></div>
      ) : (
        <>
          <div className={styles.periodoResumo}>
            <div className={styles.periodoResumoTitle}>{periodo ? periodoLabel(periodo) : 'Desde o começo'}</div>
            <div className={`${styles.periodoResumoGrid} ${v.resumoGrid}`}>
              <Kpi label="Visualizações" info={INFO.sessoes} valor={inteiro(t.sessoes)} />
              <Kpi label="Play real" info={INFO.playReal} valor={pct(t.comSom, t.sessoes)} sub={`${inteiro(t.comSom)} ativaram o som`} />
              <Kpi label="Retenção média" info={INFO.retencao} valor={pctValor(t.retencao)} sub={video && t.retencao !== null ? `≈ ${mmss(t.retencao * video.duracao_seg)} por pessoa` : null} />
              <Kpi label="Chegaram no pitch" info={INFO.pitch} valor={t.basePitch ? pct(t.pitch, t.basePitch) : '—'} sub={t.basePitch ? `${inteiro(t.pitch)} pessoas` : 'defina o tempo do botão'} />
              <Kpi label="Até o final" info={INFO.fim} valor={pct(t.fim, t.comSom)} sub={`${inteiro(t.fim)} pessoas`} />
              <Kpi label="Abandonaram" info={INFO.abandono} valor={inteiro(t.abandonaram)} sub={t.comSom ? `${pct(t.abandonaram, t.comSom)} de quem ouviu` : null} />
              <Kpi label="Cliques no botão" info={INFO.cliques} valor={inteiro(t.cliques)} sub={`${pct(t.cliques, t.sessoes)} das visitas${t.pitch ? ` · ${pct(t.cliques, t.pitch)} do pitch` : ''}`} />
              <Kpi label="Autoplay começou" info={INFO.autoplay} valor={pct(t.plays, t.sessoes)} sub={t.reserva ? `${inteiro(t.reserva)} usaram a reserva` : null} />
            </div>
          </div>

          <div className={styles.chartCard}>
            <div className={styles.chartHeader}>
              <span className={styles.chartLabel}>Curva de retenção{video ? ` · ${video.nome || video.id}` : ''}</span>
              {video && <span className={styles.hint}>% de quem ativou o som ainda assistindo</span>}
            </div>
            {video ? (
              <CurvaRetencao pontos={dados.curva} duracao={video.duracao_seg} pitch={cfg?.cta_tempo ?? null} />
            ) : (
              <p className={styles.hint}>Escolha um vídeo no filtro acima para ver a curva.</p>
            )}
          </div>

          <div className={v.secao}>
            <div className={styles.tableToolbar}>
              <span className={styles.sectionTitle}>Comparar por</span>
              <div className={styles.viewToggle}>
                {AGRUPAR.map(a => (
                  <button key={a.id} className={agrupar === a.id ? styles.viewToggleActive : ''} onClick={() => setAgrupar(a.id)}>{a.label}</button>
                ))}
              </div>
            </div>
            <TabelaGrupos linhas={dados.grupos} agrupar={agrupar} videos={videos} criativoDe={criativoDe} />
          </div>
        </>
      )}
    </div>
  )
}

function FiltroUtm({ label, valor, onChange, opcoes, nomeDe }) {
  const lista = [...new Set([...(opcoes || []), ...(valor ? [valor] : [])])]
  return (
    <label className={v.filtro}>
      <span>{label}</span>
      <select value={valor} onChange={e => onChange(e.target.value)}>
        <option value="">Todos</option>
        {lista.map(o => (
          <option key={o} value={o}>{o === '' ? '(sem UTM)' : (nomeDe?.(o) && nomeDe(o) !== o ? `${o} · ${nomeDe(o)}` : o)}</option>
        ))}
      </select>
    </label>
  )
}

function Kpi({ label, info, valor, sub }) {
  return (
    <div>
      <small className={v.kpiLabel}>{label} <InfoTip info={info} title={label} /></small>
      <strong>{valor}</strong>
      {sub && <span className={v.kpiSub}>{sub}</span>}
    </div>
  )
}

function TabelaGrupos({ linhas, agrupar, videos, criativoDe }) {
  const nome = g => {
    if (agrupar === 'video') return videos.find(x => x.id === g)?.nome || g
    if (agrupar === 'dispositivo') return g === 'mobile' ? 'Celular' : 'Computador'
    if (agrupar === 'dia') return g.split('-').reverse().join('/')
    return g || '(sem UTM)'
  }
  const ordenadas = agrupar === 'dia' ? [...linhas].sort((a, b) => (a.grupo < b.grupo ? 1 : -1)) : linhas
  if (!ordenadas.length) return <p className={styles.hint}>Nenhuma visita nesse período.</p>
  return (
    <div className={styles.sheetWrap}>
      <table className={styles.sheet}>
        <thead>
          <tr>
            <th>{AGRUPAR.find(a => a.id === agrupar)?.label}</th>
            <th className={styles.num}>Visualizações</th>
            <th className={styles.num}>Play real</th>
            <th className={styles.num}>Retenção</th>
            <th className={styles.num}>Pitch</th>
            <th className={styles.num}>Até o final</th>
            <th className={styles.num}>Cliques</th>
            <th className={styles.num}>Taxa de clique</th>
          </tr>
        </thead>
        <tbody>
          {ordenadas.map(l => {
            const r = resumo(l)
            const cri = agrupar === 'utm_content' ? criativoDe(l.grupo) : null
            return (
              <tr key={l.grupo}>
                <td className={styles.strong}>
                  {nome(l.grupo)}
                  {cri && <span className={v.tagCriativo} title="Mesmo nome de um criativo da aba Criativos">criativo</span>}
                </td>
                <td className={styles.num}>{inteiro(r.sessoes)}</td>
                <td className={styles.num}>{pct(r.comSom, r.sessoes)}</td>
                <td className={styles.num}>{pctValor(r.retencao)}</td>
                <td className={styles.num}>{r.basePitch ? pct(r.pitch, r.basePitch) : '—'}</td>
                <td className={styles.num}>{pct(r.fim, r.comSom)}</td>
                <td className={styles.num}>{inteiro(r.cliques)}</td>
                <td className={styles.num}>{pct(r.cliques, r.sessoes)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
