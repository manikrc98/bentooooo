import { useEffect, useRef, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { loadCaseStudy } from '../lib/supabaseQueries.js'

// Long-form case study page. Content lives in the Supabase `case_studies`
// table (or a local draft in dev), never in this repo.
//
// Pages mix short text with bento tiles that share the homepage's visual
// language. Tiles come from `hero_tiles` and from ```tiles fenced blocks in
// the markdown body, each a JSON array of:
//   { img, size: "2x1", bg, caption }        illustration tile
//   { stat, label, size, bg }                 big-number tile
//   { quote, size, bg }                       short quote tile

const GAP = 12

function useColumns(ref) {
  const [state, setState] = useState({ cols: 4, unit: 200 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      const cols = w < 560 ? 2 : 4
      setState({ cols, unit: (w - GAP * (cols - 1)) / cols })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return state
}

// Captions sit under each tile in grey, like figure captions in the article
// (no pills on the artwork). Leading emoji are dropped to match that style.
const CAPTION_SPACE = 30
const cleanCaption = c => String(c || '').replace(/^(\p{Extended_Pictographic}|️|‍|\s)+/u, '')

function Tile({ tile, cols, captioned }) {
  const [w, h] = String(tile.size || '1x1').split('x').map(Number)
  const span = Math.min(w, cols)
  const base = 'relative overflow-hidden rounded-2xl'
  const cell = { gridColumn: `span ${span}`, gridRow: `span ${h}` }
  const box = { background: tile.bg || '#f4f4f5', height: captioned ? `calc(100% - ${CAPTION_SPACE}px)` : '100%' }
  let inner
  if (tile.stat) {
    inner = (
      <div className={`${base} flex flex-col justify-end p-5`} style={box}>
        <span className={`${String(tile.stat).length > 6 ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl'} font-bold tracking-tight text-zinc-900 leading-none whitespace-nowrap`}>{tile.stat}</span>
        {tile.label && <span className="mt-2 text-sm leading-snug text-zinc-600">{tile.label}</span>}
      </div>
    )
  } else if (tile.quote) {
    inner = (
      <div className={`${base} flex items-end p-5`} style={box}>
        <span className="text-lg sm:text-xl font-semibold leading-snug text-zinc-800">“{tile.quote}”</span>
      </div>
    )
  } else {
    inner = (
      <div className={base} style={box}>
        {tile.img && <img src={tile.img} alt={cleanCaption(tile.caption)} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />}
      </div>
    )
  }
  return (
    <div style={cell}>
      {inner}
      {captioned && (
        <p className="mt-2 truncate text-center text-[13px] text-zinc-400">{cleanCaption(tile.caption)}</p>
      )}
    </div>
  )
}

function Tiles({ tiles }) {
  const ref = useRef(null)
  const { cols, unit } = useColumns(ref)
  const captioned = tiles.some(t => t.caption)
  return (
    <div className="my-10">
      <div ref={ref} className="grid" style={{ gap: GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: captioned ? unit + CAPTION_SPACE : unit }}>
        {tiles.map((t, i) => <Tile key={i} tile={t} cols={cols} captioned={captioned} />)}
      </div>
    </div>
  )
}

const textOf = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('') : node?.props ? textOf(node.props.children) : ''
const slugify = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

// Index of the page's key sections, built from its ## headings.
function SectionIndex({ sections, active, compact }) {
  if (sections.length < 2) return null
  const go = (e, id) => {
    e.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    history.replaceState(null, '', `#${id}`)
  }
  if (compact) {
    return (
      <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-2 xl:hidden">
        {sections.map(s => (
          <a key={s.id} href={`#${s.id}`} onClick={e => go(e, s.id)}
            className="rounded-full bg-white px-3 py-1 text-sm text-zinc-600 shadow-sm ring-1 ring-zinc-200 hover:text-zinc-900">{s.title}</a>
        ))}
      </nav>
    )
  }
  return (
    <nav aria-label="On this page" className="hidden xl:block fixed top-28 w-44" style={{ left: 'calc(50% - 24rem - 13rem)' }}>
      <p className="mb-3 text-xs font-medium uppercase tracking-wide text-zinc-400">On this page</p>
      <ul className="space-y-1 border-l border-zinc-200">
        {sections.map(s => (
          <li key={s.id}>
            <a href={`#${s.id}`} onClick={e => go(e, s.id)}
              className={`-ml-px block border-l-2 py-1 pl-3 text-sm transition-colors ${active === s.id ? 'border-zinc-900 font-medium text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800'}`}>
              {s.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// Medium/NYT-style ending: a blurred teaser of what comes next, with a card on top.
// The blurred part is deliberately filler (no real content ships in the page source).
const FILLER = [
  'We tested the first version with a handful of admins and watched where they paused, backtracked or asked for help.',
  'Each round changed something specific, from the order of the steps to how much the guide panel said at each point.',
  'The final screens brought the pieces together into one flow that a first-time admin could finish in a single sitting.',
]
function Paywall({ title, body, sections = ['Iterations', 'Final screens'], img, email }) {
  return (
    <div className="relative my-16">
      <div aria-hidden="true" className="pointer-events-none select-none blur-[6px] opacity-70">
        {sections.map((h, i) => (
          <div key={h} className="mb-10">
            <h2 className="text-2xl font-semibold text-zinc-900 mb-3 tracking-tight">{h}</h2>
            <p className="text-[17px] leading-relaxed text-zinc-600 mb-4">{FILLER[i % FILLER.length]} {FILLER[(i + 1) % FILLER.length]}</p>
            {i === 0 && img && <img src={img} alt="" className="w-full rounded-2xl" />}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-gray-50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-gray-50 to-transparent" />
      <div className="absolute inset-0 flex items-start justify-center pt-16 sm:pt-24">
        <div className="mx-4 max-w-md rounded-2xl bg-white p-7 text-center shadow-xl ring-1 ring-zinc-200">
          <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-zinc-900 text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          </div>
          <h3 className="text-xl font-semibold text-zinc-900">{title}</h3>
          <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">{body}</p>
          {email && (
            <a href={`mailto:${email}`} className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700">Let's talk</a>
          )}
        </div>
      </div>
    </div>
  )
}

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

export default function CaseStudyPage() {
  const { slug } = useParams()
  const [state, setState] = useState({ loading: true, page: null })

  useEffect(() => {
    let alive = true
    setState({ loading: true, page: null })
    loadCaseStudy(slug).then(page => { if (alive) setState({ loading: false, page }) })
    return () => { alive = false }
  }, [slug])

  const { loading, page } = state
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
      <header className="sticky top-0 z-10 border-b border-zinc-200/70 bg-gray-50/85 backdrop-blur">
        {/* Lines up with the "On this page" index on wide screens, and with the content column below that */}
        <div className="relative h-[53px]">
          <Link to="/" className="absolute top-1/2 -translate-y-1/2 left-[max(1.5rem,calc(50%-22.5rem))] xl:left-[calc(50%-37rem)] text-sm text-zinc-500 hover:text-zinc-900">← Manik Chugh</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 pt-12 pb-32">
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
