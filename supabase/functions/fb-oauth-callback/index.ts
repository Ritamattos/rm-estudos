// Publicador — volta do login do Facebook (Facebook Login for Business).
// Valida o state (uso único, 15 min), troca o code pelo token de longa
// duração, lista as páginas que você administra e guarda essa lista COM os
// tokens em rm_pub_fb_pendentes (só o servidor lê). O app então mostra as
// páginas (sem tokens) para você escolher quais conectar.
// Deploy SEM verificação de JWT: quem chega aqui é o redirecionamento da Meta.
import { clienteAdmin, APP_URL, versaoGraph } from '../_shared/publicador-fila.ts'
import { paginasFacebook } from '../_shared/publicador-meta.js'

const voltar = (params: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: `${APP_URL()}/?${new URLSearchParams(params)}` } })

Deno.serve(async req => {
  const url = new URL(req.url)
  const state = url.searchParams.get('state') || ''
  const code = url.searchParams.get('code') || ''
  const db = clienteAdmin()

  const { data: est } = state
    ? await db.from('rm_pub_oauth_estados').delete().eq('state', state).eq('plataforma', 'facebook').select().maybeSingle()
    : { data: null }
  if (!est || Date.now() - Date.parse(est.criado_em) > 15 * 60_000) {
    return voltar({ publicador: 'erro', msg: 'O login expirou ou não foi iniciado pelo app. Tente conectar de novo.' })
  }
  if (url.searchParams.get('error') || !code) {
    return voltar({ publicador: 'erro', msg: 'Login do Facebook cancelado.' })
  }

  try {
    const paginas = await paginasFacebook({
      code,
      appId: Deno.env.get('META_FB_APP_ID')!, appSecret: Deno.env.get('META_FB_APP_SECRET')!,
      redirectUri: `${Deno.env.get('SUPABASE_URL')}/functions/v1/fb-oauth-callback`,
      versao: versaoGraph(),
    })
    if (!paginas.length) return voltar({ publicador: 'erro', msg: 'Nenhuma página encontrada. Confira se você é administradora da página e se marcou a página no login.' })
    const { data: pend, error } = await db.from('rm_pub_fb_pendentes').insert({ user_id: est.user_id, paginas }).select('id').single()
    if (error) throw new Error(error.message)
    return voltar({ publicador: 'fb-escolher', p: pend.id })
  } catch (e) {
    return voltar({ publicador: 'erro', msg: `Não deu para conectar o Facebook: ${(e as Error)?.message || e}` })
  }
})
