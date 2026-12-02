// Publicador — renovação diária dos acessos (pg_cron, cabeçalho x-cron-secret).
// Instagram (login unificado): o token de usuário do sistema não tem
// renovação e normalmente não vence; só confere se ainda funciona e avisa
// quando faltam menos de 15 dias para vencer (aí é preciso reconectar).
// Contas antigas (token "IG…", ~60 dias) ainda são renovadas como antes.
// Se falhar, a conta fica "vencendo" (ou "erro" se já venceu) e o app avisa.
// Páginas do Facebook: só confere se o acesso ainda funciona.
import { clienteAdmin, cronAutorizado, renovarConta } from '../_shared/publicador-fila.ts'

const JSON_H = { 'Content-Type': 'application/json' }

Deno.serve(async req => {
  if (!cronAutorizado(req)) return new Response(JSON.stringify({ erro: 'não autorizado' }), { status: 401, headers: JSON_H })
  const db = clienteAdmin()
  const { data: contas, error } = await db.from('rm_pub_contas').select('*').neq('status', 'desconectada')
  if (error) return new Response(JSON.stringify({ erro: error.message }), { status: 500, headers: JSON_H })
  const resultado = []
  for (const c of contas || []) resultado.push({ conta: c.id, ...(await renovarConta(db, c)) })
  // Logins nunca terminados (states / listas de páginas com mais de 1 dia).
  const ontem = new Date(Date.now() - 86400000).toISOString()
  await db.from('rm_pub_oauth_estados').delete().lt('criado_em', ontem)
  await db.from('rm_pub_fb_pendentes').delete().lt('criado_em', ontem)
  return new Response(JSON.stringify({ ok: true, resultado }), { headers: JSON_H })
})
