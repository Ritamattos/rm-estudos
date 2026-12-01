// Fits the translated text in the original text's box: wraps lines and
// shrinks the font (down to 70% of the original size) until it fits.
// Units: PDF points. Uses the real font metrics (fontkit), the same ones
// pdf-lib uses when writing the PDF.
import { larguraTexto, metricas } from './fontes'

export const MIN_FRACAO = 0.7

function quebrar(f, texto, tamanho, largura) {
  const linhas = []
  for (const paragrafo of String(texto).split(/\n/)) {
    const palavras = paragrafo.split(/\s+/).filter(Boolean)
    if (!palavras.length) { linhas.push(''); continue }
    let atual = palavras[0]
    for (let i = 1; i < palavras.length; i++) {
      const teste = `${atual} ${palavras[i]}`
      if (larguraTexto(f, teste, tamanho) <= largura) atual = teste
      else { linhas.push(atual); atual = palavras[i] }
    }
    linhas.push(atual)
  }
  return linhas
}

// bloco: { traducao, w, h, tamanho, tamanhoUser, entrelinha, alinhamento }
// → { linhas: [{ texto, largura }], tamanho, alturaLinha, alturaTotal, cabe, ascent }
export function ajustar(f, texto, { largura, altura, tamanho, tamanhoUser = null, entrelinha = 1.2, maxLinhas = null }) {
  const { ascent } = metricas(f)
  const larguraUtil = Math.max(4, largura)
  const tentar = s => {
    const linhas = quebrar(f, texto, s, larguraUtil).map(t => ({ texto: t, largura: larguraTexto(f, t, s) }))
    const alturaLinha = s * entrelinha
    const alturaTotal = linhas.length ? (linhas.length - 1) * alturaLinha + s : 0
    const maiorLinha = Math.max(0, ...linhas.map(l => l.largura))
    const cabe = maiorLinha <= larguraUtil * 1.02 && alturaTotal <= altura * 1.1 && (!maxLinhas || linhas.length <= maxLinhas)
    return { linhas, tamanho: s, alturaLinha, alturaTotal, cabe, ascent }
  }
  if (tamanhoUser) return tentar(tamanhoUser)
  const min = tamanho * MIN_FRACAO
  for (let s = tamanho; s >= min - 0.001; s -= Math.max(0.25, tamanho * 0.03)) {
    const r = tentar(s)
    if (r.cabe) return r
  }
  return tentar(min) // still too long at 70%: grows around the original center
}
