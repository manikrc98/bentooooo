import { supabase } from './supabase.js'

// ── LOAD ──────────────────────────────────────────────────────────────────────

export async function loadProfileByUsername(username) {
  // 1. Get profile
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, username, display_name, grid_columns, grid_cell_gap, grid_aspect_ratio')
    .eq('username', username)
    .single()

  if (error || !profile) return { profile: null, profileData: null }

  // 2. Parallel fetch: bio + sections
  const [bioResult, sectionsResult] = await Promise.all([
    supabase.from('bios').select('*').eq('profile_id', profile.id).maybeSingle(),
    supabase.from('sections').select('*').eq('profile_id', profile.id).order('sort_order'),
  ])

  const bio = bioResult.data
  const sections = sectionsResult.data || []
  const sectionIds = sections.map(s => s.id)

  // 3. Parallel fetch: bio_blocks + cards
  const [blocksResult, cardsResult] = await Promise.all([
    bio
      ? supabase.from('bio_blocks').select('*').eq('bio_id', bio.id).order('sort_order')
      : Promise.resolve({ data: [] }),
    sectionIds.length > 0
      ? supabase.from('cards').select('*').in('section_id', sectionIds).order('sort_order')
      : Promise.resolve({ data: [] }),
  ])

  // 4. Group cards by section
  const cardsBySection = {}
  for (const card of cardsResult.data || []) {
    if (!cardsBySection[card.section_id]) cardsBySection[card.section_id] = []
    cardsBySection[card.section_id].push({
      id: card.id,
      bento: card.bento,
      content: {
        type: card.content_type,
        imageUrl: card.image_url,
        videoUrl: card.video_url,
        thumbnailUrl: card.thumbnail_url || null,
        text: card.text_body,
        title: card.title,
        bgColor: card.bg_color,
        textColor: card.text_color,
        linkUrl: card.link_url,
        manualFontSize: card.manual_font_size ?? null,
        mediaScale: card.media_scale ?? 1,
        mediaOffsetX: card.media_offset_x ?? 0,
        mediaOffsetY: card.media_offset_y ?? 0,
        mediaFit: card.media_fit ?? 'cover',
      },
    })
  }

  // 5. Assemble into reducer-compatible shape
  const profileData = {
    sections: sections.map(s => ({
      id: s.id,
      title: s.title,
      cards: cardsBySection[s.id] || [],
    })),
    bio: bio
      ? {
          avatar: bio.avatar_url,
          name: bio.name,
          description: bio.description,
          blocks: (blocksResult.data || []).map(b => ({
            id: b.id,
            heading: b.heading,
            body: b.body,
            links: b.links || [],
            formatting: b.formatting || [],
          })),
        }
      : null,
    gridConfig: {
      columns: profile.grid_columns,
      cellGap: profile.grid_cell_gap,
      aspectRatio: profile.grid_aspect_ratio,
    },
  }

  if (import.meta.env.DEV) await applyLocalDraftCards(profileData)

  return { profile, profileData }
}

// ── LOCAL DRAFTS (dev only) ──────────────────────────────────────────────────
// Lets case-study cards be previewed on localhost before they exist in
// Supabase. Reads the gitignored public/case-studies-draft/cards.json.
// Skipped whenever someone is signed in, and saveProfile refuses to run while
// drafts are applied, so a draft card can never be published by accident.
let localDraftsApplied = false

async function applyLocalDraftCards(profileData) {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (session) return
    const res = await fetch('/case-studies-draft/cards.json', { cache: 'no-store' })
    if (!res.ok) return
    const draft = await res.json()
    const links = draft.links || {}
    for (const section of profileData.sections) {
      for (const card of section.cards) {
        const key = Object.keys(links).find(k => card.id.startsWith(k))
        if (key) card.content = { ...card.content, linkUrl: links[key] }
        const titleKey = Object.keys(draft.titles || {}).find(k => card.id.startsWith(k))
        if (titleKey) card.content = { ...card.content, title: draft.titles[titleKey] }
        const contentKey = Object.keys(draft.content || {}).find(k => card.id.startsWith(k))
        if (contentKey) card.content = { ...card.content, ...draft.content[contentKey] }
        const sizeKey = Object.keys(draft.sizes || {}).find(k => card.id.startsWith(k))
        if (sizeKey) card.bento = draft.sizes[sizeKey]
      }
      if (section.title === draft.section && Array.isArray(draft.add)) {
        for (const c of draft.add) {
          if (section.cards.some(x => x.id === c.id)) continue
          section.cards.splice(c.position ?? section.cards.length, 0, { id: c.id, bento: c.bento, content: c.content })
        }
        if (Array.isArray(draft.order)) {
          const rank = card => { const i = draft.order.findIndex(k => card.id.startsWith(k)); return i < 0 ? 999 : i }
          section.cards.sort((a, b) => rank(a) - rank(b))
        }
      }
    }
    if (draft.bio && profileData.bio) {
      const bio = profileData.bio
      if (draft.bio.description) bio.description = draft.bio.description
      for (const block of bio.blocks || []) {
        const key = Object.keys(draft.bio.blocks || {}).find(k => block.id.startsWith(k))
        if (key) Object.assign(block, draft.bio.blocks[key])
      }
    }
    localDraftsApplied = true
  } catch (e) {
    console.warn('Local draft cards skipped:', e.message)
  }
}

// ── SAVE ──────────────────────────────────────────────────────────────────────

export async function saveProfile(profileUserId, state) {
  if (localDraftsApplied) throw new Error('Local draft cards are showing. Sign in from a fresh page load before publishing.')
  const { sections, bio, gridConfig } = state

  // 1. Update grid config on profiles
  const { error: profileError } = await supabase
    .from('profiles')
    .update({
      grid_columns: gridConfig.columns,
      grid_cell_gap: gridConfig.cellGap,
      grid_aspect_ratio: gridConfig.aspectRatio,
      updated_at: new Date().toISOString(),
    })
    .eq('id', profileUserId)
  if (profileError) throw new Error(`[profiles.update] ${profileError.message}`)

  // 2. Fetch current DB state for diffing
  const [currentSectionsRes, currentBioRes] = await Promise.all([
    supabase.from('sections').select('id').eq('profile_id', profileUserId),
    supabase.from('bios').select('id').eq('profile_id', profileUserId).maybeSingle(),
  ])

  const currentSectionIds = new Set((currentSectionsRes.data || []).map(s => s.id))
  const stateSectionIds = new Set(sections.map(s => s.id))

  // 3. Delete removed sections (CASCADE deletes their cards)
  const sectionsToDelete = [...currentSectionIds].filter(id => !stateSectionIds.has(id))
  if (sectionsToDelete.length > 0) {
    const { error: delSecErr } = await supabase.from('sections').delete().in('id', sectionsToDelete)
    if (delSecErr) throw new Error(`[sections.delete] ${delSecErr.message}`)
  }

  // 4. Upsert sections
  if (sections.length > 0) {
    const sectionRows = sections.map((s, i) => ({
      id: s.id,
      profile_id: profileUserId,
      title: s.title,
      sort_order: i,
      updated_at: new Date().toISOString(),
    }))
    const { error } = await supabase.from('sections').upsert(sectionRows, { onConflict: 'id' })
    if (error) throw new Error(`[sections.upsert] ${error.message}`)
  }

  // 5. Diff cards within surviving sections
  let currentCardIds = new Set()
  if (sections.length > 0) {
    const sIds = sections.map(s => s.id)
    const { data: currentCards } = await supabase
      .from('cards')
      .select('id')
      .in('section_id', sIds)
    currentCardIds = new Set((currentCards || []).map(c => c.id))
  }

  const stateCardIds = new Set(sections.flatMap(s => s.cards.map(c => c.id)))
  const cardsToDelete = [...currentCardIds].filter(id => !stateCardIds.has(id))
  if (cardsToDelete.length > 0) {
    const { error: delCardErr } = await supabase.from('cards').delete().in('id', cardsToDelete)
    if (delCardErr) throw new Error(`[cards.delete] ${delCardErr.message}`)
  }

  // 6. Upsert all cards
  const cardRows = sections.flatMap(section =>
    section.cards.map((card, ci) => ({
      id: card.id,
      section_id: section.id,
      bento: card.bento,
      sort_order: ci,
      content_type: card.content.type,
      image_url: card.content.imageUrl,
      video_url: card.content.videoUrl,
      thumbnail_url: card.content.thumbnailUrl || null,
      text_body: card.content.text,
      title: card.content.title,
      bg_color: card.content.bgColor,
      text_color: card.content.textColor,
      link_url: card.content.linkUrl,
      manual_font_size: card.content.manualFontSize ?? null,
      media_scale: card.content.mediaScale ?? 1,
      media_offset_x: card.content.mediaOffsetX ?? 0,
      media_offset_y: card.content.mediaOffsetY ?? 0,
      media_fit: card.content.mediaFit ?? 'cover',
      updated_at: new Date().toISOString(),
    }))
  )
  if (cardRows.length > 0) {
    const { error } = await supabase.from('cards').upsert(cardRows, { onConflict: 'id' })
    if (error) throw new Error(`[cards.upsert] ${error.message}`)
  }

  // 7. Handle bio
  if (bio === null) {
    if (currentBioRes.data) {
      const { error: delBioErr } = await supabase.from('bios').delete().eq('profile_id', profileUserId)
      if (delBioErr) throw new Error(`[bios.delete] ${delBioErr.message}`)
    }
  } else {
    const bioRow = {
      profile_id: profileUserId,
      avatar_url: bio.avatar,
      name: bio.name,
      description: bio.description,
      updated_at: new Date().toISOString(),
    }

    let bioId
    if (currentBioRes.data) {
      bioId = currentBioRes.data.id
      const { error: updateBioErr } = await supabase.from('bios').update(bioRow).eq('id', bioId)
      if (updateBioErr) throw new Error(`[bios.update] ${updateBioErr.message}`)
    } else {
      const { data: newBio, error } = await supabase
        .from('bios')
        .insert(bioRow)
        .select('id')
        .single()
      if (error) throw new Error(`[bios.insert] ${error.message}`)
      bioId = newBio.id
    }

    // Diff bio blocks
    const { data: currentBlocks } = await supabase
      .from('bio_blocks')
      .select('id')
      .eq('bio_id', bioId)
    const currentBlockIds = new Set((currentBlocks || []).map(b => b.id))
    const stateBlockIds = new Set((bio.blocks || []).map(b => b.id))

    const blocksToDelete = [...currentBlockIds].filter(id => !stateBlockIds.has(id))
    if (blocksToDelete.length > 0) {
      const { error: delBlockErr } = await supabase.from('bio_blocks').delete().in('id', blocksToDelete)
      if (delBlockErr) throw new Error(`[bio_blocks.delete] ${delBlockErr.message}`)
    }

    if (bio.blocks && bio.blocks.length > 0) {
      const blockRows = bio.blocks.map((block, i) => ({
        id: block.id,
        bio_id: bioId,
        heading: block.heading,
        body: block.body,
        sort_order: i,
        links: block.links || [],
        formatting: block.formatting || [],
      }))
      const { error } = await supabase
        .from('bio_blocks')
        .upsert(blockRows, { onConflict: 'id' })
      if (error) throw new Error(`[bio_blocks.upsert] ${error.message}`)
    }
  }
}

// ── THUMBNAIL ──────────────────────────────────────────────────────────────────

/** Update thumbnail_url for a single card row. Used by the one-time backfill. */
export async function updateCardThumbnail(cardId, thumbnailUrl) {
  const { error } = await supabase
    .from('cards')
    .update({ thumbnail_url: thumbnailUrl })
    .eq('id', cardId)
  if (error) throw new Error(`[cards.update thumbnail] ${error.message}`)
}

// ── CASE STUDIES ──────────────────────────────────────────────────────────────

// Loads one published case study by slug. Content lives only in Supabase.
// In local dev, unpublished drafts can be previewed from
// public/case-studies-draft/<slug>.json (gitignored, never deployed).
export async function loadCaseStudy(slug) {
  const { data, error } = await supabase
    .from('case_studies')
    .select('slug, eyebrow, title, subtitle, meta, hero_tiles, body_md')
    .eq('slug', slug)
    .eq('published', true)
    .maybeSingle()
  if (data) return data
  if (error && error.code !== '42P01' && error.code !== 'PGRST205') console.warn('loadCaseStudy failed:', error.message)
  if (import.meta.env.DEV) {
    try {
      const res = await fetch(`/case-studies-draft/${slug}.json`, { cache: 'no-store' })
      if (res.ok) return await res.json()
    } catch { /* no local draft */ }
  }
  return null
}

// ── PROJECT PAGE EDITING (owner only; RLS enforces it) ───────────────────────

export async function loadCaseStudyForEdit(slug) {
  const { data, error } = await supabase.from('case_studies')
    .select('slug, eyebrow, title, subtitle, meta, hero_tiles, body_md, published')
    .eq('slug', slug).maybeSingle()
  if (error) console.warn('loadCaseStudyForEdit failed:', error.message)
  return data || null
}

export async function listCaseStudies() {
  const { data } = await supabase.from('case_studies').select('slug, title, published').order('title')
  return data || []
}

export async function saveCaseStudy(page) {
  const row = {
    slug: page.slug,
    eyebrow: page.eyebrow || null,
    title: page.title || 'Untitled project',
    subtitle: page.subtitle || null,
    meta: page.meta || [],
    hero_tiles: page.hero_tiles || [],
    body_md: page.body_md || '',
    published: !!page.published,
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabase.from('case_studies').upsert(row, { onConflict: 'slug' })
  if (error) throw new Error(error.message)
  return row
}

export async function createCaseStudy(slug, title) {
  const { data: existing } = await supabase.from('case_studies').select('slug').eq('slug', slug).maybeSingle()
  if (existing) throw new Error('A page with that address already exists')
  return saveCaseStudy({
    slug, title, published: false,
    eyebrow: 'Category · Platform · Year',
    subtitle: 'One line on what changed and for whom.',
    meta: [{ label: 'Role', value: '' }, { label: 'Team', value: '' }, { label: 'Timeline', value: '' }, { label: 'Company', value: '' }],
    hero_tiles: [
      { img: '', size: '2x2', bg: '#c9e8f5', caption: '' },
      { img: '', size: '2x1', bg: '#f5e6d3', caption: '' },
      { stat: '0', label: 'Describe the number', size: '1x1', bg: '#d3e4cd' },
      { img: '', size: '1x1', bg: '#dde1f8', caption: '' },
    ],
    body_md: '## The problem\n\nWhat was going wrong, and for whom.\n\n## What I did\n\nThe approach, in a few lines.\n\n## Where it landed\n\nThe outcome.\n',
  })
}

export async function uploadCaseStudyAsset(file, userId) {
  const ext = (file.name?.split('.').pop() || file.type.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${userId}/case-studies/upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
  const { error } = await supabase.storage.from('bento-assets').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw new Error(error.message)
  return supabase.storage.from('bento-assets').getPublicUrl(path).data.publicUrl
}
