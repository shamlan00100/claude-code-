import type { ReactNode } from 'react'

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-sand bg-white px-6 py-14 text-center">
      <h2 className="text-2xl text-ink">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">{body}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
