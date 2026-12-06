'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Eye, PackageCheck } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import api from '@/lib/api'
import { formatCurrency, formatDate } from '@/lib/utils'

interface PurchaseOrderRow {
  id: string
  orderNumber: string
  status: string
  paymentStatus: string
  total: number
  amountPaid: number
  amountDue: number
  createdAt: string
  supplier?: { id: string; companyName: string }
}

export default function PurchaseOrdersPage() {
  const router = useRouter()
  const t = useTranslations('purchaseOrders')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const { data, isLoading } = useQuery<any>({
    queryKey: ['purchase-orders', statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (statusFilter !== 'ALL') params.set('status', statusFilter)
      return api.get(`/purchase-orders?${params}`).then(r => r.data)
    },
    refetchOnWindowFocus: true,
  })

  const orders: PurchaseOrderRow[] = data?.data || []

  const statusBadge = (status: string) => {
    const variant = status === 'RECEIVED' ? 'default' : status === 'CANCELLED' ? 'destructive' : 'secondary'
    return <Badge variant={variant as any}>{t(`statuses.${status}`)}</Badge>
  }

  const paymentBadge = (status: string) => {
    const variant = status === 'PAID' ? 'default' : status === 'PARTIALLY_PAID' ? 'secondary' : 'destructive'
    return <Badge variant={variant as any}>{t(`paymentStatuses.${status}`)}</Badge>
  }

  return (
    <div className="flex flex-col flex-1">
      <Header title={t('pageTitle')} description={t('pageDescription')} />
      <div className="flex-1 p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex gap-2">
            {['ALL', 'PENDING', 'RECEIVED', 'CANCELLED'].map(s => (
              <Button key={s} variant={statusFilter === s ? 'default' : 'outline'} size="sm" onClick={() => setStatusFilter(s)}>
                {s === 'ALL' ? 'All' : t(`statuses.${s}`)}
              </Button>
            ))}
          </div>
          <Button size="sm" className="gap-2" onClick={() => router.push('/products/bulk-purchase')}>
            <PackageCheck className="h-4 w-4" />
            {t('newPurchaseOrder')}
          </Button>
        </div>

        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('table.orderNumber')}</TableHead>
                  <TableHead>{t('table.supplier')}</TableHead>
                  <TableHead>{t('table.date')}</TableHead>
                  <TableHead className="text-right">{t('table.total')}</TableHead>
                  <TableHead className="text-right">{t('table.paid')}</TableHead>
                  <TableHead className="text-right">{t('table.due')}</TableHead>
                  <TableHead>{t('table.orderStatus')}</TableHead>
                  <TableHead>{t('table.paymentStatus')}</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                      ...
                    </TableCell>
                  </TableRow>
                ) : orders.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                      {t('emptyState')}
                    </TableCell>
                  </TableRow>
                ) : (
                  orders.map((order) => (
                    <TableRow
                      key={order.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => router.push(`/purchase-orders/${order.id}`)}
                    >
                      <TableCell className="font-medium">{order.orderNumber}</TableCell>
                      <TableCell>{order.supplier?.companyName}</TableCell>
                      <TableCell>{formatDate(order.createdAt)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(order.total)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(order.amountPaid)}</TableCell>
                      <TableCell className="text-right">{formatCurrency(order.amountDue)}</TableCell>
                      <TableCell>{statusBadge(order.status)}</TableCell>
                      <TableCell>{paymentBadge(order.paymentStatus)}</TableCell>
                      <TableCell>
                        <Eye className="h-4 w-4 text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
