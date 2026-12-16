// Converts a project page's body (markdown plus ```tiles / ```paywall blocks)
// to an editable list of blocks, and back. The stored format stays markdown so
// the public page renders exactly as before.

let seq = 0
export const newId = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`

function textToBlocks(text) {
  const t = text.trim()
  if (!t) return []
  if (/^## /.test(t) && !t.includes('\n')) return [{ id: newId(), type: 'heading', text: t.slice(3).trim() }]
  const img = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/)
  if (img) return [{ id: newId(), type: 'image', alt: img[1], src: img[2] }]
  if (t.split('\n').every(l => l.startsWith('>'))) {
    return [{ id: newId(), type: 'quote', text: t.split('\n').map(l => l.replace(/^>\s?/, '')).join('\n') }]
  }
  return [{ id: newId(), type: 'text', text: t }]
}

export function parseBody(md = '') {
  const blocks = []
  const lines = String(md).replace(/\r/g, '').split('\n')
  let buf = []
  const flush = () => { blocks.push(...textToBlocks(buf.join('\n'))); buf = [] }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = line.match(/^```(tiles|paywall)\s*$/)
    if (fence) {
      flush()
      const body = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++])
      try {
        const data = JSON.parse(body.join('\n'))
        blocks.push(fence[1] === 'tiles' ? { id: newId(), type: 'tiles', tiles: data } : { id: newId(), type: 'paywall', ...data })
      } catch {
        blocks.push({ id: newId(), type: 'text', text: '```' + fence[1] + '\n' + body.join('\n') + '\n```' })
      }
      continue
    }
    if (line.trim() === '') { flush(); continue }
    if (/^## /.test(line)) { flush(); buf = [line]; flush(); continue }
    // Keep quotes and plain text as separate blocks even without a blank line between them
    const isQuote = line.startsWith('>')
    if (buf.length && buf[buf.length - 1].startsWith('>') !== isQuote) flush()
    buf.push(line)
  }
  flush()
  return blocks
}

export function serializeBody(blocks) {
  return blocks.map(b => {
    switch (b.type) {
      case 'heading': return b.text.trim() ? `## ${b.text.trim()}` : ''
      case 'text': return b.text.trim()
      case 'quote': return b.text.trim() ? b.text.trim().split('\n').map(l => `> ${l}`).join('\n') : ''
      case 'image': return b.src ? `![${(b.alt || '').replace(/[[\]]/g, '')}](${b.src})` : ''
      case 'tiles': return '```tiles\n' + JSON.stringify(b.tiles || []) + '\n```'
      case 'paywall': { const { id, type, ...data } = b; return '```paywall\n' + JSON.stringify(data) + '\n```' }
      default: return ''
    }
  }).filter(Boolean).join('\n\n') + '\n'
}

export function emptyBlock(type) {
  const id = newId()
  switch (type) {
    case 'heading': return { id, type, text: 'New section' }
    case 'quote': return { id, type, text: '**How might we** …' }
    case 'image': return { id, type, alt: '', src: '' }
    case 'tiles': return { id, type, tiles: [{ img: '', size: '2x1', bg: '#dde1f8', caption: '' }, { stat: '0', label: 'Describe the number', size: '2x1', bg: '#fce8c3' }] }
    case 'paywall': return { id, type, title: 'Want the full story?', body: "I'm happy to walk you through the details in a conversation.", sections: ['Iterations', 'Final screens'], img: '', email: 'manikc.design@gmail.com' }
    default: return { id, type: 'text', text: '' }
  }
}

export const slugifyTitle = t => String(t).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60)
