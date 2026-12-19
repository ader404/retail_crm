import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MetricIcon } from '@/components/ui/metric-icon'

export interface MetricStripItem {
  label: string
  value: ReactNode
  sub?: ReactNode
  icon: LucideIcon
  onClick?: () => void
}

interface MetricStripProps {
  items: MetricStripItem[]
  className?: string
}

export function MetricStrip({ items, className }: MetricStripProps) {
  return (
    <div className={cn('grid grid-cols-2 divide-x divide-y divide-border sm:divide-y-0', className)}>
      {items.map((item) => {
        const content = (
          <>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <MetricIcon icon={item.icon} />
              <span>{item.label}</span>
            </div>
            <p className="mt-1 text-xl font-medium leading-7 tracking-tight tabular-data">{item.value}</p>
            {item.sub && <p className="mt-1 text-xs text-muted-foreground">{item.sub}</p>}
          </>
        )
        const className = 'min-w-0 px-4 py-2 text-start'

        return item.onClick ? (
          <button
            type="button"
            key={item.label}
            className={cn(className, 'transition-colors hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
            onClick={item.onClick}
          >
            {content}
          </button>
        ) : (
          <div key={item.label} className={className}>
            {content}
          </div>
        )
      })}
    </div>
  )
}
