// Editing one block: original text beside the translation, font, size,
// alignment, position, colors and cover.
import { X, RotateCcw, Languages, ArrowUp, ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react'
import { FONTES } from '../../../lib/tradutorPdf/fontes'
import { MIN_FRACAO } from '../../../lib/tradutorPdf/layout'
import s from './Tradutor.module.css'

const hex = c => `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`
const deHex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const um = v => Math.round(v * 10) / 10

export default function EditorBloco({ bloco: b, derivado, onMudar, onFechar, onRetraduzir, traduzindo }) {
  const layout = derivado?.layout
  const set = patch => onMudar(b.id, patch)
  const mover = (dx, dy) => set({ dx: um((b.dx || 0) + dx), dy: um((b.dy || 0) + dy) })
  return (
    <aside className={s.editor} aria-label="Editar bloco">
      <header className={s.editorTopo}>
        <strong>{b.ocr ? 'Bloco do OCR' : 'Bloco de texto'}</strong>
        {b.ocr && b.confianca != null && <span className={s.muted}>leitura {b.confianca}%</span>}
        <button type="button" className={s.iconBtn} onClick={onFechar} aria-label="Fechar editor"><X size={16} /></button>
      </header>

      <div className={s.duasColunas}>
        <label className={s.campo}>
          <span>{b.ocr ? 'Texto lido (OCR) · corrija se precisar' : 'Texto original'}</span>
          {b.ocr
            ? <textarea rows={4} value={b.texto} onChange={e => set({ texto: e.target.value })} />
            : <textarea rows={4} value={b.texto} readOnly className={s.somenteLeitura} />}
        </label>
        <label className={s.campo}>
          <span>Tradução</span>
          <textarea rows={4} value={b.traducao ?? ''} placeholder={b.ocr && b.revisar ? 'Revise o texto lido e toque em “Traduzir agora”' : ''}
            onChange={e => set({ traducao: e.target.value })} disabled={b.manter} />
        </label>
      </div>
      <div className={s.linhaBotoes}>
        <button type="button" className={s.btnSm} onClick={() => onRetraduzir(b.id)} disabled={traduzindo || b.manter}><Languages size={13} /> Traduzir este bloco de novo</button>
        <label className={s.check}><input type="checkbox" checked={!!b.manter} onChange={e => set({ manter: e.target.checked })} /> Manter o original (não traduzir)</label>
      </div>

      <div className={s.grade3}>
        <label className={s.campo}><span>Fonte</span>
          <select value={b.fonteId} onChange={e => set({ fonteId: e.target.value })}>
            {FONTES.map(f => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select>
        </label>
        <label className={s.campo}><span>Tamanho (pt)</span>
          <span className={s.inline}>
            <input type="number" step="0.5" min="3" value={b.tamanhoUser ?? um(layout?.tamanho ?? b.tamanho)}
              onChange={e => set({ tamanhoUser: e.target.value ? Number(e.target.value) : null })} />
            {b.tamanhoUser != null && <button type="button" className={s.btnLink} onClick={() => set({ tamanhoUser: null })}>auto</button>}
          </span>
        </label>
        <label className={s.campo}><span>Alinhamento</span>
          <select value={b.alinhamento} onChange={e => set({ alinhamento: e.target.value })}>
            <option value="esquerda">Esquerda</option><option value="centro">Centro</option><option value="direita">Direita</option>
          </select>
        </label>
        <label className={s.check}><input type="checkbox" checked={!!b.negrito} onChange={e => set({ negrito: e.target.checked })} /> Negrito</label>
        <label className={s.campo}><span>Cor do texto</span><input type="color" value={hex(b.cor)} onChange={e => set({ cor: deHex(e.target.value) })} /></label>
        {b.remendo && (
          <label className={s.check}>
            <input type="checkbox" checked={b.cobertura !== 'retangulo'} onChange={e => set({ cobertura: e.target.checked ? null : 'retangulo' })} />
            {' '}Apagar só as letras originais (recomendado: o fundo fica intacto)
          </label>
        )}
        {(!b.remendo || b.cobertura === 'retangulo') && <>
          <label className={s.campo}><span>Cor da cobertura</span><input type="color" value={hex(b.fundo)} onChange={e => set({ fundo: deHex(e.target.value) })} /></label>
          <label className={s.campo}><span>Margem da cobertura: {um(b.margem ?? 1.5)} pt</span>
            <input type="range" min="0" max="10" step="0.5" value={b.margem ?? 1.5} onChange={e => set({ margem: Number(e.target.value) })} />
          </label>
          <label className={s.check}><input type="checkbox" checked={!!b.suave} onChange={e => set({ suave: e.target.checked })} /> Bordas suaves (desenho atrás)</label>
        </>}
        <div className={s.campo}><span>Posição do texto {b.dx || b.dy ? `(${um(b.dx || 0)}, ${um(b.dy || 0)} pt)` : ''}</span>
          <span className={s.setas}>
            <button type="button" onClick={() => mover(-1, 0)} aria-label="Mover para a esquerda"><ArrowLeft size={14} /></button>
            <button type="button" onClick={() => mover(0, -1)} aria-label="Mover para cima"><ArrowUp size={14} /></button>
            <button type="button" onClick={() => mover(0, 1)} aria-label="Mover para baixo"><ArrowDown size={14} /></button>
            <button type="button" onClick={() => mover(1, 0)} aria-label="Mover para a direita"><ArrowRight size={14} /></button>
            {(b.dx || b.dy) ? <button type="button" onClick={() => set({ dx: 0, dy: 0 })} aria-label="Voltar à posição original" title="Posição original"><RotateCcw size={13} /></button> : null}
          </span>
        </div>
      </div>
      {layout && (
        <p className={s.muted}>
          Tamanho usado: {um(layout.tamanho)} pt (original {um(b.tamanho)} pt) · {layout.linhas.length} linha(s)
          {derivado.bloco.fonteEfetiva !== b.fonteId && ' · a fonte escolhida não tem todos os caracteres: usando Noto Sans'}
          {!layout.cabe && ` · não coube nem em ${Math.round(MIN_FRACAO * 100)}%: encurte o texto ou ajuste o tamanho`}
        </p>
      )}
    </aside>
  )
}
