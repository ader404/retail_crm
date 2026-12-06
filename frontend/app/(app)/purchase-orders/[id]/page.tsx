'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, CheckCircle2, XCircle, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Header } from '@/components/layout/header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import api from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/utils'

export default function PurchaseOrderDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const queryClient = useQueryClient()
  const t = useTranslations('purchaseOrders')

  const { data: po, isLoading } = useQuery<any>({
    queryKey: ['purchase-order', params.id],
    queryFn: () => api.get(`/purchase-orders/${params.id}`).then(r => r.data),
    refetchOnWindowFocus: true,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['purchase-order', params.id] })
    queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
  }

  const receiveMutation = useMutation({
    mutationFn: () => api.patch(`/purchase-orders/${params.id}/receive`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', params.id] })
      toast.success(t('toasts.markedAsReceived'))
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? t('toasts.failedToUpdateStatus')),
  })

  const cancelMutation = useMutation({
    mutationFn: () => api.patch(`/purchase-orders/${params.id}/cancel`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', params.id] })
      toast.success(t('toasts.cancelledOrder'))
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? t('toasts.failedToCancel')),
  })

  const paymentStatusMutation = useMutation({
    mutationFn: (status: string) => api.patch(`/purchase-orders/${params.id}/payment-status`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order', params.id] })
      toast.success(t('toasts.paymentStatusUpdated'))
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? t('toasts.failedToUpdatePaymentStatus')),
  })

  if (!po) {
    return (
      <div className="flex flex-col flex-1">
        <Header title={t('pageTitle')} />
        <div className="flex-1 p-6">
          <p className="text-muted-foreground">{t('purchaseOrderNotFound')}</p>
        </div>
      </div>
    )
  }

  const actionable = po.status === 'PENDING' || po.status === 'PARTIAL'

  return (
    <div className="flex flex-col flex-1">
      <Header title={po.orderNumber} />
      <div className="flex-1 p-6 space-y-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" className="gap-2" onClick={() => router.push('/purchase-orders')}>
            <ArrowLeft className="h-4 w-4" />
            {t('pageTitle')}
          </Button>
          <div className="flex gap-2">
            <Badge variant={po.status === 'RECEIVED' ? 'default' : po.status === 'CANCELLED' ? 'destructive' : 'secondary'}>
              {t(`statuses.${po.status}`)}
            </Badge>
            <Badge variant={po.paymentStatus === 'PAID' ? 'default' : po.paymentStatus === 'PARTIALLY_PAID' ? 'secondary' : 'destructive'}>
              {t(`paymentStatuses.${po.paymentStatus}`)}
            </Badge>
          </div>
        </div>

        {actionable && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="gap-2" onClick={() => receiveMutation.mutate()} disabled={receiveMutation.isPending}>
              <CheckCircle2 className="h-4 w-4" />
              {t('actions.markAsReceived')}
            </Button>
            <Button size="sm" variant="destructive" className="gap-2" onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}>
              {t('actions.cancelOrder')}
            </Button>
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-muted-foreground" />
              <Select value={po.paymentStatus} onValueChange={(v) => paymentStatusMutation.mutate(v)}>
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PAID">{t('paymentStatuses.PAID')}</SelectItem>
                  <SelectItem value="PARTIALLY_PAID">{t('paymentStatuses.PARTIALLY_PAID')}</SelectItem>
                  <SelectItem value="UNPAID">{t('paymentStatuses.UNPAID')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t('detail.supplier')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">{po.supplier?.companyName}</p>
              {po.supplier?.phone && <p className="text-muted-foreground">{po.supplier.phone}</p>}
              {po.supplier?.email && <p className="text-muted-foreground">{po.supplier.email}</p>}
              <p className="text-muted-foreground">{t('detail.created', { date: formatDate(po.createdAt) })}</p>
              {po.expectedDelivery && (
                <p className="text-muted-foreground">{t('detail.expected', { date: formatDate(po.expectedDelivery) })}</p>
              )}
              {po.notes && <p className="text-muted-foreground">{t('detail.notes')}: {po.notes}</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t('detail.financialSummary')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('detail.subtotal')}</span>
                <span>{formatCurrency(po.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('detail.tax')}</span>
                <span>{formatCurrency(po.tax)}</span>
              </div>
              <div className="flex justify-between font-medium border-t pt-2">
                <span>{t('detail.total')}</span>
                <span>{formatCurrency(po.total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('detail.paid')}</span>
                <span>{formatCurrency(po.amountPaid)}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span>{t('detail.due')}</span>
                <span>{formatCurrency(po.amountDue)}</span>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t('detail.items')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('detail.product')}</TableHead>
                  <TableHead>{t('detail.sku')}</TableHead>
                  <TableHead className="text-right">{t('detail.quantity')}</TableHead>
                  <TableHead className="text-right">{t('detail.received')}</TableHead>
                  <TableHead className="text-right">{t('detail.unitPrice')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(po.items || []).map((item: any) => (
                  <TableRow key={item.id}>
                    <TableCell>{item.product?.name}</TableCell>
                    <TableCell>{item.product?.sku}</TableCell>
                    <TableCell className="text-right">{item.quantity}</TableCell>
                    <TableCell className="text-right">{item.receivedQty}</TableCell>
                    <TableCell className="text-right">{formatCurrency(item.costPrice)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {(po.payments || []).length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t('detail.paymentHistory')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('table.date')}</TableHead>
                    <TableHead>{t('detail.method')}</TableHead>
                    <TableHead className="text-right">{t('detail.paid')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(po.payments || []).map((p: any) => (
                    <TableRow key={p.id}>
                      <TableCell>{formatDate(p.createdAt)}</TableCell>
                      <TableCell>{p.paymentMethod}</TableCell>
                      <TableCell className="text-right">{formatCurrency(p.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
