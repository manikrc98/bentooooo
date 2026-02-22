import { useEffect, useCallback, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { saveProfile } from '../lib/supabaseQueries.js'
import { LOAD_STATE, SAVE } from '../store/cardStore.js'
import { parseBento } from '../utils/bentoDimensions.js'
import { compressFromUrl, estimateCardMaxDimension } from '../utils/imageCompression.js'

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

      // Build state snapshot with public URLs
      const stateSnapshot = {
        sections: state.sections,
        bio: state.bio,
        gridConfig: state.gridConfig,
      }
      const finalState = Object.keys(urlMap).length > 0
        ? replaceUrls(stateSnapshot, urlMap)
        : stateSnapshot

      // Save to relational tables
      await saveProfile(profileUserId, finalState)

      // Reload state with public URLs so editor shows them
      dispatch({ type: LOAD_STATE, payload: finalState })
      dispatch({ type: SAVE })
    } catch (err) {
      console.error('Publish failed:', err)
      setSaveError(err.message || 'Publish failed')
    } finally {
      setSaving(false)
    }
  }, [state.sections, state.bio, state.gridConfig, dispatch, profileUserId, saving])

  const clearSaveError = useCallback(() => setSaveError(null), [])

  return { save, saving, saveError, clearSaveError }
}
