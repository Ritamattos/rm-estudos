// Pequenas peças da tela do Publicador.
import { useState } from 'react'
import { AlertTriangle, CheckCircle2, XCircle, X, Copy, Check, ChevronDown } from 'lucide-react'
import { STATUS } from '../../../lib/publicador'
import s from './Publicador.module.css'

export async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true } catch {
    try {
      const t = document.createElement('textarea')
      t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0'
      document.body.appendChild(t); t.select()
      const ok = document.execCommand('copy'); t.remove(); return ok
    } catch { return false }
  }
}

export function BotaoCopiar({ texto, rotulo = 'Copiar', className = s.btnSm }) {
  const [ok, setOk] = useState(null)
  return (
    <button type="button" className={className} onClick={async () => { setOk(await copiar(texto)); setTimeout(() => setOk(null), 2000) }}>
      {ok ? <><Check size={13} /> Copiado</> : ok === false ? 'Selecione e copie' : <><Copy size={13} /> {rotulo}</>}
    </button>
  )
}

export function Aviso({ tipo = 'aviso', children, onFechar }) {
  const Icone = tipo === 'ok' ? CheckCircle2 : tipo === 'erro' ? XCircle : AlertTriangle
  const cls = tipo === 'ok' ? s.avisoOk : tipo === 'erro' ? s.avisoErro : s.aviso
  return (
    <div className={cls} role={tipo === 'erro' ? 'alert' : 'status'}>
      <Icone size={16} />
      <div className={s.avisoTexto}>{children}</div>
      {onFechar && <button type="button" className={s.fechar} onClick={onFechar} aria-label="Fechar aviso"><X size={15} /></button>}
    </div>
  )
}

export function StatusPost({ status }) {
  const st = STATUS[status] || { rotulo: status, cor: 'var(--text3)' }
  return <span className={s.status} style={{ '--st': st.cor }}>{st.rotulo}</span>
}

const STATUS_CONTA = {
  ativa: { rotulo: 'Ativa', cor: 'var(--success)' },
  vencendo: { rotulo: 'Acesso vencendo', cor: 'var(--tc-orange)' },
  erro: { rotulo: 'Erro', cor: 'var(--danger)' },
  pausada: { rotulo: 'Pausada', cor: 'var(--tc-orange)' },
  desconectada: { rotulo: 'Desconectada', cor: 'var(--text3)' },
}
export function StatusConta({ status }) {
  const st = STATUS_CONTA[status] || STATUS_CONTA.erro
  return <span className={s.status} style={{ '--st': st.cor }}>{st.rotulo}</span>
}

export function AvisoMigracao({ sql }) {
  return (
    <Aviso>
      <p style={{ margin: 0 }}><strong>Falta rodar a migration 027 no Supabase.</strong> Sem ela o Publicador não tem onde guardar contas e posts.</p>
      <p className={s.muted}>Abra o Supabase › SQL Editor, cole o SQL e toque em Run. Depois recarregue o app. (O passo a passo completo está na aba Guia.)</p>
      <div className={s.linha} style={{ marginTop: 8 }}><BotaoCopiar texto={sql} rotulo="Copiar SQL" className={s.btnPrim} /></div>
      <details style={{ marginTop: 8 }}>
        <summary className={s.muted} style={{ cursor: 'pointer' }}>Ver o SQL <ChevronDown size={12} /></summary>
        <pre className={s.pre}>{sql}</pre>
      </details>
    </Aviso>
  )
}

export function Janela({ titulo, children, onFechar }) {
  return (
    <div className={s.fundo} onClick={e => { if (e.target === e.currentTarget) onFechar?.() }}>
      <div className={s.janela} role="dialog" aria-modal="true" aria-label={titulo}>
        <div className={s.entre}>
          <h3 className={s.cardTitulo} style={{ margin: 0 }}>{titulo}</h3>
          {onFechar && <button type="button" className={s.fechar} onClick={onFechar} aria-label="Fechar"><X size={18} /></button>}
        </div>
        {children}
      </div>
    </div>
  )
}

export const nomeConta = c => c ? (c.apelido || (c.username ? `@${c.username}` : c.nome) || 'Conta') : 'Conta removida'
