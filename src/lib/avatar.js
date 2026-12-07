// Foto de perfil: recorta o centro em quadrado e reduz para 160 px (JPEG ~10–20 KB),
// pequena o bastante para morar no banco e aparecer no menu sem atraso.
export const AVATAR_PX = 160
export const AVATAR_MAX_FILE = 8 * 1024 * 1024

export function squareCrop(w, h) {
  const side = Math.min(w, h)
  return { sx: Math.round((w - side) / 2), sy: Math.round((h - side) / 2), side }
}

export function resizeAvatar(file, px = AVATAR_PX) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return reject(new Error('Escolha uma imagem JPG, PNG ou WebP.'))
    if (file.size > AVATAR_MAX_FILE) return reject(new Error('A imagem passa de 8 MB. Escolha uma menor.'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const { sx, sy, side } = squareCrop(img.naturalWidth, img.naturalHeight)
        const canvas = document.createElement('canvas')
        canvas.width = px; canvas.height = px
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, px, px)
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, sx, sy, side, side, 0, 0, px, px)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      } catch (e) { reject(e) } finally { URL.revokeObjectURL(url) }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')) }
    img.src = url
  })
}
