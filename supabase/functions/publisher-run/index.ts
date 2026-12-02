// Publicador — robô chamado a cada 5 minutos pelo pg_cron (com o cabeçalho
// x-cron-secret). Publica os posts vencidos e continua vídeos que ainda
// estavam processando na Meta. Deploy SEM verificação de JWT (quem chama é o
// banco), protegido pelo segredo PUBLICADOR_CRON_SECRET.
import { clienteAdmin, cronAutorizado, rodarFila } from '../_shared/publicador-fila.ts'

Deno.serve(async req => {
  if (!cronAutorizado(req)) return new Response(JSON.stringify({ erro: 'não autorizado' }), { status: 401, headers: { 'Content-Type': 'application/json' } })
  try {
    const r = await rodarFila(clienteAdmin(), { origem: 'cron' })
    return new Response(JSON.stringify(r), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    return new Response(JSON.stringify({ erro: String((e as Error)?.message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
})
