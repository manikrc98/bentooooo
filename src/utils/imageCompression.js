/**
 * Compress an image file: resize to at most maxDimension on the longest side,
 * convert to WebP at 85% quality. Returns a Blob. Videos pass through unchanged.
 *
 * @param {File|Blob} file
 * @param {number} [maxDimension=1200]
 * @returns {Promise<Blob>}
 */
export async function compressImage(file, maxDimension = 1200) {
  if (!file.type.startsWith('image/')) return file

  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      let { width, height } = img

      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height)
        width = Math.round(width * ratio)
        height = Math.round(height * ratio)
      }

      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height

      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0, width, height)

      canvas.toBlob(
        (blob) => resolve(blob || file),
        'image/webp',
        0.85,
      )
    }
    img.onerror = () => resolve(file)
    img.src = URL.createObjectURL(file)
  })
}

/**
 * Compress an image from an existing URL (blob: or https://).
 * Returns a new blob URL for the compressed image, or null on failure.
 *
 * @param {string} url
 * @param {number} [maxDimension=1200]
 * @returns {Promise<string|null>}
 */
export function compressFromUrl(url, maxDimension = 1200) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = () => {
      try {
        let { width, height } = img

        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height

        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, width, height)

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(URL.createObjectURL(blob))
            } else {
              resolve(null)
            }
          },
          'image/webp',
          0.85,
        )
      } catch {
        // Canvas may be tainted for cross-origin images without CORS headers
        resolve(null)
      }
    }

    img.onerror = () => resolve(null)
    img.src = url
  })
}

/**
 * Estimate the pixel dimension (longest side) a bento card will render at,
 * accounting for the grid layout and device pixel ratio (capped at 2×).
 *
 * Uses max-w-4xl (896 px) as the canonical container width.
 *
 * @param {number} cardCols  – bento column span
 * @param {number} cardRows  – bento row span
 * @param {{ columns?: number, cellGap?: number }} gridConfig
 * @returns {number}
 */
export function estimateCardMaxDimension(cardCols, cardRows, gridConfig) {
  const containerWidth = 896 // max-w-4xl
  const { columns = 4, cellGap = 8 } = gridConfig

  const cellWidth = (containerWidth - cellGap * (columns - 1)) / columns
  const cardWidth = cellWidth * cardCols + cellGap * (cardCols - 1)
  const cardHeight = cellWidth * cardRows + cellGap * (cardRows - 1) // aspect ratio = 1

  const dpr = Math.min(window.devicePixelRatio || 1, 2) // cap at 2× for retina
  return Math.round(Math.max(cardWidth, cardHeight) * dpr)
}
