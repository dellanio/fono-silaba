import { validMedia, type ActivityMedia } from './media.ts'

// O exemplo leva a mesma imagem da biblioteca à atividade, inclusive sem rede.
// Os quatro lápis funcionam como cartela de cores para a brincadeira.
export function colorGuide(): ActivityMedia | undefined {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 340
  const ctx = canvas.getContext('2d')
  if (!ctx || !ctx.roundRect) return
  ctx.fillStyle = '#fff5dc'
  ctx.fillRect(0, 0, 800, 340)
  const colors = [
    ['#ec6454', '#b53b45', 'Vermelho'],
    ['#f6c13d', '#b5731f', 'Amarelo'],
    ['#47ad82', '#24735f', 'Verde'],
    ['#508ed8', '#285992', 'Azul'],
  ]
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.textAlign = 'center'
  ctx.font = 'bold 28px sans-serif'
  for (const [i, [color, shade, label]] of colors.entries()) {
    ctx.save()
    ctx.translate(121 + i * 186, 0)
    ctx.fillStyle = '#293c3b'
    ctx.fillText(label, 0, 307)
    ctx.translate(0, 151)
    ctx.rotate([-0.13, 0.075, -0.07, 0.14][i])
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(-49, -50, 98, 156, 15)
    ctx.fill()
    ctx.fillStyle = shade
    ctx.beginPath()
    ctx.roundRect(-49, 67, 98, 13, 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(-41, -53)
    ctx.lineTo(-19, -112)
    ctx.quadraticCurveTo(0, -123, 19, -112)
    ctx.lineTo(41, -53)
    ctx.fill()
    ctx.lineWidth = 8
    ctx.strokeStyle = '#fff9'
    ctx.beginPath()
    ctx.moveTo(-34, -30)
    ctx.lineTo(-34, -6)
    ctx.stroke()
    ctx.fillStyle = '#253336'
    for (const x of [-17, 17]) {
      ctx.beginPath()
      ctx.ellipse(x, 8, 5, 7, 0, 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(0, 16, 11, 0.24, Math.PI - 0.24)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#253336'
    ctx.stroke()
    ctx.restore()
  }
  const media = {
    image: canvas.toDataURL('image/jpeg', 0.88),
    description:
      'Quatro lápis de cera sorridentes. Da esquerda para a direita, vermelho, amarelo, verde e azul.',
  }
  return validMedia(media) ? media : undefined
}
