'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Search, ChevronLeft, ChevronRight, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Header } from '@/components/layout/header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import api from '@/lib/api'
import { formatCurrency, formatDateTime } from '@/lib/utils'

interface RefundRow {
  id: string; saleId: string; invoiceNumber: string
  customerName: string | null; cashierName: string | null
  amount: number; isFull: boolean; reason: string | null
  createdAt: string; cancelledAt: string | null
  items: { id: string; name: string; sku: string; quantity: number; total: number }[]
}

export default function RefundsPage() {
  const t = useTranslations('sales')
  const tCommon = useTranslations('common')
  const queryClient = useQueryClient()
  const router = useRouter()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [state, setState] = useState('ALL')
  const limit = 15

  const { data, isLoading } = useQuery<any>({
    queryKey: ['sale-refunds', page, search, state],
    queryFn: () =>
      api
        .get('/sales/refunds/list', { params: { page, limit, ...(search && { search }), ...(state !== 'ALL' && { state }) } })
        .then((r) => r.data),
  })
  const rows: RefundRow[] = data?.data ?? []
  const meta = data?.meta ?? { total: 0, page: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false }

  const cancelMutation = useMutation({
    mutationFn: (r: RefundRow) => api.patch(`/sales/${r.saleId}/refunds/${r.id}/cancel`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sale-refunds'] })
      queryClient.invalidateQueries({ queryKey: ['sales-all'] })
      toast.success(t('toast.refundCancelled'))
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? t('toast.refundCancelFailed')),
  })

  return (
    <div className="flex flex-col flex-1 min-w-0">
      <Header title={t('refundsPage.title')} />
      <div className="flex-1 min-w-0 p-3 md:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-semibold">{t('refundsPage.title')}</h1>
          <Button variant="outline" onClick={() => router.push('/sales')}>
            <ChevronLeft className="h-4 w-4 mr-2" />
            {t('backToSales')}
          </Button>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('searchPlaceholder')}
                className="pl-9"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              />
            </div>
            <Select value={state} onValueChange={(v) => { setState(v); setPage(1) }}>
              <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('refundsPage.all')}</SelectItem>
                <SelectItem value="active">{t('refundsPage.active')}</SelectItem>
                <SelectItem value="cancelled">{t('refundHistory.cancelled')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="text-sm text-muted-foreground">{t('records', { count: meta.total })}</div>
        </div>

        <div className="rounded-lg border bg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('table.date')}</TableHead>
                <TableHead>{t('table.invoice')}</TableHead>
                <TableHead>{t('table.customer')}</TableHead>
                <TableHead>{t('refundsPage.items')}</TableHead>
                <TableHead className="text-end">{t('refundsPage.amount')}</TableHead>
                <TableHead>{t('table.status')}</TableHead>
                <TableHead className="w-[140px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={7} className="h-24 text-center text-muted-foreground">{t('table.loading')}</TableCell></TableRow>
              ) : rows.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="h-24 text-center text-muted-foreground">{t('refundsPage.empty')}</TableCell></TableRow>
              ) : rows.map((r) => (
                <TableRow key={r.id} className={r.cancelledAt ? 'opacity-60' : undefined}>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(r.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">
                    <button className="hover:underline" onClick={() => router.push(`/sales?saleId=${r.saleId}`)}>{r.invoiceNumber}</button>
                  </TableCell>
                  <TableCell className="text-sm">{r.customerName ?? t('walkIn')}</TableCell>
                  <TableCell className="text-sm">
                    {r.items.map((i) => (
                      <div key={i.id}>{i.name} × {i.quantity}</div>
                    ))}
                  </TableCell>
                  <TableCell className={`text-end font-medium ${r.cancelledAt ? 'line-through' : ''}`}>{formatCurrency(r.amount)}</TableCell>
                  <TableCell>
                    {r.cancelledAt
                      ? <Badge variant="secondary">{t('refundHistory.cancelled')}</Badge>
                      : <Badge variant={r.isFull ? 'destructive' : 'warning'}>{r.isFull ? t('refundsPage.full') : t('refundsPage.partial')}</Badge>}
                  </TableCell>
                  <TableCell>
                    {!r.cancelledAt && (
                      <Button variant="outline" size="sm" disabled={cancelMutation.isPending} onClick={() => cancelMutation.mutate(r)}>
                        <Undo2 className="h-3.5 w-3.5 mr-1.5" />
                        {t('refundHistory.cancelRefund')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {meta.totalPages > 1 && (
          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              {t('pagination.pageOf', { page: meta.page, totalPages: meta.totalPages, total: meta.total })}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p - 1)} disabled={!meta.hasPreviousPage || isLoading}>
                <ChevronLeft className="h-4 w-4 mr-1" />
                {tCommon('previous')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={!meta.hasNextPage || isLoading}>
                {tCommon('next')}
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
