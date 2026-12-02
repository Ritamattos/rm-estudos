// Publicador — ações do app que precisam do servidor (sempre com o login do
// app: a função confere o usuário pelo JWT). Nunca devolve um token.
//   config          → quais segredos já estão configurados
//   oauth-url       → cria o state (uso único) e devolve o link do login da Meta
//   fb-paginas      → páginas do Facebook esperando escolha (sem tokens)
//   fb-conectar     → conecta as páginas escolhidas
//   renovar         → renova/confere o acesso de uma conta agora
//   desconectar     → apaga o token e marca a conta como desconectada
//   publicar-agora  → publica um post agendado na hora
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { clienteAdmin, rodarFila, renovarConta, registrar, versaoGraph, credenciaisMeta } from '../_shared/publicador-fila.ts'
import { urlLoginInstagram, urlLoginFacebook } from '../_shared/publicador-meta.js'

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

function novoState(): string {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const auth = req.headers.get('Authorization') || ''
  const cliente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: { user } } = await cliente.auth.getUser()
  if (!user) return resposta({ erro: 'Faça login no app.' }, 401)

  // deno-lint-ignore no-explicit-any
  let corpo: any = {}
  try { corpo = await req.json() } catch { /* sem corpo */ }
  const db = clienteAdmin()
  const env = (k: string) => Deno.env.get(k) || ''
  const base = env('SUPABASE_URL')

  // Conta do próprio usuário (nunca de outro).
  const minhaConta = async (id: string) => {
    const { data } = await db.from('rm_pub_contas').select('*').eq('id', id).eq('user_id', user.id).maybeSingle()
    return data
  }

  try {
    switch (corpo.acao) {
      case 'config': {
        const ig = credenciaisMeta('instagram'), fb = credenciaisMeta('facebook')
        return resposta({
          instagram: !!(ig.appId && ig.appSecret && ig.configId),
          facebook: !!(fb.appId && fb.appSecret),
          robo: env('PUBLICADOR_CRON_SECRET').length >= 16,
        })
      }

      case 'oauth-url': {
        const plataforma = corpo.plataforma === 'facebook' ? 'facebook' : 'instagram'
        const cred = credenciaisMeta(plataforma)
        const falta = plataforma === 'instagram'
          ? [!cred.appId && 'META_APP_ID', !cred.appSecret && 'META_APP_SECRET', !cred.configId && 'META_IG_CONFIG_ID'].filter(Boolean)
          : [!cred.appId && 'META_APP_ID', !cred.appSecret && 'META_APP_SECRET'].filter(Boolean)
        if (falta.length) return resposta({ erro: `Falta no Supabase: ${falta.join(', ')} (veja o Guia).` }, 400)
        const state = novoState()
        const { error } = await db.from('rm_pub_oauth_estados').insert({ state, user_id: user.id, plataforma })
        if (error) return resposta({ erro: 'Não deu para iniciar o login. Confira se a migration 027 foi rodada.' }, 500)
        const url = plataforma === 'instagram'
          ? urlLoginInstagram({ appId: cred.appId, configId: cred.configId, redirectUri: `${base}/functions/v1/ig-oauth-callback`, state })
          : urlLoginFacebook({ appId: cred.appId, redirectUri: `${base}/functions/v1/fb-oauth-callback`, state, configId: cred.configId, versao: versaoGraph() })
        return resposta({ url })
      }

      case 'fb-paginas': {
        const { data } = await db.from('rm_pub_fb_pendentes').select('*').eq('id', corpo.pendente).eq('user_id', user.id).maybeSingle()
        if (!data || Date.now() - Date.parse(data.criado_em) > 30 * 60_000) return resposta({ erro: 'A lista de páginas expirou. Conecte de novo.' }, 404)
        // deno-lint-ignore no-explicit-any
        return resposta({ paginas: data.paginas.map((p: any) => ({ id: p.id, nome: p.nome, foto: p.foto, podePublicar: p.podePublicar })) })
      }

      case 'fb-conectar': {
        const { data } = await db.from('rm_pub_fb_pendentes').select('*').eq('id', corpo.pendente).eq('user_id', user.id).maybeSingle()
        if (!data) return resposta({ erro: 'A lista de páginas expirou. Conecte de novo.' }, 404)
        const ids = new Set((corpo.ids || []).map(String))
        const conectadas = []
        for (const p of data.paginas) {
          if (!ids.has(p.id)) continue
          const { data: existente } = await db.from('rm_pub_contas').select('id, apelido, status')
            .eq('user_id', user.id).eq('plataforma', 'facebook').eq('ext_id', p.id).maybeSingle()
          const { data: conta, error } = await db.from('rm_pub_contas').upsert({
            user_id: user.id, plataforma: 'facebook', ext_id: p.id, username: p.nome, nome: p.nome, foto_url: p.foto, tipo_conta: 'PAGE',
            token_expira_em: null,
            ...(existente?.status === 'pausada' ? {} : { status: 'ativa', pausa_motivo: '', ultimo_erro: '' }),
            ...(existente?.apelido ? {} : { apelido: `FB ${p.nome}`, cor: '#2563eb' }),
          }, { onConflict: 'user_id,plataforma,ext_id' }).select('id').single()
          if (error) return resposta({ erro: error.message }, 500)
          await db.from('rm_pub_tokens').upsert({ conta_id: conta.id, user_id: user.id, access_token: p.token, expira_em: null, renovado_em: new Date().toISOString() })
          await registrar(db, user.id, conta.id, null, 'info', `Página "${p.nome}" conectada.`)
          conectadas.push(p.nome)
        }
        await db.from('rm_pub_fb_pendentes').delete().eq('id', data.id)
        return resposta({ ok: true, conectadas })
      }

      case 'renovar': {
        const conta = await minhaConta(corpo.conta_id)
        if (!conta) return resposta({ erro: 'Conta não encontrada.' }, 404)
        return resposta(await renovarConta(db, conta, true))
      }

      case 'desconectar': {
        const conta = await minhaConta(corpo.conta_id)
        if (!conta) return resposta({ erro: 'Conta não encontrada.' }, 404)
        await db.from('rm_pub_tokens').delete().eq('conta_id', conta.id)
        await db.from('rm_pub_contas').update({ status: 'desconectada', pausa_motivo: '', token_expira_em: null }).eq('id', conta.id)
        await db.from('rm_pub_posts').update({ status: 'pausado', ultimo_erro: 'A conta foi desconectada.' }).eq('conta_id', conta.id).eq('status', 'agendado')
        await registrar(db, user.id, conta.id, null, 'info', 'Conta desconectada (acesso apagado).')
        return resposta({ ok: true })
      }

      case 'publicar-agora': {
        const r = await rodarFila(db, { postId: corpo.post_id, userId: user.id, origem: 'manual' })
        return resposta(r, r.erro ? 400 : 200)
      }

      default:
        return resposta({ erro: 'Ação desconhecida.' }, 400)
    }
  } catch (e) {
    return resposta({ erro: String((e as Error)?.message || e) }, 500)
  }
})
