// VSL — medidor de uso do plano grátis (aba VSL).
// Só responde para quem está em vsl_donos (confere o login pelo JWT).
// Lê as estatísticas da Cloudflare com o token CF_ANALYTICS_TOKEN (só leitura,
// guardado como secret) e o tamanho do banco pela função vsl_uso_banco.
// Nunca devolve o token.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

const CONTA_CF = 'fddb5b67e71b45f8802d58f79f56dc13'

const LIMITES = {
  r2_gb: 10,
  r2_classe_a: 1_000_000,
  r2_classe_b: 10_000_000,
  worker_dia: 100_000,
  banco_mb: 500,
}

// Operações do R2: classe B (leituras) e gratuitas; o resto é classe A.
const CLASSE_B = new Set(['GetObject', 'HeadObject', 'HeadBucket', 'UsageSummary', 'GetBucketEncryption',
  'GetBucketLocation', 'GetBucketCors', 'GetBucketLifecycle'])
const GRATIS = new Set(['DeleteObject', 'DeleteBucket', 'AbortMultipartUpload'])

const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const CONSULTA = `query ($acc: String!, $ini: Time!, $fim: Time!, $dia: Date!) {
  viewer {
    accounts(filter: { accountTag: $acc }) {
      armazenamento: r2StorageAdaptiveGroups(limit: 500, filter: { datetime_geq: $ini, datetime_leq: $fim }, orderBy: [datetime_DESC]) {
        max { payloadSize metadataSize objectCount }
        dimensions { datetime bucketName }
      }
      operacoes: r2OperationsAdaptiveGroups(limit: 500, filter: { datetime_geq: $ini, datetime_leq: $fim }) {
        sum { requests }
        dimensions { actionType }
      }
      workers: workersInvocationsAdaptive(limit: 100, filter: { date_geq: $dia }) {
        sum { requests }
        dimensions { scriptName }
      }
    }
  }
}`

async function usoCloudflare() {
  const token = Deno.env.get('CF_ANALYTICS_TOKEN')
  if (!token) return { erro: 'Falta o secret CF_ANALYTICS_TOKEN no Supabase.' }
  const agora = new Date()
  const inicioMes = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1))
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: CONSULTA,
      variables: {
        acc: CONTA_CF,
        ini: inicioMes.toISOString(),
        fim: agora.toISOString(),
        dia: agora.toISOString().slice(0, 10),
      },
    }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok || !j || j.errors) {
    return { erro: 'Cloudflare: ' + (j?.errors?.[0]?.message || `HTTP ${r.status}`) }
  }
  const conta = j.data?.viewer?.accounts?.[0]
  if (!conta) return { erro: 'Cloudflare: conta não encontrada para este token.' }

  // Armazenamento: o valor mais recente de cada bucket (somados = o que conta no plano).
  const vistos = new Set<string>()
  let bytes = 0, objetos = 0, bytesVsl = 0
  for (const g of conta.armazenamento ?? []) {
    const b = g.dimensions?.bucketName
    if (!b || vistos.has(b)) continue
    vistos.add(b)
    const tam = (g.max?.payloadSize ?? 0) + (g.max?.metadataSize ?? 0)
    bytes += tam
    objetos += g.max?.objectCount ?? 0
    if (b === 'vsl-videos') bytesVsl = tam
  }

  let classeA = 0, classeB = 0
  for (const g of conta.operacoes ?? []) {
    const tipo = g.dimensions?.actionType ?? ''
    const n = g.sum?.requests ?? 0
    if (GRATIS.has(tipo)) continue
    if (CLASSE_B.has(tipo)) classeB += n
    else classeA += n
  }

  let workerHoje = 0, workerVideos = 0
  for (const g of conta.workers ?? []) {
    const n = g.sum?.requests ?? 0
    workerHoje += n
    if (g.dimensions?.scriptName === 'vsl-videos') workerVideos += n
  }

  return {
    r2_bytes: bytes,
    r2_bytes_vsl: bytesVsl,
    r2_objetos: objetos,
    r2_classe_a: classeA,
    r2_classe_b: classeB,
    worker_hoje: workerHoje,
    worker_videos_hoje: workerVideos,
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: dono, error } = await sb.rpc('vsl_eh_dono')
  if (error || dono !== true) return resposta({ erro: 'Sem acesso.' }, 403)

  const [cf, banco] = await Promise.all([
    usoCloudflare().catch(e => ({ erro: 'Cloudflare: ' + String(e?.message ?? e) })),
    sb.rpc('vsl_uso_banco').then(({ data, error }) => error ? { erro: error.message } : data),
  ])

  return resposta({
    limites: LIMITES,
    cloudflare: cf,
    banco,
    mes_desde: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString(),
    gerado_em: new Date().toISOString(),
  })
})
