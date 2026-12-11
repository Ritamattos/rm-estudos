// Aba VSL (dentro de Dados, perto de Criativos): métricas do player próprio,
// lista de vídeos com aparência/capa/código e medidor do plano grátis.
// O player e a coleta ficam fora do RM (Cloudflare + Supabase); aqui só lemos.
import { useState } from 'react'
import { useVslStore } from '../../hooks/useVslStore'
import VslMetricas from './VslMetricas'
import VslVideos from './VslVideos'
import VslUso from './VslUso'
import styles from '../criativos/Criativos.module.css'

const ABAS = [
  { id: 'metricas', label: 'Métricas' },
  { id: 'videos', label: 'Vídeos' },
  { id: 'uso', label: 'Uso do plano' },
]

export default function VslSection({ user }) {
  const store = useVslStore(user)
  const [aba, setAba] = useState('metricas')

  let corpo
  if (store.loading) {
    corpo = <div className={styles.empty}><span className={styles.loadingIcon}>◆</span></div>
  } else if (store.semAcesso) {
    corpo = (
      <div className={styles.empty}>
        <div className={styles.emptyIcon}>◆</div>
        <p>Este login não tem acesso às métricas da VSL.</p>
        <p className={styles.hint}>O acesso é liberado pela tabela vsl_donos no Supabase.</p>
      </div>
    )
  } else if (aba === 'metricas') {
    corpo = <VslMetricas store={store} irParaVideos={() => setAba('videos')} />
  } else if (aba === 'videos') {
    corpo = <VslVideos store={store} />
  } else {
    corpo = <VslUso />
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.topbar}>
        <div className={styles.topbarMain}>
          <div className={`${styles.viewToggle} ${styles.abas}`} role="tablist">
            {ABAS.map(a => (
              <button key={a.id} role="tab" aria-selected={aba === a.id}
                className={aba === a.id ? styles.viewToggleActive : ''} onClick={() => setAba(a.id)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {corpo}
    </div>
  )
}
