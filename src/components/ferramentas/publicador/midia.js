// Prepares a file chosen in the browser: reads size/duration, converts images
// to JPEG when needed (Instagram only takes JPEG) and computes the SHA-256
// used to warn about repeated media. Nothing leaves the browser here.

const MAX_LADO = 1440 // Instagram shows up to 1440 px wide

function carregarImagem(url) {
  return new Promise((ok, falha) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => falha(new Error('Não deu para abrir a imagem (formato não suportado pelo navegador).'))
    img.src = url
  })
}

function dadosVideo(url) {
  return new Promise(ok => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => ok({ largura: v.videoWidth || null, altura: v.videoHeight || null, duracao: Number.isFinite(v.duration) ? v.duration : null })
    v.onerror = () => ok({ largura: null, altura: null, duracao: null })
    v.src = url
  })
}

async function sha256(blob) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
  } catch { return '' }
}

// → { nome, blob, mime, tamanho, largura, altura, duracao, hash, previa, convertida }
export async function prepararArquivo(file) {
  const previaOriginal = URL.createObjectURL(file)
  const mime = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : /\.mp4$/i.test(file.name) ? 'video/mp4' : '')
  if (mime.startsWith('video/')) {
    const d = await dadosVideo(previaOriginal)
    return { nome: file.name, blob: file, mime, tamanho: file.size, ...d, hash: await sha256(file), previa: previaOriginal, convertida: false }
  }
  if (!mime.startsWith('image/')) {
    return { nome: file.name, blob: file, mime, tamanho: file.size, largura: null, altura: null, duracao: null, hash: '', previa: previaOriginal, convertida: false }
  }
  const img = await carregarImagem(previaOriginal)
  const w = img.naturalWidth, h = img.naturalHeight
  const precisa = mime !== 'image/jpeg' || w > MAX_LADO || file.size > 8 * 1048576
  if (!precisa) {
    return { nome: file.name, blob: file, mime, tamanho: file.size, largura: w, altura: h, duracao: null, hash: await sha256(file), previa: previaOriginal, convertida: false }
  }
  const esc = Math.min(1, MAX_LADO / w)
  const cw = Math.round(w * esc), ch = Math.round(h * esc)
  const canvas = document.createElement('canvas')
  canvas.width = cw; canvas.height = ch
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff' // transparent PNG → white background (JPEG has no alpha)
  ctx.fillRect(0, 0, cw, ch)
  ctx.drawImage(img, 0, 0, cw, ch)
  let q = 0.92, blob
  do {
    blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', q))
    q -= 0.08
  } while (blob && blob.size > 8 * 1048576 && q > 0.5)
  const nome = file.name.replace(/\.[^.]+$/, '') + '.jpg'
  URL.revokeObjectURL(previaOriginal)
  return { nome, nomeOriginal: file.name, blob, mime: 'image/jpeg', tamanho: blob.size, largura: cw, altura: ch, duracao: null, hash: await sha256(blob), previa: URL.createObjectURL(blob), convertida: true }
}
