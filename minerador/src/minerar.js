// Minerador de Ofertas — coleta na Biblioteca de Anúncios da Meta.
//   npm run minerar -- --palavras "chá emagrecedor,renda extra" --paises "BR,MX"
// Opções:
//   --limite 200     anúncios por busca (padrão: config.json)
//   --seco           não grava no Supabase: salva em minerador/saida/*.json
//   --visivel        mostra a janela do Chrome
//   --novo           ignora o progresso salvo e começa do zero
//   --nicho "Saúde e emagrecimento"   nicho das ofertas (o mesmo nome da Esteira)
//   --so-coletar     não analisa as páginas de vendas
//   --so-analisar    não coleta: só agrupa e analisa o que já está salvo
//   --reanalisar     analisa de novo páginas já analisadas
//   --baixar         só baixa os criativos das ofertas enviadas à Esteira
import { writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { abrirChrome, pausa } from './chrome.js'
import { buscar } from './biblioteca.js'
import { conectar, salvarAnuncios, marcarSumidos, iniciarColeta, terminarColeta } from './db.js'
import { agruparOfertas } from './ofertas.js'
import { analisarPendentes } from './pagina.js'
import { baixarCriativos } from './baixar.js'
import { RAIZ, lerEnv, lerJson, lerArgs, lista, hojeSP } from './util.js'

const args = lerArgs(process.argv.slice(2))
const cfg = lerJson('config.json')
const palavras = lista(args.palavras)
const paises = lista(args.paises).map(p => p.toUpperCase())
const limite = Number(args.limite) || cfg.limitePorBusca
const seco = !!args.seco
const log = (...m) => console.log(...m)

const soBaixar = !!args.baixar
const soAnalisar = !!args['so-analisar'] || soBaixar
if (!soAnalisar && (!palavras.length || !paises.length)) {
  log('Uso: npm run minerar -- --palavras "chá emagrecedor,renda extra" --paises "BR,MX,ES,US,PT" [--limite 200] [--seco] [--visivel]')
  process.exit(1)
}

// ── Progresso (para retomar de onde parou) ──
const ARQ_PROGRESSO = join(RAIZ, '.progresso.json')
const assinatura = `${palavras.join(',')}|${paises.join(',')}|${seco ? 'seco' : 'db'}`
let progresso = { assinatura, feitos: [] }
if (!args.novo && existsSync(ARQ_PROGRESSO)) {
  try {
    const p = JSON.parse(readFileSync(ARQ_PROGRESSO, 'utf8'))
    if (p.assinatura === assinatura) progresso = p
  } catch { /* corrupted: start over */ }
}
const salvarProgresso = () => writeFileSync(ARQ_PROGRESSO, JSON.stringify(progresso, null, 1))

const buscas = palavras.flatMap(palavra => paises.map(pais => ({ palavra, pais, chave: `${palavra}|${pais}` })))
const pendentes = soAnalisar ? [] : buscas.filter(b => !progresso.feitos.includes(b.chave))
if (!soAnalisar && pendentes.length < buscas.length) log(`Retomando: ${buscas.length - pendentes.length} de ${buscas.length} buscas já feitas.`)

const db = seco ? null : await conectar(lerEnv())
if (db) log('Conectado ao Supabase.')
const saidaSeca = []

const chrome = await abrirChrome({ visivel: !!args.visivel })
let aba = await chrome.novaAba()
let falhou = false

try {
  for (const [i, b] of pendentes.entries()) {
    log(`\n[${i + 1}/${pendentes.length}] "${b.palavra}" em ${b.pais}`)
    let tentativa = 0
    while (true) {
      const coleta = db ? await iniciarColeta(db, b.palavra, b.pais) : { iniciada_em: new Date().toISOString() }
      let novos = 0
      try {
        const r = await buscar(aba, b.palavra, b.pais, {
          limite,
          pausaMin: cfg.pausaMinSeg * 1000,
          pausaMax: cfg.pausaMaxSeg * 1000,
          log,
          onLote: async rows => {
            if (args.nicho) rows.forEach(r => { r.nicho = args.nicho })
            if (db) novos += await salvarAnuncios(db, rows.map(({ nicho, ...r }) => r))
            else saidaSeca.push(...rows)
          },
        })
        let sumidos = 0
        if (db && r.completa) sumidos = await marcarSumidos(db, b.palavra, b.pais, coleta.iniciada_em)
        if (db) await terminarColeta(db, coleta.id, { status: r.completa ? 'ok' : 'limite', anuncios: r.vistos.length, novos, total_resultados: r.total_resultados || '' })
        log(`  ✔ ${r.vistos.length} anúncios (${r.motivo})${db ? `, ${novos} novos` : ''}${sumidos ? `, ${sumidos} saíram do ar` : ''}`)
        break
      } catch (e) {
        if (db && coleta.id) await terminarColeta(db, coleta.id, { status: 'erro', erro: String(e.message || e).slice(0, 500) })
        tentativa++
        log(`  ✖ Erro: ${e.message || e}`)
        if (tentativa >= 2) throw e
        log('  Tentando de novo em 60 s…')
        await aba.fechar().catch(() => {})
        await pausa(60000, 70000)
        aba = await chrome.novaAba()
      }
    }
    progresso.feitos.push(b.chave)
    salvarProgresso()
    if (i < pendentes.length - 1) await pausa(cfg.pausaEntreBuscasSeg[0] * 1000, cfg.pausaEntreBuscasSeg[1] * 1000)
  }
  if (db) {
    log('')
    if (!soBaixar) await agruparOfertas(db, cfg, { nicho: args.nicho || '', palavras, log })
    if (!args['so-coletar'] && !soBaixar) {
      await analisarPendentes(chrome, db, { cfg, players: lerJson('players.json'), checkouts: lerJson('checkouts.json'), reanalisar: !!args.reanalisar, log })
    }
    await baixarCriativos(chrome, db, { log })
  }
} catch (e) {
  falhou = true
  log(`\nParou por erro: ${e.message || e}`)
  log('Rode o mesmo comando de novo para continuar de onde parou.')
} finally {
  await aba.fechar().catch(() => {})
  chrome.fechar()
}

if (seco && saidaSeca.length) {
  mkdirSync(join(RAIZ, 'saida'), { recursive: true })
  const arq = join(RAIZ, 'saida', `coleta-${hojeSP()}-${Date.now()}.json`)
  writeFileSync(arq, JSON.stringify(saidaSeca, null, 1))
  log(`\nModo --seco: ${saidaSeca.length} anúncios salvos em ${arq}`)
}
if (!falhou) {
  rmSync(ARQ_PROGRESSO, { force: true })
  log('\nPronto. Veja as ofertas na aba Minerador do RM.')
}
process.exit(falhou ? 1 : 0)
