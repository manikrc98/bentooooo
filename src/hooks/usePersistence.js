import { useEffect, useCallback, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { saveProfile, updateCardThumbnail } from '../lib/supabaseQueries.js'
import { LOAD_STATE, SAVE } from '../store/cardStore.js'
import { parseBento } from '../utils/bentoDimensions.js'
import { compressFromUrl, estimateCardMaxDimension } from '../utils/imageCompression.js'
import { extractFrameAsBlob } from '../utils/videoThumbnail.js'

/** Collect all blob URLs from state (cards + bio avatar) */
function collectBlobUrls(state) {
  const urls = []

  for (const section of state.sections || []) {
    for (const card of section.cards || []) {
      const imgUrl = card.content?.imageUrl
      if (imgUrl && imgUrl.startsWith('blob:')) urls.push(imgUrl)
      const vidUrl = card.content?.videoUrl
      if (vidUrl && vidUrl.startsWith('blob:')) urls.push(vidUrl)
    }
  }

  if (state.bio?.avatar?.startsWith('blob:')) {
    urls.push(state.bio.avatar)
  }

  return urls
}

/** Upload a blob URL to Supabase Storage and return the public URL */
async function uploadBlob(blobUrl, userId) {
  const res = await fetch(blobUrl)
  const blob = await res.blob()
  const ext = blob.type.split('/')[1]?.split(';')[0] || 'bin'
  const isVideo = blob.type.startsWith('video/')
  const folder = isVideo ? 'videos' : 'images'
  const prefix = isVideo ? 'vid' : 'img'
  const fileName = `${userId}/${folder}/${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`

  const { error } = await supabase.storage
    .from('bento-assets')
    .upload(fileName, blob, { contentType: blob.type, upsert: false })

  if (error) throw error

  const { data: urlData } = supabase.storage
    .from('bento-assets')
    .getPublicUrl(fileName)

  return urlData.publicUrl
}

/** Upload a JPEG thumbnail Blob to Supabase Storage and return the public URL */
async function uploadThumbnailBlob(blob, userId) {
  const fileName = `${userId}/thumbnails/thumb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`

  const { error } = await supabase.storage
    .from('bento-assets')
    .upload(fileName, blob, { contentType: 'image/jpeg', upsert: false })

  if (error) throw error

  const { data: urlData } = supabase.storage
    .from('bento-assets')
    .getPublicUrl(fileName)

  return urlData.publicUrl
}

/** Replace blob URLs in config with Supabase public URLs */
function replaceUrls(config, urlMap) {
  const json = JSON.stringify(config)
  let result = json
  for (const [blobUrl, publicUrl] of Object.entries(urlMap)) {
    result = result.replaceAll(blobUrl, publicUrl)
  }
  return JSON.parse(result)
}

export function usePersistence(state, dispatch, profileData, profileUserId) {
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [backfilling, setBackfilling] = useState(false)

  // Load saved state from profileData on first mount
  useEffect(() => {
    if (profileData) {
      dispatch({ type: LOAD_STATE, payload: profileData })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = useCallback(async () => {
    if (!profileUserId || saving) return

    setSaving(true)
    setSaveError(null)

    try {
      // Extract thumbnails from new video blob cards before anything else.
      // The blob URLs are still valid here and frame extraction is cheap.
      const thumbnailBlobMap = {} // cardId -> Blob
      for (const section of state.sections || []) {
        for (const card of section.cards || []) {
          if (
            card.content.type === 'video' &&
            card.content.videoUrl?.startsWith('blob:')
          ) {
            const blob = await extractFrameAsBlob(card.content.videoUrl)
            if (blob) thumbnailBlobMap[card.id] = blob
          }
        }
      }

      // Compress any uncompressed image blobs before uploading.
      // Videos can't be re-encoded client-side — just skip them.
      // On failure, fall back to the original blob.
      const compressionMap = {} // originalBlobUrl -> compressedBlobUrl
      for (const section of state.sections || []) {
        for (const card of section.cards || []) {
          if (
            card.content.type === 'image' &&
            card.content.imageUrl?.startsWith('blob:') &&
            !card.content.isCompressed
          ) {
            try {
              const { cols, rows } = parseBento(card.bento)
              const maxDim = estimateCardMaxDimension(cols, rows, state.gridConfig)
              const compressed = await compressFromUrl(card.content.imageUrl, maxDim)
              if (compressed) compressionMap[card.content.imageUrl] = compressed
            } catch {
              // Upload original if compression fails
            }
          }
        }
      }

      // Collect blob URLs and upload to Supabase Storage
      // Use compressed version when available, otherwise upload original
      const blobUrls = collectBlobUrls(state)
      const urlMap = {}
      for (const url of blobUrls) {
        urlMap[url] = await uploadBlob(compressionMap[url] ?? url, profileUserId)
      }

      // Upload thumbnail blobs for new video cards
      const thumbnailPublicUrls = {} // cardId -> publicUrl
      for (const [cardId, blob] of Object.entries(thumbnailBlobMap)) {
        try {
          thumbnailPublicUrls[cardId] = await uploadThumbnailBlob(blob, profileUserId)
        } catch (err) {
          // Don't fail the whole publish if a thumbnail upload fails
          console.warn('Thumbnail upload failed for card', cardId, err)
        }
      }

      // Build state snapshot with public URLs
      const stateSnapshot = {
        sections: state.sections,
        bio: state.bio,
        gridConfig: state.gridConfig,
      }
      const finalState = Object.keys(urlMap).length > 0
        ? replaceUrls(stateSnapshot, urlMap)
        : stateSnapshot

      // Inject thumbnail URLs into the DB-bound snapshot (not into Redux state)
      const hasThumbnails = Object.keys(thumbnailPublicUrls).length > 0
      const finalStateForDB = hasThumbnails
        ? {
            ...finalState,
            sections: finalState.sections.map(section => ({
              ...section,
              cards: section.cards.map(card => ({
                ...card,
                content: thumbnailPublicUrls[card.id]
                  ? { ...card.content, thumbnailUrl: thumbnailPublicUrls[card.id] }
                  : card.content,
              })),
            })),
          }
        : finalState

      // Save to relational tables (includes thumbnail_url for new video cards)
      await saveProfile(profileUserId, finalStateForDB)

      // Reload state with public URLs so editor shows them.
      // Thumbnail URLs are DB-only and not loaded into Redux state this session.
      dispatch({ type: LOAD_STATE, payload: finalState })
      dispatch({ type: SAVE })
    } catch (err) {
      console.error('Publish failed:', err)
      setSaveError(err.message || 'Publish failed')
    } finally {
      setSaving(false)
    }
  }, [state.sections, state.bio, state.gridConfig, dispatch, profileUserId, saving])

  /**
   * One-time backfill: generate and upload thumbnails for existing video cards
   * that were published before thumbnail support was added (no thumbnailUrl yet).
   */
  const backfillThumbnails = useCallback(async () => {
    if (!profileUserId || backfilling) return
    setBackfilling(true)

    try {
      const videoCards = []
      for (const section of state.sections || []) {
        for (const card of section.cards || []) {
          if (
            card.content.type === 'video' &&
            card.content.videoUrl &&
            !card.content.thumbnailUrl
          ) {
            videoCards.push(card)
          }
        }
      }

      for (const card of videoCards) {
        try {
          const blob = await extractFrameAsBlob(card.content.videoUrl)
          if (!blob) continue
          const thumbUrl = await uploadThumbnailBlob(blob, profileUserId)
          if (thumbUrl) await updateCardThumbnail(card.id, thumbUrl)
        } catch (err) {
          console.error('Backfill failed for card', card.id, err)
        }
      }
    } finally {
      setBackfilling(false)
    }
  }, [state.sections, profileUserId, backfilling])

  const clearSaveError = useCallback(() => setSaveError(null), [])

  return { save, saving, saveError, clearSaveError, backfillThumbnails, backfilling }
}
