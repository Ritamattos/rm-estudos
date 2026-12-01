// "Registrar verificação": how many ads were active (as the Ad Library shows),
// status and a note. Timeline + simple chart of the ad count over time.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { STATUS, STATUS_LABEL, ordenarVerif, tendencia, semVerificar, dataBR, DIAS_SEM_VERIFICAR } from '../../lib/esteira'
import { hojeSP, diffDays } from '../../lib/periodo'
import { StatusChip, LinkAbrir } from './shared'
import { Tendencia } from './shared'
import s from './Esteira.module.css'

const TXT = { subindo: 'subindo', caindo: 'caindo', estavel: 'estável' }

function Grafico({ verifs }) {
  const v = ordenarVerif(verifs)
  if (v.length < 2) return <p className={s.muted}>O gráfico aparece a partir de 2 verificações.</p>
  const W = 100, H = 50
  const t0 = v[0].data, span = Math.max(1, diffDays(t0, v[v.length - 1].data))
  const max = Math.max(1, ...v.map(x => x.anuncios_ativos))
  const x = d => (diffDays(t0, d) / span) * W
  const y = n => H - (n / max) * H
  const pts = v.map(p => `${x(p.data)},${y(p.anuncios_ativos)}`).join(' ')
  const t = tendencia(v)
  return (
    <div className={s.grafCard}>
      <div className={s.grafHead}>
        <span className={s.grafTitulo}>Anúncios ativos ao longo do tempo</span>
        <span className={`${s.grafTend} ${s[`tend_${t}`]}`}><Tendencia t={t} /> {TXT[t]}</span>
      </div>
      <svg viewBox={`-3 -6 ${W + 6} ${H + 12}`} preserveAspectRatio="none" className={s.grafSvg}>
        <line x1={0} x2={W} y1={H} y2={H} className={s.grafBase} vectorEffect="non-scaling-stroke" />
        <polyline points={pts} fill="none" className={s.grafLinha} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {v.map(p => (
          // Zero-length line with a round cap: stays a circle even though the SVG stretches.
          <line key={p.id} x1={x(p.data)} x2={x(p.data)} y1={y(p.anuncios_ativos)} y2={y(p.anuncios_ativos)} className={s.grafPonto} strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke">
            <title>{`${dataBR(p.data)}: ${p.anuncios_ativos} anúncios`}</title>
          </line>
        ))}
      </svg>
      <div className={s.grafLabels}><span>{dataBR(v[0].data)}</span><span>máx. {max}</span><span>{dataBR(v[v.length - 1].data)}</span></div>
    </div>
  )
}

export default function Evolucao({ oferta, store, verifs }) {
  const [f, setF] = useState({ data: hojeSP(), anuncios: '', status: oferta.status, nota: '' })
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const lista = ordenarVerif(verifs).reverse()
  const atraso = semVerificar(oferta, verifs)

  async function registrar(e) {
    e.preventDefault()
    const n = Number(String(f.anuncios).trim())
    if (!f.data) return setErro('Escolha a data.')
    if (f.data > hojeSP()) return setErro('A data não pode ser no futuro.')
    if (String(f.anuncios).trim() === '' || !Number.isInteger(n) || n < 0) return setErro('Digite o número de anúncios ativos (0 ou mais).')
    setSalvando(true)
    const r = await store.addVerificacao(oferta.id, { data: f.data, anuncios_ativos: n, status: f.status, nota: f.nota.trim() })
    // The offer takes the status of its newest check.
    if (!r.error && f.status !== oferta.status && !verifs.some(v => v.data > f.data)) await store.updateOferta(oferta.id, { status: f.status })
    setSalvando(false)
    if (r.error) return setErro('Não foi possível salvar. Confira se a migration 025 foi rodada.')
    setErro(null)
    setF(p => ({ ...p, anuncios: '', nota: '' }))
  }

  return (
    <div className={s.bloco}>
      {atraso && <div className={s.atrasoBox}>Esta oferta está como “{STATUS_LABEL[oferta.status]}” e não é verificada há {atraso} dias (o ideal é a cada {DIAS_SEM_VERIFICAR}).</div>}
      <form className={s.painel} onSubmit={registrar}>
        <h3 className={s.painelTitulo}>Registrar verificação</h3>
        <p className={s.muted}>Abra a Biblioteca de Anúncios, veja quantos anúncios ativos a página tem e anote aqui. {oferta.link_ads_library && <LinkAbrir url={oferta.link_ads_library}>Abrir a Biblioteca de Anúncios</LinkAbrir>}</p>
        <div className={s.formGrid}>
          <label className={s.campo}><span>Data</span><input type="date" value={f.data} max={hojeSP()} onChange={e => setF(p => ({ ...p, data: e.target.value }))} /></label>
          <label className={s.campo}><span>Anúncios ativos</span><input inputMode="numeric" value={f.anuncios} onChange={e => setF(p => ({ ...p, anuncios: e.target.value.replace(/\D/g, '') }))} placeholder="Ex: 37" /></label>
          <label className={s.campo}><span>Status</span>
            <select value={f.status} onChange={e => setF(p => ({ ...p, status: e.target.value }))}>{STATUS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          </label>
          <label className={s.campo}><span>Nota · opcional</span><input value={f.nota} onChange={e => setF(p => ({ ...p, nota: e.target.value }))} placeholder="Ex: subiu 3 criativos novos" /></label>
        </div>
        {erro && <p className={s.erro}>{erro}</p>}
        <div className={s.linha}><button type="submit" className={s.btnPrim} disabled={salvando}><Plus size={14} /> {salvando ? 'Salvando…' : 'Registrar verificação'}</button></div>
      </form>

      <Grafico verifs={verifs} />

      {lista.length > 0 && (
        <ol className={s.timeline}>
          {lista.map((v, i) => {
            const ant = lista[i + 1]
            const dif = ant ? v.anuncios_ativos - ant.anuncios_ativos : null
            return (
              <li key={v.id} className={s.tlItem}>
                <span className={s.tlData}>{dataBR(v.data)}</span>
                <span className={s.tlCorpo}>
                  <span className={s.tlLinha}>
                    <strong>{v.anuncios_ativos} anúncio{v.anuncios_ativos === 1 ? '' : 's'}</strong>
                    {dif != null && dif !== 0 && <span className={dif > 0 ? s.positivo : s.negativo}>{dif > 0 ? '+' : ''}{dif}</span>}
                    {v.status && <StatusChip status={v.status} />}
                  </span>
                  {v.nota && <span className={s.muted}>{v.nota}</span>}
                </span>
                <button type="button" className={`${s.iconBtn} ${s.iconPerigo}`} onClick={() => confirm(`Excluir a verificação de ${dataBR(v.data)}?`) && store.deleteVerificacao(v.id)} aria-label="Excluir verificação"><Trash2 size={13} /></button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
