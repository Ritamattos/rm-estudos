// List of the "Ferramentas" tab. To add a tool: create its component in
// this folder and add one entry here — the cards, the side menu and the
// tool screen pick it up. Components load on demand (lazy), so a new tool
// doesn't make the rest of the app heavier.
import { lazy } from 'react'
import { Scissors, Languages, CalendarClock } from 'lucide-react'

export const FERRAMENTAS = [
  {
    id: 'cortador-silencio',
    nome: 'Cortador de silêncio',
    descricao: 'Corta as pausas de áudios e narrações, ajusta a velocidade sem mudar o tom da voz e baixa em WAV.',
    tags: ['Áudio', 'VSL'],
    Icon: Scissors,
    Componente: lazy(() => import('./CortadorSilencio')),
  },
  {
    id: 'tradutor-pdf',
    nome: 'Tradutor de PDF',
    descricao: 'Traduz um PDF inteiro mantendo o layout (imagens, cores, posição e tamanho dos textos), com OCR para texto em imagem. Tudo no navegador, nada é salvo.',
    tags: ['PDF', 'Tradução', 'OCR'],
    Icon: Languages,
    Componente: lazy(() => import('./TradutorPdf')),
  },
  {
    id: 'publicador',
    nome: 'Publicador',
    descricao: 'Agenda e publica posts no Instagram e em páginas do Facebook, com várias contas, calendário e limites de segurança. Só pelas APIs oficiais da Meta.',
    tags: ['Instagram', 'Facebook', 'Agendamento'],
    Icon: CalendarClock,
    Componente: lazy(() => import('./Publicador')),
  },
]
