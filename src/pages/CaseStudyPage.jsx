import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { loadCaseStudy, loadCaseStudyForEdit, saveCaseStudy, createCaseStudy } from '../lib/supabaseQueries.js'
import { useAuth } from '../contexts/AuthContext.jsx'
import { EditBar, EditorBody } from '../components/caseStudy/CaseStudyEditor.jsx'
import { parseBody, serializeBody, slugifyTitle } from '../lib/caseStudyBlocks.js'
import { Tiles, Paywall, SectionIndex, textOf, slugify } from '../components/caseStudy/shared.jsx'

// Long-form case study page. Content lives in the Supabase `case_studies`
// table (or a local draft in dev), never in this repo.
//
// Pages mix short text with bento tiles that share the homepage's visual
// language. Tiles come from `hero_tiles` and from ```tiles fenced blocks in
// the markdown body, each a JSON array of:
//   { img, size: "2x1", bg, caption }        illustration tile
//   { stat, label, size, bg }                 big-number tile
//   { quote, size, bg }                       short quote tile

const md = {
  h2: ({ children }) => <h2 id={slugify(textOf(children))} className="scroll-mt-24 text-2xl font-semibold text-zinc-900 mt-16 mb-3 tracking-tight">{children}</h2>,
  h3: ({ children }) => <h3 className="text-base font-semibold text-zinc-900 mt-8 mb-2">{children}</h3>,
  p: ({ children }) => <p className="text-[17px] leading-relaxed text-zinc-600 mb-4">{children}</p>,
  ul: ({ children }) => <ul className="mb-6 space-y-2">{children}</ul>,
  li: ({ children }) => <li className="text-[17px] leading-relaxed text-zinc-600 flex gap-3"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-300" /><span>{children}</span></li>,
  strong: ({ children }) => <strong className="font-semibold text-zinc-900">{children}</strong>,
  a: ({ href, children }) => <a href={href} className="text-zinc-900 underline underline-offset-4 decoration-zinc-300 hover:decoration-zinc-900">{children}</a>,
  hr: () => <hr className="my-12 border-zinc-200" />,
  img: ({ src, alt }) => (
    <figure className="my-10">
      {/\.(mp4|webm|mov|quicktime)([?#]|$)/i.test(src || '')
        ? (
          // Videos sit in a wide 16:9 frame so tall clips don't take over the fold.
          // Append #bg=rrggbb to the URL to match the frame to the clip's background.
          <div className="flex aspect-[16/9] w-full justify-center overflow-hidden rounded-2xl"
            style={{ background: `#${(src.match(/#bg=([0-9a-f]{6})/i) || [])[1] || 'f4f4f5'}` }}>
            <video src={src} autoPlay loop muted playsInline aria-label={alt || ''} className="h-full w-auto" />
          </div>
        )
        : <img src={src} alt={alt || ''} loading="lazy" className="w-full rounded-2xl" />}
      {alt && <figcaption className="mt-2.5 text-center text-[13px] text-zinc-400">{alt}</figcaption>}
    </figure>
  ),
  blockquote: ({ children }) => (
    <div className="my-10 rounded-2xl bg-zinc-900 px-7 py-6 [&_p]:text-zinc-300 [&_p]:mb-0 [&_strong]:text-white">{children}</div>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    if (className === 'language-paywall') {
      try { return <Paywall {...JSON.parse(String(children))} /> } catch { return null }
    }
    if (className === 'language-tiles') {
      try { return <Tiles tiles={JSON.parse(String(children))} /> } catch { return null }
    }
    return <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[15px] text-zinc-800">{children}</code>
  },
}

// The portfolio owner gets an editor on project pages, like the homepage's
const OWNER_USERNAME = 'manikrc98'

export default function CaseStudyPage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const { user, profile, loading: authLoading } = useAuth()
  const isOwner = !!(user && profile?.username === OWNER_USERNAME)
  const [state, setState] = useState({ loading: true, page: null })

  useEffect(() => {
    if (authLoading) return
    let alive = true
    setState({ loading: true, page: null })
    // The owner also sees hidden pages
    const load = isOwner ? loadCaseStudyForEdit(slug).then(p => p || loadCaseStudy(slug)) : loadCaseStudy(slug)
    load.then(page => { if (alive) setState({ loading: false, page }) })
    return () => { alive = false }
  }, [slug, isOwner, authLoading])

  // ── Owner editing state ─────────────────────────────────────────────────
  // ?edit (used by the homepage link tray) opens straight into edit mode
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.search).has('edit') ? 'edit' : 'preview')
  const [draft, setDraftState] = useState(null)
  const draftRef = useRef(null)
  const past = useRef([])
  const future = useRef([])
  const lastPush = useRef(0)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  useEffect(() => {
    const d = isOwner && state.page ? { ...state.page, blocks: parseBody(state.page.body_md) } : null
    draftRef.current = d
    setDraftState(d)
    past.current = []; future.current = []
    setDirty(false)
  }, [isOwner, state.page])

  const setDraft = useCallback(updater => {
    const prev = draftRef.current
    if (!prev) return
    const next = typeof updater === 'function' ? updater(prev) : updater
    if (next === prev) return
    const now = Date.now()
    if (now - lastPush.current > 700) {
      past.current = [...past.current.slice(-49), prev]
      future.current = []
      lastPush.current = now
    }
    draftRef.current = next
    setDraftState(next)
    setDirty(true)
  }, [])

  const undo = useCallback(() => {
    if (!past.current.length) return
    future.current = [draftRef.current, ...future.current].slice(0, 50)
    const prev = past.current[past.current.length - 1]
    past.current = past.current.slice(0, -1)
    draftRef.current = prev; setDraftState(prev); setDirty(true); lastPush.current = 0
  }, [])
  const redo = useCallback(() => {
    if (!future.current.length) return
    past.current = [...past.current, draftRef.current].slice(-50)
    const next = future.current[0]
    future.current = future.current.slice(1)
    draftRef.current = next; setDraftState(next); setDirty(true); lastPush.current = 0
  }, [])

  useEffect(() => {
    if (!isOwner) return
    const onKey = e => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return // let fields undo their own typing
      e.preventDefault()
      e.shiftKey ? redo() : undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOwner, undo, redo])

  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function publish() {
    setSaving(true); setSaveError(null)
    try {
      const d = draftRef.current
      const saved = await saveCaseStudy({ ...d, body_md: serializeBody(d.blocks) })
      setState(s => ({ ...s, page: saved }))
    } catch (e) {
      setSaveError(`Couldn't publish: ${e.message}`)
    } finally {
      setSaving(false)
    }
  }

  async function createPage(title) {
    const newSlug = slugifyTitle(title)
    if (!newSlug) throw new Error('Use a title with letters or numbers')
    await createCaseStudy(newSlug, title)
    setMode('edit')
    navigate(`/case/${newSlug}`)
  }

  const { loading } = state
  const page = isOwner && draft ? { ...draft, body_md: serializeBody(draft.blocks) } : state.page
  const editing = isOwner && draft && mode === 'edit'
  const sections = (page?.body_md || '').match(/^## .+$/gm)?.map(l => { const title = l.slice(3).trim(); return { title, id: slugify(title) } }) || []
  const [active, setActive] = useState(null)
  useEffect(() => {
    if (!sections.length) return
    const els = sections.map(s => document.getElementById(s.id)).filter(Boolean)
    const onScroll = () => {
      let current = els[0]?.id
      for (const el of els) if (el.getBoundingClientRect().top < 140) current = el.id
      setActive(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [page]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!page?.title) return
    const previous = document.title
    document.title = `${page.title} · Manik Chugh`
    return () => { document.title = previous }
  }, [page])

  // In dev, add ?skeleton to any project page URL to preview the loading state.
  const previewSkeleton = import.meta.env.DEV && new URLSearchParams(window.location.search).has('skeleton')
  if (loading || previewSkeleton) {
    // Mirrors the real layout: header with back link, left index (wide screens),
    // then eyebrow, title, subtitle, hero tiles and the meta row.
    const bar = 'rounded skeleton-shimmer-light'
    return (
      <div className="min-h-screen bg-gray-50 overflow-x-clip">
        <header className="sticky top-0 z-10 border-b border-zinc-200/70 bg-gray-50/85 backdrop-blur">
          <div className="relative h-[53px]">
            <div className={`absolute top-1/2 -translate-y-1/2 left-[max(1.5rem,calc(50%-22.5rem))] xl:left-[calc(50%-37rem)] h-4 w-24 ${bar}`} />
          </div>
        </header>
        <div className="hidden xl:block fixed top-28 w-44" style={{ left: 'calc(50% - 24rem - 13rem)' }}>
          <div className={`h-3 w-24 mb-4 ${bar}`} />
          <div className="space-y-3 border-l border-zinc-200 pl-3">
            {[28, 24, 32, 26].map((w, i) => <div key={i} className={`h-4 ${bar}`} style={{ width: `${w * 4}px` }} />)}
          </div>
        </div>
        <main className="mx-auto max-w-3xl px-6 pt-12 pb-32">
          <div className={`h-4 w-56 mb-4 ${bar}`} />
          <div className={`h-12 w-2/3 mb-5 ${bar}`} />
          <div className={`h-5 w-full mb-2 ${bar}`} />
          <div className={`h-5 w-3/4 ${bar}`} />
          <div className="my-10 grid aspect-[2/1] grid-cols-4 grid-rows-2 gap-3">
            <div className="col-span-2 row-span-2 rounded-2xl skeleton-shimmer-light" />
            <div className="col-span-2 rounded-2xl skeleton-shimmer-light" />
            <div className="rounded-2xl skeleton-shimmer-light" />
            <div className="rounded-2xl skeleton-shimmer-light" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 border-y border-zinc-200 py-5">
            {[0, 1, 2, 3].map(i => (
              <div key={i}><div className={`h-3 w-14 mb-2 ${bar}`} /><div className={`h-4 w-28 ${bar}`} /></div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-2 xl:hidden">
            {[96, 88, 112, 104].map((w, i) => <div key={i} className="h-7 rounded-full skeleton-shimmer-light" style={{ width: w }} />)}
          </div>
          <div className={`mt-14 h-7 w-48 mb-4 ${bar}`} />
          <div className="space-y-2">
            {['100%', '96%', '70%'].map((w, i) => <div key={i} className={`h-4 ${bar}`} style={{ width: w }} />)}
          </div>
        </main>
      </div>
    )
  }

  if (!page) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-gray-50 text-zinc-400">
        <span className="text-5xl mb-4">404</span>
        <p className="text-sm mb-6">This case study isn't available.</p>
        <Link to="/" className="text-sm text-zinc-600 underline underline-offset-4">Back to portfolio</Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 overflow-x-clip">
      {isOwner && draft ? (
        <EditBar mode={mode} setMode={setMode} dirty={dirty} saving={saving} saveError={saveError} onSave={publish}
          published={draft.published} onTogglePublished={() => setDraft(d => ({ ...d, published: !d.published }))}
          undo={undo} redo={redo} canUndo={past.current.length > 0} canRedo={future.current.length > 0} onCreatePage={createPage} />
      ) : (
        <header className="sticky top-0 z-10 border-b border-zinc-200/70 bg-gray-50/85 backdrop-blur">
          {/* Lines up with the "On this page" index on wide screens, and with the content column below that */}
          <div className="relative h-[53px]">
            <Link to="/" className="absolute top-1/2 -translate-y-1/2 left-[max(1.5rem,calc(50%-22.5rem))] xl:left-[calc(50%-37rem)] text-sm text-zinc-500 hover:text-zinc-900">← Manik Chugh</Link>
          </div>
        </header>
      )}
      {isOwner && draft && !draft.published && (
        <p className="bg-amber-50 py-2 text-center text-xs font-medium text-amber-700">This page is hidden. Only you can see it until you switch it to Visible and publish.</p>
      )}
      <main className="mx-auto max-w-3xl px-6 pt-12 pb-32">
        {editing ? <EditorBody draft={draft} setDraft={setDraft} userId={user.id} /> : <>
        {page.eyebrow && <p className="mb-3 text-sm font-medium text-zinc-400">{page.eyebrow}</p>}
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-zinc-900 leading-[1.08]">{page.title}</h1>
        {page.subtitle && <p className="mt-4 text-xl leading-relaxed text-zinc-500">{page.subtitle}</p>}
        {Array.isArray(page.hero_tiles) && page.hero_tiles.length > 0 && <Tiles tiles={page.hero_tiles} />}
        {Array.isArray(page.meta) && page.meta.length > 0 && (
          <dl className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-6 border-y border-zinc-200 py-5">
            {page.meta.map(m => (
              <div key={m.label}>
                <dt className="text-xs font-medium uppercase tracking-wide text-zinc-400">{m.label}</dt>
                <dd className="mt-1.5 text-sm leading-snug text-zinc-800">{m.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <SectionIndex sections={sections} compact />
        <SectionIndex sections={sections} active={active} />
        <article>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={md}>{page.body_md || ''}</ReactMarkdown>
        </article>
        </>}
      </main>
      {/* Sticky confidentiality note, same on every project page */}
      <footer className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-300/70 bg-zinc-200/90 backdrop-blur">
        <p className="mx-auto flex max-w-3xl items-center justify-center gap-2 px-6 py-2.5 text-center text-[13px] text-zinc-600">
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          Only limited details of this project are shared here, to respect the confidentiality of the companies I've worked with.
        </p>
      </footer>
    </div>
  )
}
