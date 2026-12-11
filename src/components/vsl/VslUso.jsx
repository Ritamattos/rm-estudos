// Medidor do plano grátis: Cloudflare R2, Worker dos vídeos e banco Supabase.
// Os números vêm da Edge Function vsl-uso (o token da Cloudflare fica lá).
import { useState, useEffect } from 'react'
import { RefreshCw, ExternalLink } from 'lucide-react'
import { buscarUso } from '../../hooks/useVslStore'
import { inteiro, bytes } from './vsl'
import styles from '../criativos/Criativos.module.css'
import v from './Vsl.module.css'

const GB = 1024 ** 3, MB = 1024 ** 2

export default function VslUso() {
  const [uso, setUso] = useState(null)
  const [carregando, setCarregando] = useState(true)

  async function carregar() {
    setCarregando(true)
    setUso(await buscarUso())
    setCarregando(false)
  }
  useEffect(() => { carregar() }, [])

  const cf = uso?.cloudflare || {}
  const lim = uso?.limites || {}
  const banco = uso?.banco || {}

  return (
    <div className={styles.content}>
      <div className={styles.tableToolbar}>
        <span className={styles.hint}>
          {uso?.gerado_em ? `Atualizado às ${new Date(uso.gerado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. ` : ''}
          A Cloudflare mostra os números com alguns minutos de atraso.
        </span>
        <button className={v.botaoSec} onClick={carregar} disabled={carregando}>
          <RefreshCw size={15} className={carregando ? v.girando : ''} /> Atualizar
        </button>
      </div>

      {!uso ? (
        <div className={styles.empty}><span className={styles.loadingIcon}>◆</span></div>
      ) : uso.erro ? (
        <div className={v.msgErro}>Não consegui ler o uso: {uso.erro}</div>
      ) : (
        <>
          {cf.erro && <div className={v.msgErro}>{cf.erro}</div>}
          <div className={v.medidores}>
            <Medidor titulo="Espaço dos vídeos (R2)" usado={cf.r2_bytes} limite={lim.r2_gb * GB}
              texto={`${bytes(cf.r2_bytes)} de ${lim.r2_gb} GB`} detalhe={`${inteiro(cf.r2_objetos)} arquivos, todos os buckets da conta`} />
            <Medidor titulo="Leituras do mês (R2)" usado={cf.r2_classe_b} limite={lim.r2_classe_b}
              texto={`${inteiro(cf.r2_classe_b)} de ${inteiro(lim.r2_classe_b)}`} detalhe="Cada pedaço de vídeo carregado conta 1 (quando não vem do cache)" />
            <Medidor titulo="Envios do mês (R2)" usado={cf.r2_classe_a} limite={lim.r2_classe_a}
              texto={`${inteiro(cf.r2_classe_a)} de ${inteiro(lim.r2_classe_a)}`} detalhe="Uploads de vídeos e capas" />
            <Medidor titulo="Acessos ao Worker hoje" usado={cf.worker_hoje} limite={lim.worker_dia}
              texto={`${inteiro(cf.worker_hoje)} de ${inteiro(lim.worker_dia)}`} detalhe="Zera todo dia às 21h (meia-noite UTC). Passou disso, o player usa a reserva r2.dev" />
            <Medidor titulo="Banco de dados (Supabase)" usado={banco.banco_bytes} limite={lim.banco_mb * MB}
              texto={banco.erro ? banco.erro : `${bytes(banco.banco_bytes)} de ${lim.banco_mb} MB`}
              detalhe={banco.sessoes_total !== undefined ? `Visitas da VSL: ${inteiro(banco.sessoes_total)} (${bytes(banco.sessoes_bytes)}). O resto é do RM.` : ''} />
          </div>
          <p className={styles.hint}>
            Os limites do R2 contam por mês. Abaixo de 70% está tudo bem, entre 70% e 90% fica amarelo e acima de 90% fica vermelho.
            O alerta de US$ 1 por e-mail na Cloudflare continua valendo como garantia.
          </p>
          <div className={v.links}>
            <a href="https://dash.cloudflare.com/?to=/:account/r2/overview" target="_blank" rel="noreferrer"><ExternalLink size={13} /> Ver no painel da Cloudflare (R2)</a>
            <a href="https://dash.cloudflare.com/?to=/:account/billing/billable-usage" target="_blank" rel="noreferrer"><ExternalLink size={13} /> Cobrança e alertas da Cloudflare</a>
            <a href="https://supabase.com/dashboard/project/kbuenptlnaiargtuxyni/settings/usage" target="_blank" rel="noreferrer"><ExternalLink size={13} /> Uso no Supabase</a>
          </div>
        </>
      )}
    </div>
  )
}

function Medidor({ titulo, usado, limite, texto, detalhe }) {
  const p = usado !== undefined && usado !== null && limite ? Math.min(1, usado / limite) : null
  const nivel = p === null ? '' : p >= 0.9 ? v.vermelho : p >= 0.7 ? v.amarelo : v.verde
  return (
    <div className={v.medidor}>
      <div className={v.medidorTopo}>
        <span className={styles.chartLabel}>{titulo}</span>
        <strong>{p === null ? '—' : (p * 100).toLocaleString('pt-BR', { maximumFractionDigits: p < 0.01 ? 2 : 0 }) + '%'}</strong>
      </div>
      <div className={v.trilho}><div className={`${v.cheio} ${nivel}`} style={{ width: `${(p ?? 0) * 100}%` }} /></div>
      <span className={v.medidorTexto}>{texto}</span>
      {detalhe && <span className={styles.hint}>{detalhe}</span>}
    </div>
  )
}
