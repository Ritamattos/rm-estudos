// Guia de configuração (uma vez só). Português simples, com botões de copiar.
import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { BotaoCopiar } from './ui'
import s from './Publicador.module.css'

export const PROJETO = 'kbuenptlnaiargtuxyni'
const BASE = `https://${PROJETO}.supabase.co/functions/v1`
export const URL_IG = `${BASE}/ig-oauth-callback`
export const URL_FB = `${BASE}/fb-oauth-callback`

const DEPLOYS = [
  `npx supabase functions deploy publicador-api --project-ref ${PROJETO}`,
  `npx supabase functions deploy ig-oauth-callback --project-ref ${PROJETO} --no-verify-jwt`,
  `npx supabase functions deploy fb-oauth-callback --project-ref ${PROJETO} --no-verify-jwt`,
  `npx supabase functions deploy publisher-run --project-ref ${PROJETO} --no-verify-jwt`,
  `npx supabase functions deploy token-refresh --project-ref ${PROJETO} --no-verify-jwt`,
]

export function sqlRobo(segredo = 'COLE_AQUI_O_MESMO_PUBLICADOR_CRON_SECRET') {
  return `-- Publicador: robô a cada 5 min + renovação diária do acesso do Instagram.
-- O segredo fica guardado no Vault (criptografado), não no texto do agendamento.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('${segredo}', 'publicador_cron_secret')
where not exists (select 1 from vault.secrets where name = 'publicador_cron_secret');

select cron.unschedule(jobname) from cron.job where jobname in ('publicador-run', 'publicador-token-refresh');

select cron.schedule('publicador-run', '*/5 * * * *', $$
  select net.http_post(
    url := '${BASE}/publisher-run',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'publicador_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);

-- Todo dia às 06:00 de Brasília (09:00 UTC).
select cron.schedule('publicador-token-refresh', '0 9 * * *', $$
  select net.http_post(
    url := '${BASE}/token-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'publicador_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);

-- Para conferir: select * from cron.job;  e  select * from cron.job_run_details order by start_time desc limit 10;
-- Trocar o segredo depois: select vault.update_secret((select id from vault.secrets where name = 'publicador_cron_secret'), 'NOVO');`
}

function Cod({ children }) {
  return <div className={s.codigo}><code>{children}</code><BotaoCopiar texto={children} /></div>
}

export default function Guia({ sql027 }) {
  const [segredo, setSegredo] = useState('')
  const gerar = () => {
    const b = new Uint8Array(24)
    crypto.getRandomValues(b)
    setSegredo([...b].map(x => x.toString(16).padStart(2, '0')).join(''))
  }
  return (
    <div className={s.wrap}>
      <div className={s.card}>
        <h3 className={s.cardTitulo}>Como deixar o Publicador funcionando (uma vez só)</h3>
        <p className={s.muted}>Usa só as APIs oficiais da Meta. Nada de senha, robô de navegador ou raspagem. Tudo cabe no plano gratuito do Supabase e da Vercel.</p>
      </div>

      <div className={`${s.card} ${s.passos}`}>
        <div className={s.passo}>
          <h4>Criar o app na Meta</h4>
          <ol>
            <li>Entre em <strong>developers.facebook.com</strong> › Meus apps › <strong>Criar app</strong>. Tipo: <em>Empresa</em> (Business). Pode deixar em <strong>modo de desenvolvimento</strong> (uso pessoal não precisa de revisão da Meta).</li>
            <li><strong>Instagram:</strong> adicione o caso de uso “Gerenciar mensagens e conteúdo no Instagram” › <strong>API setup with Instagram login</strong>. Ali aparecem o <em>Instagram app ID</em> e o <em>Instagram app secret</em> (são diferentes do ID do app do Facebook).</li>
            <li>Na mesma tela, em <strong>Set up Instagram business login</strong> › Business login settings › <strong>OAuth redirect URIs</strong>, cole:
              <Cod>{URL_IG}</Cod></li>
            <li><strong>Facebook:</strong> adicione o produto <strong>Facebook Login for Business</strong>. Em Configurações › <strong>Valid OAuth Redirect URIs</strong>, cole:
              <Cod>{URL_FB}</Cod>
              (Opcional) Em Configurações do login, crie uma <em>configuração</em> com as permissões pages_show_list, pages_manage_posts e pages_read_engagement e guarde o <em>Configuration ID</em>.</li>
            <li>O ID e a chave secreta do app do Facebook ficam em Configurações do app › <strong>Básico</strong>.</li>
          </ol>
        </div>

        <div className={s.passo}>
          <h4>Liberar as suas contas (modo de desenvolvimento)</h4>
          <ul>
            <li>Funções do app › Funções › <strong>Adicionar pessoas › Testador do Instagram</strong>: coloque o @ de cada conta do Instagram.</li>
            <li>Em cada conta, abra o Instagram › Configurações › <strong>Apps e sites › Convites de testador</strong> e aceite (no site instagram.com também dá).</li>
            <li>As contas do Instagram precisam ser <strong>profissionais</strong> (Comercial ou Criador). Story pela API: só conta Comercial.</li>
            <li>Facebook: o seu perfil, que criou o app, já é administrador. As páginas precisam ser suas (você administra).</li>
          </ul>
        </div>

        <div className={s.passo}>
          <h4>Colocar os segredos no Supabase</h4>
          <p className={s.muted}>Supabase › Edge Functions › <strong>Secrets</strong> (ou pelo terminal). Nunca ficam no código nem no navegador.</p>
          <ul>
            <li><code>META_IG_APP_ID</code> e <code>META_IG_APP_SECRET</code> — do Instagram (passo 1.2)</li>
            <li><code>META_FB_APP_ID</code> e <code>META_FB_APP_SECRET</code> — do Facebook (passo 1.5)</li>
            <li><code>META_FB_CONFIG_ID</code> — opcional (passo 1.4)</li>
            <li><code>PUBLICADOR_CRON_SECRET</code> — uma senha longa só do robô (gere abaixo)</li>
            <li><code>APP_URL</code> — opcional; padrão https://rm-estudos.vercel.app</li>
          </ul>
          <div className={s.linha} style={{ margin: '8px 0' }}>
            <button type="button" className={s.btnSm} onClick={gerar}><KeyRound size={13} /> Gerar segredo do robô</button>
            {segredo && <span className={s.muted}>Use o MESMO valor no secret e no SQL do robô (passo 6).</span>}
          </div>
          {segredo && <Cod>{segredo}</Cod>}
          <p className={s.muted}>Pelo terminal (troque os valores):</p>
          <Cod>{`npx supabase secrets set --project-ref ${PROJETO} META_IG_APP_ID=... META_IG_APP_SECRET=... META_FB_APP_ID=... META_FB_APP_SECRET=... PUBLICADOR_CRON_SECRET=${segredo || '...'}`}</Cod>
        </div>

        <div className={s.passo}>
          <h4>Rodar o SQL (migration 027)</h4>
          <p className={s.muted}>Supabase › SQL Editor › cole › Run. Cria as tabelas (com RLS), as travas de limite e o bucket público de mídia.</p>
          <div className={s.linha} style={{ marginTop: 6 }}><BotaoCopiar texto={sql027} rotulo="Copiar SQL 027" className={s.btnPrim} /></div>
        </div>

        <div className={s.passo}>
          <h4>Publicar as funções (deploy)</h4>
          <p className={s.muted}>No terminal, dentro da pasta rm-estudos (uma linha por vez):</p>
          {DEPLOYS.map(d => <Cod key={d}>{d}</Cod>)}
          <p className={s.muted}>As que têm <code>--no-verify-jwt</code> são chamadas pela Meta ou pelo robô; elas se protegem com o state do login ou com o segredo do robô.</p>
        </div>

        <div className={s.passo}>
          <h4>Ligar o robô (a cada 5 minutos)</h4>
          <p className={s.muted}>Depois do deploy: SQL Editor › cole › Run. {segredo ? 'O segredo gerado acima já está no SQL.' : 'Gere o segredo no passo 3 para ele já vir no SQL.'}</p>
          <div className={s.linha} style={{ marginTop: 6 }}><BotaoCopiar texto={sqlRobo(segredo || undefined)} rotulo="Copiar SQL do robô" className={s.btnPrim} /></div>
          <details style={{ marginTop: 6 }}><summary className={s.muted} style={{ cursor: 'pointer' }}>Ver o SQL</summary><pre className={s.pre}>{sqlRobo(segredo || undefined)}</pre></details>
        </div>

        <div className={s.passo}>
          <h4>Testar</h4>
          <ul>
            <li>Aba Contas › Conectar Instagram (e/ou página do Facebook).</li>
            <li>Novo post › agende para daqui a 10 minutos › espere: o status vai de Agendado para Publicado.</li>
            <li>Tente um 4º post no mesmo dia na mesma conta: o app bloqueia (limite).</li>
            <li>Importar › cole o modelo com 3 posts › confira › Agendar.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
