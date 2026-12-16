# Minerador de Ofertas (local)

Roda no seu PC (PowerShell), abre a Biblioteca de Anúncios da Meta **sem login**
e grava os anúncios no Supabase do RM. A tela "Minerador" do app só lê o que
está no Supabase.

Não precisa de `npm install`: ele usa o Chrome que já está instalado (pelo
mesmo protocolo que o Playwright usa) e a biblioteca do Supabase que já está
no app, na pasta de cima. O Playwright não instala dentro do Google Drive.

## Antes da primeira vez

1. Rode `supabase/migrations/034_minerador.sql` no SQL Editor do Supabase.
2. Copie `minerador/.env.example` para `minerador/.env` e preencha seu e-mail
   e senha do RM.

## Rodar

```powershell
cd minerador
npm run minerar -- --palavras "chá emagrecedor,renda extra" --paises "BR,MX,ES,US,PT"
```

| Opção | O que faz |
| --- | --- |
| `--limite 200` | máximo de anúncios por busca (padrão em `config.json`) |
| `--seco` | testa sem gravar: salva em `minerador/saida/*.json` |
| `--visivel` | mostra a janela do Chrome |
| `--novo` | ignora o progresso salvo e começa do zero |
| `--nicho "Saúde e emagrecimento"` | nicho das ofertas (mesmo nome da Esteira) |

Se parar no meio (erro, internet, bloqueio da Meta), rode **o mesmo comando**
de novo: as buscas já feitas são puladas.

Ele vai devagar de propósito: pausa de 3 a 8 s entre as rolagens e de 20 a
45 s entre uma busca e outra (`config.json`).

## Arquivos

- `config.json`: limites, pausas, cotação fixa para BRL, low ticket e pontuação.
- `players.json`: palavras que identificam cada player de vídeo.
- `checkouts.json`: palavras que identificam cada checkout.
- `src/minerar.js`: comando principal.
- `src/biblioteca.js`: busca e leitura dos anúncios.
- `src/chrome.js`: controle do Chrome.
- `src/db.js`: gravação no Supabase.

## Análise das páginas e criativos

Depois de coletar, o mesmo comando agrupa os anúncios por página de destino (1 oferta),
abre cada página de vendas e detecta VSL, player, checkout e preço, salvando o HTML e o
print no Storage. Os resultados aparecem na aba **Minerador** do RM.

Opções extras:

- `--so-coletar`: só coleta, sem analisar as páginas
- `--so-analisar`: não coleta; só agrupa e analisa o que já está salvo
- `--reanalisar`: analisa de novo as páginas já analisadas
- `--baixar`: só baixa os criativos (vídeo ou imagem) das ofertas enviadas à Esteira

Os criativos das ofertas enviadas à Esteira também são baixados no fim de qualquer rodada.
Nada é comprado: o botão de compra só é seguido para ler o link do checkout.
