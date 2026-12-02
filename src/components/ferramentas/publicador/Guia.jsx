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
          <h4>Configurar o app “RM Publicador” na Meta (Instagram com login unificado)</h4>
          <p className={s.muted}>O app usa a <strong>API do Instagram com login unificado</strong> (Instagram API with Unified Login). O login passa pelo Facebook, mas <strong>não precisa de página do Facebook</strong>. A opção antiga “API com login do Instagram” não existe para apps novos.</p>
          <ol>
            <li>Em <strong>developers.facebook.com</strong> › Meus apps › <strong>RM Publicador</strong>, confira se o app pertence a um <strong>portfólio empresarial</strong> (Configurações do app › Básico). Sem isso a opção de login unificado não aparece.</li>
            <li>Vá em <strong>Casos de uso</strong> › <em>Gerenciar mensagens e conteúdo no Instagram</em> › <strong>Personalizar</strong> › aba <strong>API setup with Unified login</strong> (configuração da API com login unificado).</li>
            <li>Em <strong>Configure your app</strong> (Configurar o app), toque em <strong>Create new configuration</strong> (Criar configuração):
              <ul>
                <li>Tipo de token: <strong>System-user access token</strong> (token de usuário do sistema). Se pedir a validade, escolha <strong>Nunca</strong> (Never).</li>
                <li><strong>Edit permissions</strong> (Editar permissões): deixe marcadas <code>instagram_basic</code> e <code>instagram_content_publish</code>. Não adicione permissões <code>pages_*</code>.</li>
                <li>Ativo: <strong>conta do Instagram</strong> (a conta de anúncios pode ser pulada).</li>
                <li>Toque em <strong>Use this configuration</strong> (Usar esta configuração).</li>
              </ul>
            </li>
            <li>Ainda nessa tela, no campo <strong>Redirect URL</strong> (URL de redirecionamento), cole <strong>exatamente</strong> esta URL e toque em <strong>Save</strong> (Salvar):
              <Cod>{URL_IG}</Cod></li>
            <li>Copie o <strong>Login URL</strong> que a tela mostra. O número que vem depois de <code>config_id=</code> é o <code>META_IG_CONFIG_ID</code>.</li>
            <li>No menu do app, em <strong>Facebook Login for Business</strong> (Login do Facebook para Empresas) › <strong>Configurações</strong> › <strong>URIs de redirecionamento do OAuth válidos</strong>, cole as duas URLs, uma por linha, e salve:
              <Cod>{URL_IG}</Cod>
              <Cod>{URL_FB}</Cod></li>
            <li>O <strong>ID do app</strong> e a <strong>Chave secreta do app</strong> ficam em Configurações do app › <strong>Básico</strong>. É um par só, usado pelo Instagram e pelo Facebook.</li>
          </ol>
        </div>

        <div className={s.passo}>
          <h4>Páginas do Facebook (opcional)</h4>
          <ul>
            <li>Para publicar em páginas, adicione ao mesmo app o caso de uso <em>Gerenciar tudo na sua Página</em>. Ele libera as permissões <code>pages_show_list</code>, <code>pages_manage_posts</code> e <code>pages_read_engagement</code>.</li>
            <li>Opcional: em Facebook Login for Business › <strong>Configurações</strong>, crie outra configuração com <strong>token de acesso do usuário</strong> e essas três permissões. Guarde o ID dela como <code>META_FB_CONFIG_ID</code>. Sem ela, o app pede as permissões pela lista clássica.</li>
            <li>A URL de redirecionamento do Facebook é a segunda do passo 1.6.</li>
          </ul>
        </div>

        <div className={s.passo}>
          <h4>Liberar as suas contas</h4>
          <ul>
            <li>As contas do Instagram precisam ser <strong>profissionais</strong> (Comercial ou Criador). Story pela API: só conta Comercial.</li>
            <li>Coloque cada conta do Instagram no <strong>mesmo portfólio empresarial</strong> do app: business.facebook.com › Configurações › Contas › <strong>Contas do Instagram</strong> › Adicionar.</li>
            <li>Ao conectar, entre com o seu perfil do Facebook (administradora do app e do portfólio) e marque as contas do Instagram que o Publicador pode usar. Dá para marcar várias de uma vez.</li>
            <li>Não precisa mais de convite de “Testador do Instagram”. Para uso próprio, o Acesso padrão do app basta. Contas de clientes de fora pedem Acesso avançado e o app no modo Ao vivo.</li>
            <li>Facebook: as páginas precisam ser suas (você administra).</li>
          </ul>
        </div>

        <div className={s.passo}>
          <h4>Colocar os segredos no Supabase</h4>
          <p className={s.muted}>Supabase › Edge Functions › <strong>Secrets</strong> (ou pelo terminal). Nunca ficam no código nem no navegador.</p>
          <ul>
            <li><code>META_APP_ID</code>: ID do app RM Publicador (passo 1.7)</li>
            <li><code>META_APP_SECRET</code>: chave secreta do app (passo 1.7)</li>
            <li><code>META_IG_CONFIG_ID</code>: ID da configuração do login unificado (passo 1.5)</li>
            <li><code>META_FB_CONFIG_ID</code>: opcional, configuração das páginas (passo 2)</li>
            <li><code>PUBLICADOR_CRON_SECRET</code>: uma senha longa só do robô (gere abaixo)</li>
            <li><code>APP_URL</code>: opcional; padrão https://rm-estudos.vercel.app</li>
          </ul>
          <p className={s.muted}>Os antigos <code>META_IG_APP_ID</code> e <code>META_IG_APP_SECRET</code> não são mais usados. <code>META_FB_APP_ID</code> e <code>META_FB_APP_SECRET</code>, se existirem, ainda valem para o Facebook. Se forem do mesmo app, pode apagar os quatro:</p>
          <Cod>{`npx supabase secrets unset --project-ref ${PROJETO} META_IG_APP_ID META_IG_APP_SECRET META_FB_APP_ID META_FB_APP_SECRET`}</Cod>
          <div className={s.linha} style={{ margin: '8px 0' }}>
            <button type="button" className={s.btnSm} onClick={gerar}><KeyRound size={13} /> Gerar segredo do robô</button>
            {segredo && <span className={s.muted}>Use o MESMO valor no secret e no SQL do robô (passo 7).</span>}
          </div>
          {segredo && <Cod>{segredo}</Cod>}
          <p className={s.muted}>Pelo terminal (troque os valores):</p>
          <Cod>{`npx supabase secrets set --project-ref ${PROJETO} META_APP_ID=... META_APP_SECRET=... META_IG_CONFIG_ID=... PUBLICADOR_CRON_SECRET=${segredo || '...'}`}</Cod>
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
          <p className={s.muted}>Depois do deploy: SQL Editor › cole › Run. {segredo ? 'O segredo gerado acima já está no SQL.' : 'Gere o segredo no passo 4 para ele já vir no SQL.'}</p>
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
