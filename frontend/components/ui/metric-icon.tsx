import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MetricIconProps {
  icon: LucideIcon
  className?: string
}

export function MetricIcon({ icon: Icon, className }: MetricIconProps) {
  return <Icon className={cn('h-4 w-4 shrink-0 text-foreground', className)} aria-hidden="true" />
}
