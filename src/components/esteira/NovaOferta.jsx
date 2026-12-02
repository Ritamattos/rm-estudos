// "+ Nova oferta": only name, niche and sales-page link are required; a
// print can be pasted (Ctrl+V) or dropped. The rest is under "Mais detalhes".
import { useState, useMemo } from 'react'
import { ChevronDown, X } from 'lucide-react'
import Modal from '../Modal'
import { STATUS, TIPOS_PAGINA, MOEDAS, MAX_BYTES, tamanhoTxt, camposNichos } from '../../lib/esteira'
import { parseNum } from '../criativos/shared'
import { useColarPrint, SoltarArquivos, Estrelas, SeletorNichos } from './shared'
import s from './Esteira.module.css'

export default function NovaOferta({ store, nichoPadrao, onClose, onCriada, onDuplicada }) {
  const [f, setF] = useState({
    nome: '', nichos: nichoPadrao ? [nichoPadrao] : [], link_vendas: '',
    status: 'para_analisar', pais: '', idioma: '', tipo_pagina: '', ticket: '', moeda: 'BRL',
    checkout_plataforma: '', origem: '', nota: null, tags: '',
  })
  const [prints, setPrints] = useState([])
  const [mais, setMais] = useState(false)
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))

  const duplicada = useMemo(() => (f.link_vendas.trim().length > 4 ? store.ofertaPorLink(f.link_vendas) : null), [f.link_vendas, store])
  const addPrints = files => {
    const ok = files.filter(x => x.size <= MAX_BYTES)
    if (ok.length < files.length) setErro(`Imagem acima de ${tamanhoTxt(MAX_BYTES)} não foi adicionada.`)
    setPrints(p => [...p, ...ok.map(file => ({ file, url: URL.createObjectURL(file) }))])
  }
  useColarPrint(true, addPrints)

  async function salvar() {
    if (salvando) return
    if (!f.nome.trim()) return setErro('Digite o nome da oferta.')
    if (!f.nichos.length) return setErro('Escolha pelo menos um nicho.')
    if (!f.link_vendas.trim()) return setErro('Cole o link da página de vendas.')
    if (duplicada) { onDuplicada(duplicada); return }
    const ticket = f.ticket.trim() ? parseNum(f.ticket) : null
    if (f.ticket.trim() && ticket == null) return setErro('Ticket inválido. Ex: 47 ou 97,90')
    setSalvando(true)
    setErro(null)
    const res = await store.addOferta({
      nome: f.nome.trim(), ...camposNichos(f.nichos, !store.semNichosExtra), link_vendas: f.link_vendas.trim(),
      status: f.status, pais: f.pais.trim().toUpperCase(), idioma: f.idioma.trim(), tipo_pagina: f.tipo_pagina,
      ticket, moeda: f.moeda, checkout_plataforma: f.checkout_plataforma.trim(), origem: f.origem.trim(), nota: f.nota,
      tags: f.tags.split(',').map(t => t.trim()).filter(Boolean),
    })
    if (res.duplicada) { setSalvando(false); onDuplicada(res.duplicada); return }
    if (res.error) { setSalvando(false); return setErro('Não foi possível salvar. Confira se a migration 025 foi rodada.') }
    // The first pasted print is the cover (your choice → manual); without a
    // print, the card shows the default cover of the niche (nothing is
    // pulled from the competitor page).
    for (const p of prints) await store.uploadArquivo(res.data.id, p.file, 'arquivo')
    if (prints.length) await store.salvarCapa(res.data.id, prints[0].file, 'manual')
    setSalvando(false)
    onCriada(res.data.id)
  }

  return (
    <Modal title="Nova oferta" onClose={onClose} onSave={salvar} saveLabel={salvando ? 'Salvando…' : 'Salvar oferta'}>
      <div className={s.formCol}>
        <label className={s.campo}><span>Nome *</span><input autoFocus value={f.nome} onChange={set('nome')} placeholder="Ex: Baralho do Casal" /></label>
        <div className={s.campo}>
          <span>{store.semNichosExtra ? 'Nicho *' : 'Nichos * · pode marcar mais de um'}</span>
          <SeletorNichos nichos={store.nichos} valor={f.nichos} multiplo={!store.semNichosExtra}
            onChange={nichos => setF(p => ({ ...p, nichos }))} />
        </div>
        <label className={s.campo}><span>Link da página de vendas *</span>
          <input inputMode="url" value={f.link_vendas} onChange={set('link_vendas')} placeholder="https://..." />
        </label>
        {duplicada && (
          <div className={s.alertaDup}>
            Essa oferta já está na sua lista: <strong>{duplicada.nome}</strong>.
            <button type="button" className={s.btnSm} onClick={() => onDuplicada(duplicada)}>Abrir a existente</button>
          </div>
        )}

        <div className={s.campo}>
          <span>Print da página · opcional</span>
          <SoltarArquivos onFiles={addPrints} compacto>Cole com Ctrl+V, arraste ou toque para escolher</SoltarArquivos>
          {prints.length > 0 && (
            <div className={s.printsMini}>
              {prints.map((p, i) => (
                <span key={p.url} className={s.printMini}>
                  <img src={p.url} alt="" />
                  {i === 0 && <em>capa</em>}
                  <button type="button" onClick={() => setPrints(prev => prev.filter(x => x !== p))} aria-label="Remover print"><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
        </div>

        <button type="button" className={s.maisBtn} onClick={() => setMais(m => !m)} aria-expanded={mais}>
          <ChevronDown size={15} className={mais ? s.girar : ''} /> Mais detalhes <span className={s.muted}>dá para completar depois</span>
        </button>
        {mais && (
          <div className={s.formGrid}>
            <label className={s.campo}><span>Status</span>
              <select value={f.status} onChange={set('status')}>{STATUS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
            </label>
            <label className={s.campo}><span>Tipo</span>
              <select value={f.tipo_pagina} onChange={set('tipo_pagina')}><option value="">—</option>{TIPOS_PAGINA.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
            </label>
            <label className={s.campo}><span>País</span><input value={f.pais} onChange={set('pais')} placeholder="Ex: BR" maxLength={30} /></label>
            <label className={s.campo}><span>Idioma</span><input value={f.idioma} onChange={set('idioma')} placeholder="Ex: Português" /></label>
            <label className={s.campo}><span>Ticket aproximado</span><input inputMode="decimal" value={f.ticket} onChange={set('ticket')} placeholder="Ex: 47" /></label>
            <label className={s.campo}><span>Moeda</span><select value={f.moeda} onChange={set('moeda')}>{MOEDAS.map(m => <option key={m}>{m}</option>)}</select></label>
            <label className={s.campo}><span>Plataforma de checkout</span><input value={f.checkout_plataforma} onChange={set('checkout_plataforma')} placeholder="Ex: Kiwify, Hotmart" /></label>
            <label className={s.campo}><span>De onde achei</span><input value={f.origem} onChange={set('origem')} placeholder="Ex: Biblioteca de Anúncios" /></label>
            <label className={`${s.campo} ${s.span2}`}><span>Tags (separe por vírgula)</span><input value={f.tags} onChange={set('tags')} placeholder="Ex: low ticket, baralho, natal" /></label>
            <div className={s.campo}><span>Nota de potencial</span><Estrelas valor={f.nota} onChange={v => setF(p => ({ ...p, nota: v }))} size={20} /></div>
          </div>
        )}
        {erro && <p className={s.erro}>{erro}</p>}
      </div>
    </Modal>
  )
}
