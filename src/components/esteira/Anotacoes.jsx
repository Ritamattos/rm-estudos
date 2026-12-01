// Anotações da oferta: the same TipTap editor as the notes (bold, headings,
// lists, highlight, text color, links). Saves a moment after you stop typing.
import { useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Highlight from '@tiptap/extension-highlight'
import { Bold, Italic, Heading2, Heading3, List, ListOrdered, Highlighter, Quote, ListPlus } from 'lucide-react'
import TextColor, { TEXT_COLORS } from '../TextColor'
import s from './Esteira.module.css'

const NonBleedingLink = Link.extend({ inclusive() { return false } })

const ROTEIRO = ['Promessa', 'Ângulo', 'Gancho', 'Público', 'Copy', 'O que quero modelar']
  .map(t => `<h3>${t}</h3><p></p>`).join('')

export default function Anotacoes({ oferta, salvar }) {
  const [estado, setEstado] = useState('') // '' | 'salvando' | 'salvo'
  const timer = useRef(null)
  const ultimo = useRef(oferta.anotacoes || '')

  const editor = useEditor({
    extensions: [
      StarterKit,
      NonBleedingLink.configure({ openOnClick: true, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } }),
      Highlight.configure({ multicolor: true }),
      TextColor,
    ],
    content: oferta.anotacoes || '',
    onUpdate: ({ editor: ed }) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => gravar(ed.getHTML()), 900)
    },
  })

  async function gravar(html) {
    const limpo = html === '<p></p>' ? '' : html
    if (limpo === ultimo.current) return
    ultimo.current = limpo
    setEstado('salvando')
    await salvar({ anotacoes: limpo })
    setEstado('salvo')
  }

  // Leaving the tab saves what's pending.
  useEffect(() => () => {
    clearTimeout(timer.current)
    if (editor && !editor.isDestroyed) gravar(editor.getHTML())
  }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!editor) return null
  const btn = (ativo, onClick, title, icon) => (
    <button type="button" className={ativo ? s.edAtivo : ''} onMouseDown={e => e.preventDefault()} onClick={onClick} title={title} aria-label={title}>{icon}</button>
  )
  const vazio = editor.isEmpty

  return (
    <div className={s.bloco}>
      <div className={s.edBarra}>
        {btn(editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), 'Negrito', <Bold size={15} />)}
        {btn(editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), 'Itálico', <Italic size={15} />)}
        {btn(editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), 'Título', <Heading2 size={15} />)}
        {btn(editor.isActive('heading', { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), 'Subtítulo', <Heading3 size={15} />)}
        {btn(editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), 'Lista', <List size={15} />)}
        {btn(editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), 'Lista numerada', <ListOrdered size={15} />)}
        {btn(editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run(), 'Citação (copy do concorrente)', <Quote size={15} />)}
        {btn(editor.isActive('highlight'), () => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run(), 'Marca-texto', <Highlighter size={15} />)}
        <span className={s.edCores}>
          {TEXT_COLORS.slice(0, 5).map(c => (
            <button key={c.key} type="button" title={`Letra ${c.label.toLowerCase()}`} aria-label={`Letra ${c.label.toLowerCase()}`}
              style={{ color: `var(--tc-${c.key})` }} onMouseDown={e => e.preventDefault()}
              onClick={() => (editor.getAttributes('textColor').color === c.key ? editor.chain().focus().unsetTextColor().run() : editor.chain().focus().setTextColor(c.key).run())}>A</button>
          ))}
        </span>
        <span className={s.edEstado} aria-live="polite">{estado === 'salvando' ? 'Salvando…' : estado === 'salvo' ? 'Salvo ✓' : ''}</span>
      </div>
      {vazio && (
        <button type="button" className={s.btnSm} onClick={() => editor.chain().focus().setContent(ROTEIRO, true).run()}>
          <ListPlus size={13} /> Usar roteiro: promessa, ângulo, gancho, público, copy e o que quero modelar
        </button>
      )}
      <EditorContent editor={editor} className={s.editor} />
    </div>
  )
}
