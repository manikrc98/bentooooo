/**
 * Extract a thumbnail (JPEG blob URL) from the first frame of a video.
 * Results are cached by video URL so the same video is never seeked twice.
 */
const thumbnailCache = new Map()

export function extractVideoThumbnail(videoUrl) {
  if (!videoUrl) return Promise.resolve(null)
  if (thumbnailCache.has(videoUrl)) {
    return Promise.resolve(thumbnailCache.get(videoUrl))
  }

  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'

    let settled = false
    function finish(result) {
      if (settled) return
      settled = true
      video.src = ''
      video.load()
      resolve(result)
    }

    video.addEventListener('loadeddata', () => {
      // Seek to a safe non-negative time so onseeked fires reliably
      video.currentTime = 0.001
    }, { once: true })

    video.addEventListener('seeked', () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = video.videoWidth || 640
        canvas.height = video.videoHeight || 360
        const ctx = canvas.getContext('2d')
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          (blob) => {
            if (blob) {
              const url = URL.createObjectURL(blob)
              thumbnailCache.set(videoUrl, url)
              finish(url)
            } else {
              finish(null)
            }
          },
          'image/jpeg',
          0.8,
        )
      } catch {
        finish(null)
      }
    }, { once: true })

    video.addEventListener('error', () => finish(null), { once: true })

    // Timeout fallback — if metadata never loads (e.g. CORS), resolve null
    const timeout = setTimeout(() => finish(null), 8000)
    video.addEventListener('seeked', () => clearTimeout(timeout), { once: true })
    video.addEventListener('error', () => clearTimeout(timeout), { once: true })

    video.src = videoUrl
  })
}
