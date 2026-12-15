// Supabase of the RM (same project as the app). The scraper logs in with
// your account, so RLS applies exactly as in the app. The client library
// comes from the app's node_modules (one folder up): nothing to install.
import { createClient } from '@supabase/supabase-js'
import { unicos } from './util.js'

export async function conectar(env) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon) throw new Error('Faltam SUPABASE_URL e SUPABASE_ANON_KEY (ou o .env do app na pasta de cima).')
  if (!env.MINERADOR_EMAIL || !env.MINERADOR_SENHA) {
    throw new Error('Preencha MINERADOR_EMAIL e MINERADOR_SENHA em minerador/.env (veja .env.example). Ou rode com --seco para testar sem salvar.')
  }
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: true } })
  const { data, error } = await sb.auth.signInWithPassword({ email: env.MINERADOR_EMAIL, password: env.MINERADOR_SENHA })
  if (error) throw new Error(`Login no Supabase falhou: ${error.message}`)
  const userId = data.user.id
  const probe = await sb.from('anuncios_minerados').select('id').limit(1)
  if (probe.error) throw new Error(`Tabela anuncios_minerados não encontrada: rode a migration 034_minerador.sql no Supabase. (${probe.error.message})`)
  return { sb, userId }
}

const pedacos = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

// Upsert by ad ID. An ad found by another keyword or country keeps the
// keywords/countries it already had. → number of ads that were new.
export async function salvarAnuncios({ sb, userId }, rows) {
  let novos = 0
  const agora = new Date().toISOString()
  for (const lote of pedacos(rows, 100)) {
    const { data: antes, error: e1 } = await sb.from('anuncios_minerados')
      .select('ad_id, palavras, paises, primeira_coleta').eq('user_id', userId).in('ad_id', lote.map(r => r.ad_id))
    if (e1) throw new Error(`Ler anúncios: ${e1.message}`)
    const porId = new Map((antes || []).map(a => [a.ad_id, a]))
    novos += lote.filter(r => !porId.has(r.ad_id)).length
    const linhas = lote.map(r => {
      const a = porId.get(r.ad_id)
      return {
        ...r,
        user_id: userId,
        palavras: unicos([...(a?.palavras || []), ...r.palavras]),
        paises: unicos([...(a?.paises || []), ...r.paises]),
        primeira_coleta: a?.primeira_coleta || agora,
        ultima_coleta: agora,
        ativo: true,
        sumiu_em: null,
      }
    })
    const { error } = await sb.from('anuncios_minerados').upsert(linhas, { onConflict: 'user_id,ad_id' })
    if (error) throw new Error(`Salvar anúncios: ${error.message}`)
  }
  return novos
}

// Ads of this keyword × country that didn't show up in a complete search
// started at `inicio` are no longer running.
export async function marcarSumidos({ sb, userId }, palavra, pais, inicio) {
  const { data, error } = await sb.from('anuncios_minerados')
    .update({ ativo: false, sumiu_em: new Date().toISOString() })
    .eq('user_id', userId).eq('ativo', true)
    .contains('palavras', [palavra]).contains('paises', [pais])
    .lt('ultima_coleta', inicio)
    .select('id')
  if (error) throw new Error(`Marcar sumidos: ${error.message}`)
  return data?.length || 0
}

export async function iniciarColeta({ sb, userId }, palavra, pais) {
  const { data, error } = await sb.from('minerador_coletas')
    .insert({ user_id: userId, palavra, pais, status: 'rodando' }).select('id, iniciada_em').single()
  if (error) throw new Error(`Registrar coleta: ${error.message}`)
  return data
}

export async function terminarColeta({ sb }, id, campos) {
  await sb.from('minerador_coletas').update({ ...campos, terminada_em: new Date().toISOString() }).eq('id', id)
}
