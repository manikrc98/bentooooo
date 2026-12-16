import { useEffect, useRef, useState } from 'react'
import { listCaseStudies, createCaseStudy } from '../lib/supabaseQueries.js'
import { slugifyTitle } from '../lib/caseStudyBlocks.js'
import { Trash2, ImagePlus, Video, Type, Link, Crop, ArrowUpRight, FilePlus2 } from 'lucide-react'
import { UPDATE_CARD_CONTENT } from '../store/cardStore.js'

function TrayDivider() {
  return <div className="w-px h-8 bg-zinc-200 mx-1" />
}

export default function FloatingTray({ selectedCard, onRemove, dispatch, onStartAdjust, isAdjusting }) {
  const isVisible = selectedCard !== null
  const imageInputRef = useRef(null)
  const videoInputRef = useRef(null)

  const contentType = selectedCard?.content?.type || 'image'

  // Suggest project pages in the link field, so a card can point at /case/<page>
  const [pages, setPages] = useState([])
  useEffect(() => { if (isVisible) listCaseStudies().then(setPages).catch(() => {}) }, [isVisible])

  // "New page" popover, shown when the card has no link yet
  const [newOpen, setNewOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [newError, setNewError] = useState('')
  useEffect(() => { setNewOpen(false); setNewError('') }, [selectedCard?.id])

  const linkUrl = (selectedCard?.content?.linkUrl ?? '').trim()

  // Opens in a new tab so unsaved homepage edits are never lost
  function openLink(e) {
    e.stopPropagation()
    if (!linkUrl) return
    const href = linkUrl.startsWith('/') ? `${linkUrl}${linkUrl.startsWith('/case/') ? '?edit' : ''}`
      : /^(https?:|mailto:)/i.test(linkUrl) ? linkUrl : `https://${linkUrl}`
    window.open(href, '_blank', 'noopener')
  }

  function openNew(e) {
    e.stopPropagation()
    setNewTitle(selectedCard?.content?.title || '')
    setNewError('')
    setNewOpen(o => !o)
  }

  async function createPage(e) {
    e?.preventDefault()
    const title = newTitle.trim()
    const slug = slugifyTitle(title)
    if (!slug) { setNewError('Use a title with letters or numbers'); return }
    // Open the tab now, while we still have the click, so the browser doesn't block it
    const tab = window.open('', '_blank')
    setCreating(true)
    try {
      await createCaseStudy(slug, title)
      dispatch({ type: UPDATE_CARD_CONTENT, payload: { id: selectedCard.id, updates: { linkUrl: `/case/${slug}` } } })
      setPages(p => [...p, { slug, title, published: false }])
      setNewOpen(false)
      if (tab) tab.location.href = `/case/${slug}?edit`
    } catch (err) {
      tab?.close()
      setNewError(err.message || 'Could not create the page')
    } finally {
      setCreating(false)
    }
  }

  async function handleImageUpload(e) {
    const file = e.target.files?.[0]
    if (!file || !selectedCard) return
    const url = URL.createObjectURL(file)
    dispatch({ type: UPDATE_CARD_CONTENT, payload: { id: selectedCard.id, updates: { type: 'image', imageUrl: url, videoUrl: '' } } })
  }

  function handleVideoUpload(e) {
    const file = e.target.files?.[0]
    if (!file || !selectedCard) return
    const url = URL.createObjectURL(file)
    dispatch({ type: UPDATE_CARD_CONTENT, payload: { id: selectedCard.id, updates: { type: 'video', videoUrl: url, imageUrl: '' } } })
  }

  function switchToText() {
    if (!selectedCard) return
    dispatch({ type: UPDATE_CARD_CONTENT, payload: { id: selectedCard.id, updates: { type: 'text', imageUrl: '', videoUrl: '' } } })
  }

  function handleLinkChange(e) {
    if (!selectedCard) return
    dispatch({ type: UPDATE_CARD_CONTENT, payload: { id: selectedCard.id, updates: { linkUrl: e.target.value } } })
  }

  const btnBase = "flex items-center justify-center w-9 h-9 rounded-xl transition-all active:scale-95"
  const btnActive = "bg-blue-50 text-blue-500"
  const btnDefault = "text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"

  return (
    <div
      className={`floating-tray fixed bottom-5 left-1/2 z-50
        flex items-center gap-2
        bg-white/95 backdrop-blur-md
        border border-zinc-200
        rounded-2xl shadow-xl shadow-zinc-300/50
        px-3 py-2
        ${isVisible ? 'visible' : 'hidden'}
      `}
    >
      {/* Remove button */}
      <button
        onClick={() => selectedCard && onRemove(selectedCard.id)}
        className="flex items-center justify-center w-9 h-9 rounded-xl text-red-400 hover:bg-red-50 active:scale-95 transition-all"
        title="Remove card"
      >
        <Trash2 size={16} />
      </button>

      {/* Divider */}
      <TrayDivider />

      {/* Image upload */}
      <button
        className={`${btnBase} ${contentType === 'image' ? btnActive : btnDefault}`}
        title="Upload image"
        onClick={() => imageInputRef.current?.click()}
      >
        <ImagePlus size={16} />
      </button>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageUpload}
      />

      {/* Video upload */}
      <button
        className={`${btnBase} ${contentType === 'video' ? btnActive : btnDefault}`}
        title="Upload video"
        onClick={() => videoInputRef.current?.click()}
      >
        <Video size={16} />
      </button>
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleVideoUpload}
      />

      {/* Adjust media position/scale — only for image and video cards */}
      {(contentType === 'image' || contentType === 'video') && (
        <button
          className={`${btnBase} ${isAdjusting ? btnActive : btnDefault}`}
          title="Adjust media position & scale"
          onClick={() => onStartAdjust?.()}
        >
          <Crop size={16} />
        </button>
      )}

      {/* Text mode */}
      <button
        className={`${btnBase} ${contentType === 'text' ? btnActive : btnDefault}`}
        title="Text card"
        onClick={switchToText}
      >
        <Type size={16} />
      </button>

      {/* Divider */}
      <TrayDivider />

      {/* Hyperlink input */}
      <div className="relative flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-xl bg-zinc-50 border border-zinc-200">
        <Link size={13} className="text-zinc-400 shrink-0" />
        <input
          type="text"
          list="case-study-pages"
          className="text-xs text-zinc-600 bg-transparent outline-none w-40 placeholder:text-zinc-300"
          placeholder="https://… or a project page"
          value={selectedCard?.content?.linkUrl ?? ''}
          onChange={handleLinkChange}
          onClick={e => e.stopPropagation()}
        />
        <datalist id="case-study-pages">
          {pages.map(p => <option key={p.slug} value={`/case/${p.slug}`}>{p.title}{p.published ? '' : ' (hidden)'}</option>)}
        </datalist>
        {linkUrl ? (
          <button type="button" onClick={openLink}
            title={linkUrl.startsWith('/case/') ? 'Open this page to edit it' : 'Open link'}
            className="flex items-center justify-center w-7 h-7 rounded-lg text-zinc-500 hover:bg-white hover:text-blue-600 hover:shadow-sm transition">
            <ArrowUpRight size={15} />
          </button>
        ) : (
          <button type="button" onClick={openNew} title="Create a new project page for this card"
            className={`flex items-center gap-1 h-7 px-2 rounded-lg text-xs font-medium transition ${newOpen ? 'bg-blue-50 text-blue-600' : 'text-zinc-500 hover:bg-white hover:text-blue-600 hover:shadow-sm'}`}>
            <FilePlus2 size={13} /> New page
          </button>
        )}

        {newOpen && (
          <form onSubmit={createPage} onClick={e => e.stopPropagation()}
            className="absolute bottom-full right-0 mb-3 w-72 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl shadow-zinc-300/50">
            <div className="text-xs font-medium text-zinc-700">New project page</div>
            <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">Starts hidden with a simple template. It opens in a new tab, ready to edit.</p>
            <input autoFocus value={newTitle} onChange={e => { setNewTitle(e.target.value); setNewError('') }}
              placeholder="Page title"
              className="mt-2.5 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm outline-none focus:border-blue-400" />
            {newTitle.trim() && <div className="mt-1 truncate text-[11px] text-zinc-400">/case/{slugifyTitle(newTitle) || '…'}</div>}
            {newError && <div className="mt-1.5 text-[11px] text-red-500">{newError}</div>}
            <div className="mt-2.5 flex justify-end gap-1.5">
              <button type="button" onClick={() => setNewOpen(false)} className="rounded-lg px-2.5 py-1.5 text-xs text-zinc-500 hover:bg-zinc-100">Cancel</button>
              <button type="submit" disabled={creating || !newTitle.trim()}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40">
                {creating ? 'Creating…' : 'Create & open'}
              </button>
            </div>
          </form>
        )}
      </div>

    </div>
  )
}
