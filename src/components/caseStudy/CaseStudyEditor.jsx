import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Trash2, Plus, ImagePlus, Loader2, Save, Undo2, Redo2,
  Type, Heading2, Quote, LayoutGrid, Lock, Image as ImageIcon, Hash, MessageSquareQuote, FilePlus2, X,
} from 'lucide-react'
import { Tiles, tileKind, cleanCaption } from './shared.jsx'
import { emptyBlock, newId } from '../../lib/caseStudyBlocks.js'
import { uploadCaseStudyAsset } from '../../lib/supabaseQueries.js'

// Owner-only editor for project pages. It mirrors the homepage editor:
// click text to type, click an image or tile to get the floating tray,
// '+' between blocks to add content, then Publish to save.

const COLORS = ['#fde2e4', '#d3e4cd', '#dde1f8', '#fce8c3', '#c9e8f5', '#f5e6d3']
const SIZES = ['1x1', '2x1', '1x2', '2x2', '3x2', '4x2']
const isVideo = src => /\.(mp4|webm|mov|quicktime)([?#]|$)/i.test(src || '')

// ── Small building blocks ────────────────────────────────────────────────────

function AutoText({ value, onChange, className = '', placeholder, dark }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={e => onChange(e.target.value)}
      onClick={e => e.stopPropagation()}
      className={`-mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-lg bg-transparent px-2 outline-none transition
        ${dark ? 'hover:bg-white/5 focus:bg-white/10 focus:ring-2 focus:ring-blue-400' : 'hover:bg-white focus:bg-white focus:ring-2 focus:ring-blue-400'}
        placeholder:text-zinc-300 ${className}`}
    />
  )
}

function TrayDivider() { return <div className="mx-1 h-8 w-px bg-zinc-200" /> }

function TrayButton({ title, onClick, active, danger, children, disabled }) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={e => { e.stopPropagation(); onClick?.() }}
      className={`flex h-9 min-w-9 items-center justify-center gap-1 rounded-xl px-2 text-xs font-medium transition-all active:scale-95 disabled:opacity-40
        ${danger ? 'text-red-400 hover:bg-red-50' : active ? 'bg-blue-50 text-blue-500' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700'}`}>
      {children}
    </button>
  )
}

function TrayInput({ value, onChange, placeholder, width = 'w-44' }) {
  return (
    <input value={value ?? ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} onClick={e => e.stopPropagation()}
      className={`${width} rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-700 outline-none placeholder:text-zinc-300 focus:border-blue-400`} />
  )
}

// Same floating tray as the homepage editor, pinned to the bottom of the screen
function FloatingTray({ children }) {
  return (
    <div onClick={e => e.stopPropagation()}
      className="fixed bottom-16 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-200 bg-white/95 px-3 py-2 shadow-xl shadow-zinc-300/50 backdrop-blur-md">
      {children}
    </div>
  )
}

function UploadButton({ accept = 'image/*,video/*', onFile, busy, label = 'Replace', icon = true }) {
  const ref = useRef(null)
  return (
    <>
      <TrayButton title="Upload a file" onClick={() => ref.current?.click()} disabled={busy}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : icon && <ImagePlus size={15} />}
        {label}
      </TrayButton>
      <input ref={ref} type="file" accept={accept} className="hidden"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </>
  )
}

function Swatches({ value, onChange }) {
  return (
    <div className="flex items-center gap-1">
      {COLORS.map(c => (
        <button key={c} type="button" title={c} onClick={e => { e.stopPropagation(); onChange(c) }}
          className={`h-6 w-6 rounded-full ring-offset-2 transition ${value === c ? 'ring-2 ring-blue-500' : 'ring-1 ring-zinc-200 hover:ring-zinc-400'}`}
          style={{ background: c }} />
      ))}
    </div>
  )
}

// Blur an image in the browser before uploading, so the readable original never
// reaches public storage (used for the paywall preview).
async function blurImage(file) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / bmp.width)
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.filter = 'blur(16px)'
  ctx.drawImage(bmp, -24, -24, w + 48, h + 48)
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82))
  return new File([blob], 'locked-preview.jpg', { type: 'image/jpeg' })
}

// ── Top bar ──────────────────────────────────────────────────────────────────

export function EditBar({ mode, setMode, dirty, saving, saveError, onSave, published, onTogglePublished, undo, redo, canUndo, canRedo, onCreatePage }) {
  const [newOpen, setNewOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)

  async function create() {
    if (!newTitle.trim()) return
    setCreating(true); setCreateError(null)
    try { await onCreatePage(newTitle.trim()); setNewOpen(false); setNewTitle('') }
    catch (e) { setCreateError(e.message) }
    finally { setCreating(false) }
  }

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/85 backdrop-blur-md">
      <div className="flex h-[53px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="shrink-0 text-sm text-zinc-500 hover:text-zinc-900">← Manik Chugh</Link>

        <div className="relative flex items-center gap-0.5 rounded-xl bg-zinc-100 p-1">
          <div className="absolute top-1 h-[calc(100%-8px)] w-20 rounded-lg bg-white shadow-sm transition-all duration-200"
            style={{ left: 4, transform: mode === 'edit' ? 'translateX(0)' : 'translateX(calc(100% + 2px))' }} />
          {['edit', 'preview'].map(m => (
            <button key={m} type="button" onClick={() => setMode(m)}
              className={`relative z-10 w-20 rounded-lg py-1.5 text-center text-xs font-medium capitalize transition-colors ${mode === m ? 'text-zinc-800' : 'text-zinc-400 hover:text-zinc-600'}`}>
              {m}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" title="Undo (⌘Z)" onClick={undo} disabled={!canUndo}
            className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><Undo2 size={15} /></button>
          <button type="button" title="Redo (⇧⌘Z)" onClick={redo} disabled={!canRedo}
            className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"><Redo2 size={15} /></button>

          <label className="ml-1 flex cursor-pointer items-center gap-2 rounded-xl bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-600" title="Hidden pages are only visible to you">
            <span>{published ? 'Visible' : 'Hidden'}</span>
            <span className={`relative h-4 w-7 rounded-full transition ${published ? 'bg-green-500' : 'bg-zinc-300'}`}>
              <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all ${published ? 'left-3.5' : 'left-0.5'}`} />
            </span>
            <input type="checkbox" className="hidden" checked={!!published} onChange={onTogglePublished} />
          </label>

          <div className="relative">
            <button type="button" onClick={() => setNewOpen(o => !o)} disabled={dirty} title={dirty ? 'Publish your changes first' : 'Create a new project page'}
              className="flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-200 disabled:opacity-40">
              <FilePlus2 size={13} /> New page
            </button>
            {newOpen && (
              <div className="absolute right-0 top-10 w-72 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl">
                <p className="mb-2 text-xs font-medium text-zinc-500">New project page (starts hidden)</p>
                <input autoFocus value={newTitle} onChange={e => setNewTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && create()}
                  placeholder="Project title" className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-blue-400" />
                {createError && <p className="mt-2 text-xs text-red-500">{createError}</p>}
                <div className="mt-2 flex justify-end gap-2">
                  <button type="button" onClick={() => setNewOpen(false)} className="rounded-lg px-3 py-1.5 text-xs text-zinc-500 hover:bg-zinc-100">Cancel</button>
                  <button type="button" onClick={create} disabled={creating || !newTitle.trim()}
                    className="flex items-center gap-1 rounded-lg bg-blue-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-400 disabled:opacity-50">
                    {creating && <Loader2 size={12} className="animate-spin" />} Create
                  </button>
                </div>
              </div>
            )}
          </div>

          <button type="button" onClick={onSave} disabled={saving}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-medium transition-all
              ${saving ? 'cursor-wait bg-blue-400 text-white' : dirty ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-zinc-100 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-600'}`}>
            {saving ? <Loader2 size={13} className="animate-spin" /> : <>{dirty && <span className="mr-0.5 h-1.5 w-1.5 rounded-full bg-blue-200" />}<Save size={13} /></>}
            {saving ? 'Publishing…' : 'Publish'}
          </button>
        </div>
      </div>
      {saveError && <div className="border-t border-red-200 bg-red-50 px-6 py-1.5 text-center text-xs text-red-600">{saveError}</div>}
    </header>
  )
}

// ── Trays for the selected item ──────────────────────────────────────────────

function TileTray({ tile, onChange, onRemove, onMove, upload, busy }) {
  const kind = tileKind(tile)
  const base = { size: tile.size || '1x1', bg: tile.bg || COLORS[2] }
  const toKind = k => onChange(k === 'stat' ? { ...base, stat: tile.stat ?? '0', label: tile.label ?? '' }
    : k === 'quote' ? { ...base, quote: tile.quote ?? '' } : { ...base, img: tile.img ?? '', caption: tile.caption ?? '' })
  return (
    <FloatingTray>
      <TrayButton title="Remove tile" danger onClick={onRemove}><Trash2 size={15} /></TrayButton>
      <TrayButton title="Move left" onClick={() => onMove(-1)}><ArrowLeft size={15} /></TrayButton>
      <TrayButton title="Move right" onClick={() => onMove(1)}><ArrowRight size={15} /></TrayButton>
      <TrayDivider />
      <TrayButton title="Image tile" active={kind === 'image'} onClick={() => toKind('image')}><ImageIcon size={15} /></TrayButton>
      <TrayButton title="Number tile" active={kind === 'stat'} onClick={() => toKind('stat')}><Hash size={15} /></TrayButton>
      <TrayButton title="Quote tile" active={kind === 'quote'} onClick={() => toKind('quote')}><MessageSquareQuote size={15} /></TrayButton>
      <TrayDivider />
      {SIZES.map(s => <TrayButton key={s} title={`Size ${s}`} active={tile.size === s} onClick={() => onChange({ ...tile, size: s })}>{s.replace('x', '×')}</TrayButton>)}
      <TrayDivider />
      <Swatches value={tile.bg} onChange={bg => onChange({ ...tile, bg })} />
      <TrayDivider />
      {kind === 'image' && <>
        <UploadButton busy={busy} onFile={async f => onChange({ ...tile, img: await upload(f) })} label={tile.img ? 'Replace' : 'Upload'} />
        <TrayInput value={tile.caption} onChange={caption => onChange({ ...tile, caption })} placeholder="Caption under the tile" />
      </>}
      {kind === 'stat' && <>
        <TrayInput value={tile.stat} onChange={stat => onChange({ ...tile, stat })} placeholder="78%" width="w-20" />
        <TrayInput value={tile.label} onChange={label => onChange({ ...tile, label })} placeholder="What the number means" />
      </>}
      {kind === 'quote' && <TrayInput value={tile.quote} onChange={quote => onChange({ ...tile, quote })} placeholder="The quote" width="w-64" />}
    </FloatingTray>
  )
}

function ImageTray({ block, onChange, onRemove, upload, busy }) {
  const video = isVideo(block.src)
  const bg = (block.src?.match(/#bg=([0-9a-f]{6})/i) || [])[1] || ''
  const setBg = hex => onChange({ ...block, src: block.src.replace(/#bg=[0-9a-f]*$/i, '') + (hex ? `#bg=${hex.replace('#', '')}` : '') })
  return (
    <FloatingTray>
      <TrayButton title="Remove" danger onClick={onRemove}><Trash2 size={15} /></TrayButton>
      <TrayDivider />
      <UploadButton busy={busy} onFile={async f => onChange({ ...block, src: await upload(f) })} label={block.src ? 'Replace image or video' : 'Upload image or video'} />
      {video && <TrayInput value={bg} onChange={setBg} placeholder="Frame colour, e.g. dee7f5" width="w-36" />}
    </FloatingTray>
  )
}

function PaywallTray({ block, onChange, onRemove, upload, busy }) {
  return (
    <FloatingTray>
      <TrayButton title="Remove" danger onClick={onRemove}><Trash2 size={15} /></TrayButton>
      <TrayDivider />
      <UploadButton busy={busy} label="Blurred background" onFile={async f => onChange({ ...block, img: await upload(await blurImage(f)) })} />
      <TrayInput value={(block.sections || []).join(', ')} onChange={v => onChange({ ...block, sections: v.split(',').map(s => s.trim()).filter(Boolean) })} placeholder="Blurred headings, comma separated" width="w-56" />
      <TrayInput value={block.email} onChange={email => onChange({ ...block, email })} placeholder="Email for Let's talk" />
    </FloatingTray>
  )
}

// ── Blocks ───────────────────────────────────────────────────────────────────

const INSERTS = [
  { type: 'heading', label: 'Section', icon: Heading2 },
  { type: 'text', label: 'Text', icon: Type },
  { type: 'quote', label: 'Callout', icon: Quote },
  { type: 'image', label: 'Image / video', icon: ImageIcon },
  { type: 'tiles', label: 'Tile row', icon: LayoutGrid },
  { type: 'paywall', label: 'Paywall', icon: Lock },
]

function Inserter({ onInsert }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="group/ins relative flex h-6 items-center justify-center" onClick={e => e.stopPropagation()}>
      <div className={`absolute inset-x-0 top-1/2 h-px ${open ? 'bg-blue-300' : 'bg-transparent group-hover/ins:bg-blue-200'}`} />
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} title="Add a block here"
          className="relative grid h-6 w-6 place-items-center rounded-full bg-white text-zinc-400 opacity-0 shadow ring-1 ring-zinc-200 transition hover:text-blue-500 group-hover/ins:opacity-100">
          <Plus size={14} />
        </button>
      ) : (
        <div className="relative flex flex-wrap items-center gap-1 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-lg">
          {INSERTS.map(({ type, label, icon: Icon }) => (
            <button key={type} type="button" onClick={() => { onInsert(type); setOpen(false) }}
              className="flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100">
              <Icon size={13} /> {label}
            </button>
          ))}
          <button type="button" onClick={() => setOpen(false)} className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 hover:bg-zinc-100"><X size={13} /></button>
        </div>
      )}
    </div>
  )
}

function BlockShell({ children, onUp, onDown, onRemove, isFirst, isLast }) {
  return (
    <div className="group/blk relative">
      <div className="absolute -left-12 top-1 z-10 hidden flex-col gap-0.5 opacity-0 transition group-hover/blk:opacity-100 xl:flex" onClick={e => e.stopPropagation()}>
        <button type="button" title="Move up" disabled={isFirst} onClick={onUp} className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 hover:bg-white hover:text-zinc-700 disabled:opacity-30"><ArrowUp size={14} /></button>
        <button type="button" title="Move down" disabled={isLast} onClick={onDown} className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 hover:bg-white hover:text-zinc-700 disabled:opacity-30"><ArrowDown size={14} /></button>
        <button type="button" title="Delete block" onClick={onRemove} className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-500"><Trash2 size={14} /></button>
      </div>
      {children}
    </div>
  )
}

function MediaPreview({ src, alt }) {
  if (!src) return <div className="grid aspect-[16/9] w-full place-items-center rounded-2xl border-2 border-dashed border-zinc-300 text-sm font-medium text-zinc-400">Click to add an image or video</div>
  if (isVideo(src)) {
    return (
      <div className="flex aspect-[16/9] w-full justify-center overflow-hidden rounded-2xl" style={{ background: `#${(src.match(/#bg=([0-9a-f]{6})/i) || [])[1] || 'f4f4f5'}` }}>
        <video src={src} autoPlay loop muted playsInline aria-label={alt || ''} className="h-full w-auto" />
      </div>
    )
  }
  return <img src={src} alt={alt || ''} className="w-full rounded-2xl" />
}

// ── Editor body ──────────────────────────────────────────────────────────────

export function EditorBody({ draft, setDraft, userId }) {
  const [sel, setSel] = useState(null) // { kind: 'tile'|'image'|'paywall', where, index }
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState(null)

  useEffect(() => {
    const clear = () => setSel(null)
    const esc = e => e.key === 'Escape' && setSel(null)
    window.addEventListener('click', clear)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('click', clear); window.removeEventListener('keydown', esc) }
  }, [])

  async function upload(file) {
    setBusy(true); setUploadError(null)
    try { return await uploadCaseStudyAsset(file, userId) }
    catch (e) { setUploadError(`Upload failed: ${e.message}`); throw e }
    finally { setBusy(false) }
  }

  const set = patch => setDraft(d => ({ ...d, ...patch }))
  const blocks = draft.blocks
  const setBlock = (id, next) => setDraft(d => ({ ...d, blocks: d.blocks.map(b => (b.id === id ? next : b)) }))
  const removeBlock = id => { setSel(null); setDraft(d => ({ ...d, blocks: d.blocks.filter(b => b.id !== id) })) }
  const moveBlock = (i, dir) => setDraft(d => {
    const arr = [...d.blocks]; const j = i + dir
    if (j < 0 || j >= arr.length) return d
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    return { ...d, blocks: arr }
  })
  const insertAt = (i, type) => setDraft(d => { const arr = [...d.blocks]; arr.splice(i, 0, emptyBlock(type)); return { ...d, blocks: arr } })

  // Tiles live either in the hero row or in a tiles block
  const getTiles = where => (where === 'hero' ? draft.hero_tiles || [] : blocks.find(b => b.id === where)?.tiles || [])
  const setTiles = (where, tiles) => (where === 'hero' ? set({ hero_tiles: tiles }) : setDraft(d => ({ ...d, blocks: d.blocks.map(b => (b.id === where ? { ...b, tiles } : b)) })))
  const tileProps = where => ({
    editable: true,
    tiles: getTiles(where),
    selected: sel?.kind === 'tile' && sel.where === where ? sel.index : null,
    onSelect: index => setSel({ kind: 'tile', where, index }),
    onAdd: () => { const t = getTiles(where); setTiles(where, [...t, { img: '', size: '1x1', bg: COLORS[t.length % COLORS.length], caption: '' }]); setSel({ kind: 'tile', where, index: t.length }) },
  })

  let tray = null
  if (sel?.kind === 'tile') {
    const tiles = getTiles(sel.where)
    const tile = tiles[sel.index]
    if (tile) {
      tray = (
        <TileTray tile={tile} busy={busy} upload={upload}
          onChange={next => setTiles(sel.where, tiles.map((t, i) => (i === sel.index ? next : t)))}
          onRemove={() => { setTiles(sel.where, tiles.filter((_, i) => i !== sel.index)); setSel(null) }}
          onMove={dir => {
            const j = sel.index + dir
            if (j < 0 || j >= tiles.length) return
            const arr = [...tiles]; [arr[sel.index], arr[j]] = [arr[j], arr[sel.index]]
            setTiles(sel.where, arr); setSel({ ...sel, index: j })
          }} />
      )
    }
  } else if (sel?.kind === 'image' || sel?.kind === 'paywall') {
    const block = blocks.find(b => b.id === sel.where)
    if (block) {
      const Tray = sel.kind === 'image' ? ImageTray : PaywallTray
      tray = <Tray block={block} busy={busy} upload={upload} onChange={next => setBlock(block.id, next)} onRemove={() => removeBlock(block.id)} />
    }
  }

  const meta = draft.meta || []
  const setMeta = next => set({ meta: next })

  return (
    <>
      <AutoText value={draft.eyebrow} onChange={eyebrow => set({ eyebrow })} placeholder="Category · Platform · Year" className="mb-3 text-sm font-medium text-zinc-400" />
      <AutoText value={draft.title} onChange={title => set({ title })} placeholder="Project title" className="text-4xl font-bold leading-[1.08] tracking-tight text-zinc-900 sm:text-5xl" />
      <AutoText value={draft.subtitle} onChange={subtitle => set({ subtitle })} placeholder="One line on what changed and for whom" className="mt-4 text-xl leading-relaxed text-zinc-500" />

      <Tiles {...tileProps('hero')} />

      <dl className="mt-2 grid grid-cols-2 gap-6 border-y border-zinc-200 py-5 sm:grid-cols-4">
        {meta.map((m, i) => (
          <div key={i} className="group/meta relative">
            <AutoText value={m.label} onChange={label => setMeta(meta.map((x, j) => (j === i ? { ...x, label } : x)))} placeholder="Label" className="text-xs font-medium uppercase tracking-wide text-zinc-400" />
            <AutoText value={m.value} onChange={value => setMeta(meta.map((x, j) => (j === i ? { ...x, value } : x)))} placeholder="Value" className="mt-1.5 text-sm leading-snug text-zinc-800" />
            <button type="button" title="Remove" onClick={e => { e.stopPropagation(); setMeta(meta.filter((_, j) => j !== i)) }}
              className="absolute -right-2 -top-2 hidden h-5 w-5 place-items-center rounded-full bg-white text-zinc-400 shadow ring-1 ring-zinc-200 hover:text-red-500 group-hover/meta:grid"><X size={11} /></button>
          </div>
        ))}
        {meta.length < 4 && (
          <button type="button" onClick={e => { e.stopPropagation(); setMeta([...meta, { label: '', value: '' }]) }}
            className="rounded-xl border border-dashed border-zinc-300 text-xs font-medium text-zinc-400 hover:border-blue-400 hover:text-blue-500">+ Add detail</button>
        )}
      </dl>

      <article className="mt-6">
        <Inserter onInsert={type => insertAt(0, type)} />
        {blocks.map((b, i) => {
          let content
          if (b.type === 'heading') {
            content = <AutoText value={b.text} onChange={text => setBlock(b.id, { ...b, text })} placeholder="Section heading" className="mb-1 mt-10 text-2xl font-semibold tracking-tight text-zinc-900" />
          } else if (b.type === 'text') {
            content = <AutoText value={b.text} onChange={text => setBlock(b.id, { ...b, text })} placeholder="Write something… (**bold**, - list)" className="text-[17px] leading-relaxed text-zinc-600" />
          } else if (b.type === 'quote') {
            content = (
              <div className="my-6 rounded-2xl bg-zinc-900 px-7 py-6">
                <AutoText dark value={b.text} onChange={text => setBlock(b.id, { ...b, text })} placeholder="Callout text" className="text-[17px] leading-relaxed text-zinc-300" />
              </div>
            )
          } else if (b.type === 'image') {
            const selected = sel?.kind === 'image' && sel.where === b.id
            content = (
              <figure className="my-6">
                <div className={`cursor-pointer rounded-2xl ring-2 transition ${selected ? 'ring-blue-500' : 'ring-transparent hover:ring-blue-300'}`}
                  onClick={e => { e.stopPropagation(); setSel({ kind: 'image', where: b.id }) }}>
                  <MediaPreview src={b.src} alt={b.alt} />
                </div>
                <AutoText value={b.alt} onChange={alt => setBlock(b.id, { ...b, alt })} placeholder="Caption" className="mt-2.5 text-center text-[13px] text-zinc-400" />
              </figure>
            )
          } else if (b.type === 'tiles') {
            content = <Tiles {...tileProps(b.id)} />
          } else if (b.type === 'paywall') {
            const selected = sel?.kind === 'paywall' && sel.where === b.id
            content = (
              <div className={`relative my-6 cursor-pointer overflow-hidden rounded-2xl ring-2 transition ${selected ? 'ring-blue-500' : 'ring-transparent hover:ring-blue-300'}`}
                onClick={e => { e.stopPropagation(); setSel({ kind: 'paywall', where: b.id }) }}>
                {b.img ? <img src={b.img} alt="" className="w-full opacity-60" /> : <div className="aspect-[16/7] w-full bg-zinc-100" />}
                <div className="absolute inset-0 flex items-center justify-center p-4">
                  <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-xl ring-1 ring-zinc-200">
                    <Lock size={18} className="mx-auto mb-3 text-zinc-900" />
                    <AutoText value={b.title} onChange={title => setBlock(b.id, { ...b, title })} placeholder="Title" className="text-center text-xl font-semibold text-zinc-900" />
                    <AutoText value={b.body} onChange={body => setBlock(b.id, { ...b, body })} placeholder="Message" className="mt-2 text-center text-[15px] leading-relaxed text-zinc-600" />
                    <span className="mt-4 inline-block rounded-full bg-zinc-900 px-5 py-2 text-sm font-medium text-white">Let's talk</span>
                  </div>
                </div>
              </div>
            )
          }
          return (
            <div key={b.id}>
              <BlockShell isFirst={i === 0} isLast={i === blocks.length - 1} onUp={() => moveBlock(i, -1)} onDown={() => moveBlock(i, 1)} onRemove={() => removeBlock(b.id)}>
                {content}
              </BlockShell>
              <Inserter onInsert={type => insertAt(i + 1, type)} />
            </div>
          )
        })}
      </article>

      {uploadError && <p className="fixed bottom-32 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-red-50 px-3 py-1.5 text-xs text-red-600 ring-1 ring-red-200">{uploadError}</p>}
      {tray}
    </>
  )
}

export { cleanCaption, newId }
