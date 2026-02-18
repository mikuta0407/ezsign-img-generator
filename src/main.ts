import './style.css'

type TargetSize = '400x300' | '296x128'
type ColorMode = 'bw' | 'bwry'

type PaletteColor = [number, number, number]
type CropRect = { x: number; y: number; width: number; height: number }
type DragMode = 'create' | 'move' | 'resize' | null

const SIZE_MAP: Record<TargetSize, { width: number; height: number }> = {
  '400x300': { width: 400, height: 300 },
  '296x128': { width: 296, height: 128 },
}

const PALETTES: Record<ColorMode, PaletteColor[]> = {
  bw: [
    [255, 255, 255],
    [0, 0, 0],
  ],
  bwry: [
    [255, 255, 255],
    [0, 0, 0],
    [255, 0, 0],
    [255, 255, 0],
  ],
}

const app = document.querySelector<HTMLDivElement>('#app')

if (!app) {
  throw new Error('App root not found')
}

app.innerHTML = `
  <main class="container">
    <h1>ezsign-img-generator</h1>

    <section class="panel controls">
      <div class="field">
        <label for="fileInput">画像ファイル</label>
        <input id="fileInput" type="file" accept="image/png,image/jpeg,image/webp" />
      </div>

      <fieldset class="field">
        <legend>出力サイズ</legend>
        <label><input type="radio" name="targetSize" value="400x300" checked /> 400x300</label>
        <label><input type="radio" name="targetSize" value="296x128" /> 296x128</label>
      </fieldset>

      <fieldset class="field">
        <legend>カラーモード</legend>
        <label><input type="radio" name="colorMode" value="bw" checked /> 2色（白黒）</label>
        <label><input type="radio" name="colorMode" value="bwry" /> 4色（白黒赤黄）</label>
      </fieldset>

      <div class="field inline">
        <label><input id="cropEnabled" type="checkbox" /> トリミングを有効化</label>
      </div>

      <fieldset id="cropFields" class="field crop-fields" disabled>
        <legend>トリミング範囲（px）</legend>
        <label>X <input id="cropX" type="number" min="0" step="1" /></label>
        <label>Y <input id="cropY" type="number" min="0" step="1" /></label>
        <label>W <input id="cropW" type="number" min="1" step="1" /></label>
        <label>H <input id="cropH" type="number" min="1" step="1" /></label>
      </fieldset>

      <div class="actions">
        <button id="convertButton" type="button">変換</button>
        <button id="downloadButton" type="button" disabled>PNGを保存</button>
      </div>

      <p id="errorMessage" class="error" aria-live="polite"></p>
    </section>

    <section class="panel preview-grid">
      <div>
        <h2>入力</h2>
        <canvas id="sourceCanvas"></canvas>
      </div>
      <div>
        <h2>出力</h2>
        <canvas id="resultCanvas"></canvas>
        <p class="hint">スマートフォンでは下の画像を長押しで保存できます</p>
        <img id="resultImage" alt="変換結果画像" />
      </div>
    </section>
  </main>
`

const fileInput = document.querySelector<HTMLInputElement>('#fileInput')
const cropEnabled = document.querySelector<HTMLInputElement>('#cropEnabled')
const cropFields = document.querySelector<HTMLFieldSetElement>('#cropFields')
const cropXInput = document.querySelector<HTMLInputElement>('#cropX')
const cropYInput = document.querySelector<HTMLInputElement>('#cropY')
const cropWInput = document.querySelector<HTMLInputElement>('#cropW')
const cropHInput = document.querySelector<HTMLInputElement>('#cropH')
const convertButton = document.querySelector<HTMLButtonElement>('#convertButton')
const downloadButton = document.querySelector<HTMLButtonElement>('#downloadButton')
const errorMessage = document.querySelector<HTMLParagraphElement>('#errorMessage')
const sourceCanvas = document.querySelector<HTMLCanvasElement>('#sourceCanvas')
const resultCanvas = document.querySelector<HTMLCanvasElement>('#resultCanvas')
const resultImage = document.querySelector<HTMLImageElement>('#resultImage')

if (
  !fileInput ||
  !cropEnabled ||
  !cropFields ||
  !cropXInput ||
  !cropYInput ||
  !cropWInput ||
  !cropHInput ||
  !convertButton ||
  !downloadButton ||
  !errorMessage ||
  !sourceCanvas ||
  !resultCanvas ||
  !resultImage
) {
  throw new Error('Required UI elements are missing')
}

const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
const resultCtx = resultCanvas.getContext('2d', { willReadFrequently: true })

if (!sourceCtx || !resultCtx) {
  throw new Error('Canvas 2D context not available')
}

sourceCtx.imageSmoothingEnabled = true
sourceCtx.imageSmoothingQuality = 'high'
resultCtx.imageSmoothingEnabled = true
resultCtx.imageSmoothingQuality = 'high'

let sourceImage: HTMLImageElement | null = null
let resultReady = false
let cropRect: CropRect | null = null
let dragMode: DragMode = null
let dragAnchor: { x: number; y: number } | null = null
let dragOffset: { x: number; y: number } | null = null

const getSelectedTargetSize = (): TargetSize => {
  const selected = document.querySelector<HTMLInputElement>('input[name="targetSize"]:checked')
  return (selected?.value as TargetSize) ?? '400x300'
}

const getSelectedColorMode = (): ColorMode => {
  const selected = document.querySelector<HTMLInputElement>('input[name="colorMode"]:checked')
  return (selected?.value as ColorMode) ?? 'bw'
}

const showError = (message: string): void => {
  errorMessage.textContent = message
}

const clearError = (): void => {
  errorMessage.textContent = ''
}

const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value))
}

const fitRectToAspect = (
  imageWidth: number,
  imageHeight: number,
  targetWidth: number,
  targetHeight: number,
): CropRect => {
  const targetAspect = targetWidth / targetHeight
  const imageAspect = imageWidth / imageHeight

  if (imageAspect > targetAspect) {
    const cropHeight = imageHeight
    const cropWidth = Math.round(cropHeight * targetAspect)
    const cropX = Math.round((imageWidth - cropWidth) / 2)
    return { x: cropX, y: 0, width: cropWidth, height: cropHeight }
  }

  const cropWidth = imageWidth
  const cropHeight = Math.round(cropWidth / targetAspect)
  const cropY = Math.round((imageHeight - cropHeight) / 2)
  return { x: 0, y: cropY, width: cropWidth, height: cropHeight }
}

const getTargetAspect = (): number => {
  const size = SIZE_MAP[getSelectedTargetSize()]
  return size.width / size.height
}

const clampCropRect = (raw: CropRect): CropRect => {
  if (!sourceImage) {
    return raw
  }

  const maxX = Math.max(0, sourceImage.naturalWidth - 1)
  const maxY = Math.max(0, sourceImage.naturalHeight - 1)
  const x = clamp(Math.round(raw.x), 0, maxX)
  const y = clamp(Math.round(raw.y), 0, maxY)

  const maxWidth = Math.max(1, sourceImage.naturalWidth - x)
  const maxHeight = Math.max(1, sourceImage.naturalHeight - y)
  const width = clamp(Math.round(raw.width), 1, maxWidth)
  const height = clamp(Math.round(raw.height), 1, maxHeight)

  return { x, y, width, height }
}

const syncInputsFromCropRect = () => {
  if (!cropRect) {
    return
  }
  cropXInput.value = String(cropRect.x)
  cropYInput.value = String(cropRect.y)
  cropWInput.value = String(cropRect.width)
  cropHInput.value = String(cropRect.height)
}

const setCropRect = (next: CropRect) => {
  cropRect = clampCropRect(next)
  syncInputsFromCropRect()
}

const syncCropDefaults = () => {
  if (!sourceImage) {
    return
  }
  const size = SIZE_MAP[getSelectedTargetSize()]
  const rect = fitRectToAspect(sourceImage.naturalWidth, sourceImage.naturalHeight, size.width, size.height)
  setCropRect(rect)
}

const drawCropOverlay = () => {
  if (!sourceImage || !cropEnabled.checked || !cropRect) {
    return
  }

  const scaleX = sourceCanvas.width / sourceImage.naturalWidth
  const scaleY = sourceCanvas.height / sourceImage.naturalHeight
  const canvasX = Math.round(cropRect.x * scaleX)
  const canvasY = Math.round(cropRect.y * scaleY)
  const canvasWidth = Math.max(1, Math.round(cropRect.width * scaleX))
  const canvasHeight = Math.max(1, Math.round(cropRect.height * scaleY))

  sourceCtx.save()
  sourceCtx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  sourceCtx.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height)
  sourceCtx.drawImage(
    sourceImage,
    cropRect.x,
    cropRect.y,
    cropRect.width,
    cropRect.height,
    canvasX,
    canvasY,
    canvasWidth,
    canvasHeight,
  )
  sourceCtx.strokeStyle = '#2563eb'
  sourceCtx.lineWidth = 2
  sourceCtx.strokeRect(canvasX, canvasY, canvasWidth, canvasHeight)

  const handleSize = 10
  sourceCtx.fillStyle = '#2563eb'
  sourceCtx.fillRect(canvasX + canvasWidth - handleSize, canvasY + canvasHeight - handleSize, handleSize, handleSize)
  sourceCtx.restore()
}

const drawSourcePreview = () => {
  if (!sourceImage) {
    sourceCanvas.width = 1
    sourceCanvas.height = 1
    sourceCtx.clearRect(0, 0, 1, 1)
    return
  }

  const maxPreviewWidth = 500
  const scale = Math.min(1, maxPreviewWidth / sourceImage.naturalWidth)
  sourceCanvas.width = Math.max(1, Math.round(sourceImage.naturalWidth * scale))
  sourceCanvas.height = Math.max(1, Math.round(sourceImage.naturalHeight * scale))
  sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height)
  sourceCtx.drawImage(sourceImage, 0, 0, sourceCanvas.width, sourceCanvas.height)
  drawCropOverlay()
}

const getCropRect = () => {
  return cropRect
}

const pointInRect = (x: number, y: number, rect: CropRect): boolean => {
  return x >= rect.x && y >= rect.y && x <= rect.x + rect.width && y <= rect.y + rect.height
}

const pointInResizeHandle = (x: number, y: number, rect: CropRect): boolean => {
  if (!sourceImage) {
    return false
  }

  const scaleX = sourceCanvas.width / sourceImage.naturalWidth
  const scaleY = sourceCanvas.height / sourceImage.naturalHeight
  const handlePx = 12
  const handleW = Math.max(4, Math.round(handlePx / Math.max(scaleX, 0.0001)))
  const handleH = Math.max(4, Math.round(handlePx / Math.max(scaleY, 0.0001)))

  const minX = rect.x + rect.width - handleW
  const minY = rect.y + rect.height - handleH
  return x >= minX && y >= minY && x <= rect.x + rect.width && y <= rect.y + rect.height
}

const getCanvasPointInImage = (event: PointerEvent): { x: number; y: number } | null => {
  if (!sourceImage) {
    return null
  }

  const bounds = sourceCanvas.getBoundingClientRect()
  if (bounds.width <= 0 || bounds.height <= 0) {
    return null
  }

  const canvasX = ((event.clientX - bounds.left) * sourceCanvas.width) / bounds.width
  const canvasY = ((event.clientY - bounds.top) * sourceCanvas.height) / bounds.height

  const imageX = clamp(Math.round((canvasX / sourceCanvas.width) * sourceImage.naturalWidth), 0, sourceImage.naturalWidth)
  const imageY = clamp(
    Math.round((canvasY / sourceCanvas.height) * sourceImage.naturalHeight),
    0,
    sourceImage.naturalHeight,
  )

  return { x: imageX, y: imageY }
}

const createAspectRectFromDrag = (anchor: { x: number; y: number }, point: { x: number; y: number }): CropRect | null => {
  if (!sourceImage) {
    return null
  }

  const imageWidth = sourceImage.naturalWidth
  const imageHeight = sourceImage.naturalHeight
  const aspect = getTargetAspect()

  const dx = point.x - anchor.x
  const dy = point.y - anchor.y

  const signX = dx >= 0 ? 1 : -1
  const signY = dy >= 0 ? 1 : -1

  const absDx = Math.abs(dx)
  const absDy = Math.abs(dy)

  const maxWidth = signX > 0 ? imageWidth - anchor.x : anchor.x
  const maxHeight = signY > 0 ? imageHeight - anchor.y : anchor.y

  let width: number
  let height: number

  if (absDx / aspect <= absDy) {
    width = Math.min(absDx, maxWidth, maxHeight * aspect)
    height = width / aspect
  } else {
    height = Math.min(absDy, maxHeight, maxWidth / aspect)
    width = height * aspect
  }

  width = Math.max(1, Math.round(width))
  height = Math.max(1, Math.round(height))

  const x = signX > 0 ? anchor.x : anchor.x - width
  const y = signY > 0 ? anchor.y : anchor.y - height

  return clampCropRect({ x, y, width, height })
}

const resizeAspectRectFromTopLeft = (rect: CropRect, point: { x: number; y: number }): CropRect | null => {
  if (!sourceImage) {
    return null
  }

  const aspect = getTargetAspect()
  const maxWidth = sourceImage.naturalWidth - rect.x
  const maxHeight = sourceImage.naturalHeight - rect.y

  const rawWidth = Math.max(1, point.x - rect.x)
  const rawHeight = Math.max(1, point.y - rect.y)

  let width = rawWidth
  let height = rawHeight

  if (rawWidth / aspect <= rawHeight) {
    width = rawWidth
    height = width / aspect
  } else {
    height = rawHeight
    width = height * aspect
  }

  width = Math.min(width, maxWidth, maxHeight * aspect)
  height = width / aspect

  if (height > maxHeight) {
    height = maxHeight
    width = height * aspect
  }

  return clampCropRect({
    x: rect.x,
    y: rect.y,
    width: Math.max(1, Math.round(width)),
    height: Math.max(1, Math.round(height)),
  })
}

const syncCropFromInputs = () => {
  if (!sourceImage) {
    return
  }

  const rawX = Number(cropXInput.value)
  const rawY = Number(cropYInput.value)
  const rawW = Number(cropWInput.value)
  const rawH = Number(cropHInput.value)

  const next: CropRect = {
    x: Number.isFinite(rawX) ? rawX : 0,
    y: Number.isFinite(rawY) ? rawY : 0,
    width: Number.isFinite(rawW) ? rawW : sourceImage.naturalWidth,
    height: Number.isFinite(rawH) ? rawH : sourceImage.naturalHeight,
  }

  setCropRect(next)
  drawSourcePreview()
}

const closestPaletteColor = (r: number, g: number, b: number, palette: PaletteColor[]): PaletteColor => {
  let best = palette[0]
  let bestDist = Number.POSITIVE_INFINITY

  for (const color of palette) {
    const dr = r - color[0]
    const dg = g - color[1]
    const db = b - color[2]
    const dist = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db
    if (dist < bestDist) {
      bestDist = dist
      best = color
    }
  }

  return best
}

const applyAtkinsonDithering = (imageData: ImageData, palette: PaletteColor[]): ImageData => {
  const { data, width, height } = imageData
  const channels = 4
  const pixelCount = width * height
  const work = new Float32Array(pixelCount * 3)

  for (let i = 0; i < pixelCount; i += 1) {
    const src = i * channels
    const dst = i * 3
    work[dst] = data[src]
    work[dst + 1] = data[src + 1]
    work[dst + 2] = data[src + 2]
  }

  const addError = (x: number, y: number, er: number, eg: number, eb: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return
    }
    const index = (y * width + x) * 3
    work[index] += er
    work[index + 1] += eg
    work[index + 2] += eb
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixelIndex = y * width + x
      const workIndex = pixelIndex * 3
      const outIndex = pixelIndex * channels

      const oldR = clamp(work[workIndex], 0, 255)
      const oldG = clamp(work[workIndex + 1], 0, 255)
      const oldB = clamp(work[workIndex + 2], 0, 255)

      const mapped = closestPaletteColor(oldR, oldG, oldB, palette)
      data[outIndex] = mapped[0]
      data[outIndex + 1] = mapped[1]
      data[outIndex + 2] = mapped[2]
      data[outIndex + 3] = 255

      const errR = (oldR - mapped[0]) / 8
      const errG = (oldG - mapped[1]) / 8
      const errB = (oldB - mapped[2]) / 8

      addError(x + 1, y, errR, errG, errB)
      addError(x + 2, y, errR, errG, errB)
      addError(x - 1, y + 1, errR, errG, errB)
      addError(x, y + 1, errR, errG, errB)
      addError(x + 1, y + 1, errR, errG, errB)
      addError(x, y + 2, errR, errG, errB)
    }
  }

  return imageData
}

const renderOutput = () => {
  if (!sourceImage) {
    showError('画像を選択してください')
    return
  }

  clearError()

  const size = SIZE_MAP[getSelectedTargetSize()]
  const colorMode = getSelectedColorMode()
  const palette = PALETTES[colorMode]

  resultCanvas.width = size.width
  resultCanvas.height = size.height
  resultCtx.clearRect(0, 0, size.width, size.height)

  if (cropEnabled.checked) {
    const rect = getCropRect()
    if (!rect) {
      showError('トリミング範囲を取得できませんでした')
      return
    }
    resultCtx.drawImage(sourceImage, rect.x, rect.y, rect.width, rect.height, 0, 0, size.width, size.height)
  } else {
    const cover = fitRectToAspect(sourceImage.naturalWidth, sourceImage.naturalHeight, size.width, size.height)
    resultCtx.drawImage(
      sourceImage,
      cover.x,
      cover.y,
      cover.width,
      cover.height,
      0,
      0,
      size.width,
      size.height,
    )
  }

  const imageData = resultCtx.getImageData(0, 0, size.width, size.height)
  const dithered = applyAtkinsonDithering(imageData, palette)
  resultCtx.putImageData(dithered, 0, 0)

  const pngDataUrl = resultCanvas.toDataURL('image/png')
  resultImage.src = pngDataUrl
  resultImage.classList.add('ready')

  resultReady = true
  downloadButton.disabled = false
}

const loadImageFromFile = async (file: File): Promise<HTMLImageElement> => {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]
  resultReady = false
  downloadButton.disabled = true
  resultImage.src = ''
  resultImage.classList.remove('ready')

  if (!file) {
    sourceImage = null
    drawSourcePreview()
    showError('画像を選択してください')
    return
  }

  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    sourceImage = null
    drawSourcePreview()
    showError('対応形式は PNG / JPEG / WebP です')
    return
  }

  try {
    sourceImage = await loadImageFromFile(file)
    clearError()
    cropRect = null
    drawSourcePreview()
    syncCropDefaults()
    drawSourcePreview()
  } catch {
    sourceImage = null
    cropRect = null
    drawSourcePreview()
    showError('画像の読み込みに失敗しました')
  }
})

cropEnabled.addEventListener('change', () => {
  cropFields.disabled = !cropEnabled.checked
  if (cropEnabled.checked) {
    syncCropDefaults()
  }
  drawSourcePreview()
})

document.querySelectorAll<HTMLInputElement>('input[name="targetSize"]').forEach((item) => {
  item.addEventListener('change', () => {
    if (cropEnabled.checked) {
      syncCropDefaults()
    }
    drawSourcePreview()
  })
})

for (const input of [cropXInput, cropYInput, cropWInput, cropHInput]) {
  input.addEventListener('change', syncCropFromInputs)
}

sourceCanvas.addEventListener('pointerdown', (event) => {
  if (!sourceImage || !cropEnabled.checked) {
    return
  }

  const point = getCanvasPointInImage(event)
  if (!point) {
    return
  }

  if (cropRect && pointInResizeHandle(point.x, point.y, cropRect)) {
    dragMode = 'resize'
    dragOffset = null
    dragAnchor = null
  } else if (cropRect && pointInRect(point.x, point.y, cropRect)) {
    dragMode = 'move'
    dragOffset = {
      x: point.x - cropRect.x,
      y: point.y - cropRect.y,
    }
    dragAnchor = null
  } else {
    dragMode = 'create'
    dragAnchor = point
    dragOffset = null
    const start = createAspectRectFromDrag(point, point)
    if (start) {
      setCropRect(start)
      drawSourcePreview()
    }
  }

  sourceCanvas.setPointerCapture(event.pointerId)
})

sourceCanvas.addEventListener('pointermove', (event) => {
  if (!sourceImage || !cropEnabled.checked || !dragMode) {
    return
  }

  const point = getCanvasPointInImage(event)
  if (!point) {
    return
  }

  if (dragMode === 'move' && cropRect && dragOffset) {
    const nextX = clamp(point.x - dragOffset.x, 0, sourceImage.naturalWidth - cropRect.width)
    const nextY = clamp(point.y - dragOffset.y, 0, sourceImage.naturalHeight - cropRect.height)
    setCropRect({ ...cropRect, x: nextX, y: nextY })
    drawSourcePreview()
    return
  }

  if (dragMode === 'resize' && cropRect) {
    const next = resizeAspectRectFromTopLeft(cropRect, point)
    if (next) {
      setCropRect(next)
      drawSourcePreview()
    }
    return
  }

  if (dragMode === 'create' && dragAnchor) {
    const next = createAspectRectFromDrag(dragAnchor, point)
    if (next) {
      setCropRect(next)
      drawSourcePreview()
    }
  }
})

const endCropDrag = () => {
  dragMode = null
  dragAnchor = null
  dragOffset = null
}

sourceCanvas.addEventListener('pointerup', endCropDrag)
sourceCanvas.addEventListener('pointercancel', endCropDrag)
sourceCanvas.addEventListener('pointerleave', (event) => {
  if (!sourceCanvas.hasPointerCapture(event.pointerId)) {
    endCropDrag()
  }
})

convertButton.addEventListener('click', () => {
  try {
    renderOutput()
  } catch {
    showError('変換中にエラーが発生しました')
  }
})

downloadButton.addEventListener('click', () => {
  if (!resultReady) {
    showError('先に画像を変換してください')
    return
  }

  const target = getSelectedTargetSize()
  const mode = getSelectedColorMode()
  const link = document.createElement('a')
  link.href = resultImage.src || resultCanvas.toDataURL('image/png')
  link.download = `ezsign-${target}-${mode}.png`
  link.click()
})
