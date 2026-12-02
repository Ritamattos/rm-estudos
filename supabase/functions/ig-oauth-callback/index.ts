// Publicador — volta do login do Instagram (Instagram API with Unified Login,
// pelo Facebook Login for Business com config_id; não precisa de página do
// Facebook). A Meta redireciona o navegador para cá com ?code=…&state=…. O
// state precisa existir em rm_pub_oauth_estados (criado pelo app há menos de
// 15 min) e é apagado na hora (uso único). O token fica só no banco
// (rm_pub_tokens); o navegador volta para o app sem nenhum token.
// Um login pode compartilhar mais de uma conta do Instagram: todas são
// conectadas, com o mesmo token.
// Deploy SEM verificação de JWT: quem chega aqui é o redirecionamento da Meta.
import { clienteAdmin, APP_URL, versaoGraph, registrar, credenciaisMeta } from '../_shared/publicador-fila.ts'
import { trocarCodigoInstagram } from '../_shared/publicador-meta.js'

const voltar = (params: Record<string, string>) =>
  new Response(null, { status: 302, headers: { Location: `${APP_URL()}/?${new URLSearchParams(params)}` } })

Deno.serve(async req => {
  const url = new URL(req.url)
  const state = url.searchParams.get('state') || ''
  const code = url.searchParams.get('code') || ''
  const db = clienteAdmin()

  // State: uso único e com validade curta.
  const { data: est } = state
    ? await db.from('rm_pub_oauth_estados').delete().eq('state', state).eq('plataforma', 'instagram').select().maybeSingle()
    : { data: null }
  if (!est || Date.now() - Date.parse(est.criado_em) > 15 * 60_000) {
    return voltar({ publicador: 'erro', msg: 'O login expirou ou não foi iniciado pelo app. Tente conectar de novo.' })
  }
  if (url.searchParams.get('error') || !code) {
    return voltar({ publicador: 'erro', msg: 'Login do Instagram cancelado.' })
  }

  try {
    const { appId, appSecret } = credenciaisMeta('instagram')
    const r = await trocarCodigoInstagram({
      code, appId, appSecret,
      redirectUri: `${Deno.env.get('SUPABASE_URL')}/functions/v1/ig-oauth-callback`,
      versao: versaoGraph(),
    })
    if (!r.contas.length) {
      return voltar({ publicador: 'erro', msg: 'Nenhuma conta do Instagram foi compartilhada no login. Conecte de novo e marque a conta.' })
    }
    const nomes: string[] = []
    for (const perfil of r.contas) {
      const { data: existente } = await db.from('rm_pub_contas').select('id, apelido, status')
        .eq('user_id', est.user_id).eq('plataforma', 'instagram').eq('ext_id', perfil.ext_id).maybeSingle()
      // A paused account stays paused (resuming is always a deliberate click).
      const dados = {
        user_id: est.user_id, plataforma: 'instagram', ...perfil,
        ...(existente?.status === 'pausada' ? {} : { status: 'ativa', pausa_motivo: '', ultimo_erro: '' }),
        token_expira_em: r.expiraEm,
        ...(existente?.apelido ? {} : { apelido: `IG ${perfil.username || perfil.ext_id}` }),
      }
      const { data: conta, error } = await db.from('rm_pub_contas')
        .upsert(dados, { onConflict: 'user_id,plataforma,ext_id' }).select('id').single()
      if (error) throw new Error(error.message)
      const { error: e2 } = await db.from('rm_pub_tokens').upsert({
        conta_id: conta.id, user_id: est.user_id, access_token: r.token, expira_em: r.expiraEm, renovado_em: new Date().toISOString(),
      })
      if (e2) throw new Error(e2.message)
      await registrar(db, est.user_id, conta.id, null, 'info', `Conta @${perfil.username} conectada (login unificado).`)
      nomes.push(perfil.username || perfil.ext_id)
    }
    return voltar({ publicador: 'ig-ok', conta: nomes.join(', @') })
  } catch (e) {
    return voltar({ publicador: 'erro', msg: `Não deu para conectar o Instagram: ${(e as Error)?.message || e}` })
  }
})
