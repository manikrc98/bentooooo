import { useRef, useEffect } from 'react'
import MessageBubble from './MessageBubble.jsx'

export default function MessageList({ messages, isLoading }) {
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
      {messages.length === 0 && !isLoading && (
        <div className="flex flex-col items-center justify-center h-full text-zinc-400 text-sm">
          <p className="font-medium mb-1">Portfolio Assistant</p>
          <p className="text-xs text-center max-w-[240px]">
            Ask me to create sections, add cards, update your bio, or help build your portfolio.
          </p>
        </div>
      )}

      {messages.map((msg, i) => (
        <MessageBubble key={i} message={msg} />
      ))}

      {isLoading && (
        <div className="flex gap-2 items-center">
          <div className="w-7 h-7 rounded-full skeleton-shimmer-light shrink-0" />
          <div className="flex flex-col gap-1.5 px-3 py-2.5 rounded-2xl rounded-tl-md bg-white border border-zinc-200">
            <div className="h-2.5 w-24 rounded-full skeleton-shimmer-light" />
            <div className="h-2.5 w-16 rounded-full skeleton-shimmer-light" />
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  )
}
