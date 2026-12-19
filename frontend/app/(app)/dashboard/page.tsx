'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from 'next-intl'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Package, AlertTriangle, Plus, ChevronLeft, ChevronRight, TrendingUp, ShoppingCart, Receipt, Users, Store, Loader2 } from 'lucide-react'
import { Header } from '@/components/layout/header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatCardSkeleton, ChartSkeleton, ListSkeleton } from '@/components/ui/skeletons'
import { MetricStrip } from '@/components/ui/metric-strip'
import { useDashboardStats, useDashboardChartData, useRecentSales, useLowStock } from '@/hooks/use-api'
import { usePrivacyStore } from '@/lib/stores/privacy-store'
import api from '@/lib/api'
import { formatCurrency } from '@/lib/utils'
import { ReceiptDialog } from '@/components/receipt/receipt-dialog'
import type { ReceiptSale } from '@/components/receipt/receipt-content'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatChartLabel(label: string, period: string) {
  if (period === 'day') return label
  if (period === 'year') return MONTHS[parseInt(label.split('-')[1], 10) - 1] ?? label
  if (period === 'month') return label.replace('-', '/')
  return label.slice(5).replace('-', '/')
}

export default function DashboardPage() {
  const router = useRouter()
  const t = useTranslations('dashboard')
  const tp = useTranslations('products')
  const queryClient = useQueryClient()
  const [stockItem, setStockItem] = useState<any>(null)
  const [stockQty, setStockQty] = useState('')
  const [receiptSale, setReceiptSale] = useState<ReceiptSale | null>(null)
  const [receiptLoadingId, setReceiptLoadingId] = useState<string | null>(null)
  const addStockMutation = useMutation({
    mutationFn: (data: { productId: string; quantity: number }) => api.post('/inventory/increment', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['low-stock'] })
      queryClient.invalidateQueries({ queryKey: ['products-all'] })
      queryClient.invalidateQueries({ queryKey: ['pos-products'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success(tp('toasts.stockUpdated'))
      setStockItem(null)
      setStockQty('')
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? tp('toasts.failedUpdateStock')),
  })
  const [period, setPeriod] = useState('week')
  const [salesPage, setSalesPage] = useState(1)
  const [lowStockPage, setLowStockPage] = useState(1)
  const [topLimit, setTopLimit] = useState('10')
  const hideNumbers = usePrivacyStore((state) => state.hideNumbers)
  const mask = (v: string) => (hideNumbers ? '••••' : v)

  async function openRecentSaleReceipt(saleId: string) {
    setReceiptLoadingId(saleId)
    try {
      const { data: sale } = await api.get(`/sales/${saleId}`)
      setReceiptSale({
        ...sale,
        subtotal: Number(sale.subtotal),
        discount: Number(sale.discount),
        tax: Number(sale.tax),
        total: Number(sale.total),
        amountPaid: sale.amountPaid == null ? undefined : Number(sale.amountPaid),
        amountDue: sale.amountDue == null ? undefined : Number(sale.amountDue),
        items: (sale.items ?? [])
          .filter((item: any) => !item.refundId)
          .map((item: any) => ({
            ...item,
            quantity: Number(item.quantity),
            sellingPrice: Number(item.sellingPrice),
            discount: Number(item.discount),
            total: Number(item.total),
            product: { name: item.product?.name ?? '', sku: item.product?.sku ?? '' },
          })),
      })
    } catch {
      toast.error(t('recentSales.receiptLoadFailed'))
    } finally {
      setReceiptLoadingId(null)
    }
  }

  const PERIODS = [
    { value: 'day', label: t('periods.day') },
    { value: 'week', label: t('periods.week') },
    { value: 'month', label: t('periods.month') },
    { value: 'year', label: t('periods.year') },
  ]

  const { data: stats, isLoading: statsLoading } = useDashboardStats()
  const { data: chartData = [], isLoading: chartLoading } = useDashboardChartData(period)
  const { data: recentSalesData, isLoading: salesLoading } = useRecentSales(10, salesPage)
  const recentSales = recentSalesData?.data || []
  const salesMeta = recentSalesData?.meta || { hasNextPage: false, hasPreviousPage: false }
  const { data: lowStockResult, isLoading: stockLoading } = useLowStock(10, lowStockPage)
  const lowStock = lowStockResult?.data ?? []
  const lowStockMeta = lowStockResult?.meta ?? {
    total: 0,
    page: 1,
    limit: 10,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  }

  useEffect(() => {
    if (lowStockResult && lowStockResult.meta.page !== lowStockPage) {
      setLowStockPage(lowStockResult.meta.page)
    }
  }, [lowStockResult, lowStockPage])

  // Top products by revenue (last 30 days)
  const today = new Date()
  const thirtyDaysAgo = new Date(today)
  thirtyDaysAgo.setDate(today.getDate() - 30)
  const dateFrom = thirtyDaysAgo.toISOString().split('T')[0]
  const dateTo = new Date(today)
  dateTo.setDate(dateTo.getDate() + 1) // Add 1 day to include today
  const dateToAdjusted = dateTo.toISOString().split('T')[0]

  const { data: topProducts = [] } = useQuery<any[]>({
    queryKey: ['dashboard-top-products', dateFrom, dateToAdjusted, topLimit],
    queryFn: () => api.get('/reports/top-products', { params: { dateFrom, dateTo: dateToAdjusted, limit: topLimit } }).then(r => r.data),
  })

  const kpis = [
    { label: t('kpis.todayRevenue'), value: mask(formatCurrency(stats?.todaySales ?? 0)), sub: t('kpis.todayRevenueSub', { count: stats?.todaySalesCount ?? 0 }), icon: TrendingUp, onClick: () => router.push('/revenue') },
    { label: t('kpis.monthlyRevenue'), value: mask(formatCurrency(stats?.monthlyRevenue ?? 0)), sub: t('kpis.monthlyRevenueSub', { count: stats?.monthlySalesCount ?? 0 }), icon: ShoppingCart, onClick: () => router.push('/revenue') },
    { label: t('kpis.todayExpenses'), value: mask(formatCurrency(stats?.todayExpenses ?? 0)), sub: t('kpis.todayExpensesSub', { amount: formatCurrency(stats?.monthlyExpenses ?? 0) }), icon: Receipt, onClick: () => router.push('/expenses') },
    { label: t('kpis.customers'), value: mask((stats?.totalCustomers ?? 0).toLocaleString()), sub: t('kpis.customersSub', { count: stats?.totalCustomers ?? 0 }), icon: Users, onClick: () => router.push('/customers') },
    { label: t('kpis.activeProducts'), value: mask((stats?.totalProducts ?? 0).toLocaleString()), sub: t('kpis.activeProductsSub'), icon: Package, onClick: () => router.push('/products') },
    { label: t('kpis.totalSales'), value: mask((stats?.totalSalesCount ?? 0).toLocaleString()), sub: t('kpis.totalSalesSub'), icon: Store, onClick: () => router.push('/sales') },
  ]

  return (
    <div className="flex flex-col flex-1">
      <Header title={t('title')} />
      <div className="flex-1 p-4 md:p-7 space-y-6">

        {/* KPI cards */}
        {statsLoading ? (
          <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-3 sm:divide-y-0 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => <StatCardSkeleton key={i} />)}
          </div>
        ) : (
          <MetricStrip items={kpis} className="sm:grid-cols-3 xl:grid-cols-6" />
        )}

        {/* Revenue vs expenses chart */}
        <div className="data-surface p-4 md:p-5">
          <div className="flex items-center justify-between mb-4 gap-2 flex-col sm:flex-row">
            <p className="text-sm font-semibold tracking-tight">{t('charts.revenueVsExpenses')}</p>
            <Select value={period} onValueChange={setPeriod}>
              <SelectTrigger className="w-full sm:w-36 h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PERIODS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={chartData} margin={{ top: 0, right: 0, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="exp" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--destructive))" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="hsl(var(--destructive))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="0" stroke="hsl(var(--border))" />
              <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={16} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={l => formatChartLabel(l, period)} />
              <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => mask(formatCurrency(v).replace(/\.00$/, ''))} />
              <Tooltip formatter={(v: number) => mask(formatCurrency(v))} labelFormatter={l => formatChartLabel(l, period)} contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 6, fontSize: 12 }} />
              <Area type="monotone" name="Revenue" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={2} fill="url(#rev)" />
              <Area type="monotone" name="Expenses" dataKey="expenses" stroke="hsl(var(--destructive))" strokeWidth={2} fill="url(#exp)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Top Products by Revenue (Last 30 Days) */}
        <div className="data-surface p-4 md:p-5">
          <div className="flex items-center justify-between mb-4 gap-2 flex-col sm:flex-row">
            <p className="text-sm font-semibold tracking-tight">{t('topProducts.title')}</p>
            <Select value={topLimit} onValueChange={setTopLimit}>
              <SelectTrigger className="w-[120px] h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['5', '10', '20', '30', '50'].map((n) => (
                  <SelectItem key={n} value={n}>{t('topProducts.show', { count: n })}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {topProducts.length ? (
            <ResponsiveContainer width="100%" height={Math.max(240, topProducts.length * 40)}>
              <BarChart data={topProducts} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="0" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} tickFormatter={v => mask(formatCurrency(v).replace(/\.00$/, ''))} />
                <YAxis type="category" dataKey="productName" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} width={120} />
                <Tooltip formatter={(v: number) => mask(formatCurrency(v))} contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 6, fontSize: 12 }} />
                <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[0,4,4,0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-muted-foreground text-sm">
              <Package className="h-5 w-5 mr-2 opacity-40" />
              {t('topProducts.noData')}
            </div>
          )}
        </div>

        {/* Recent sales + low stock */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="data-surface overflow-hidden">
            <div className="p-3 md:p-4 border-b flex items-center justify-between">
              <p className="text-sm font-semibold tracking-tight">{t('recentSales.title')}</p>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSalesPage(p => Math.max(1, p - 1))}
                  disabled={!salesMeta.hasPreviousPage}
                  className="h-8 w-8 p-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSalesPage(p => p + 1)}
                  disabled={!salesMeta.hasNextPage}
                  className="h-8 w-8 p-0"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="whitespace-nowrap">{t('recentSales.invoice')}</TableHead>
                    <TableHead className="whitespace-nowrap">{t('recentSales.customer')}</TableHead>
                    <TableHead className="whitespace-nowrap">{t('recentSales.method')}</TableHead>
                    <TableHead className="text-end whitespace-nowrap">{t('recentSales.total')}</TableHead>
                  </TableRow>
                </TableHeader>
              <TableBody>
                {!recentSales.length ? (
                  <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">{t('recentSales.noRecentSales')}</TableCell></TableRow>
                ) : recentSales.map((s: any) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs">
                      <button
                        type="button"
                        aria-label={`${t('recentSales.invoice')} ${s.invoiceNumber}`}
                        aria-busy={receiptLoadingId === s.id}
                        disabled={receiptLoadingId !== null}
                        onClick={() => openRecentSaleReceipt(s.id)}
                        className="inline-flex items-center gap-1 rounded-sm text-start text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
                      >
                        {receiptLoadingId === s.id && <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />}
                        {s.invoiceNumber}
                      </button>
                    </TableCell>
                    <TableCell className="text-sm">{s.customer?.name ?? <span className="text-muted-foreground">{t('recentSales.walkIn')}</span>}</TableCell>
                    <TableCell><Badge variant="outline" className="text-xs">{s.paymentMethod}</Badge></TableCell>
                    <TableCell className="text-end font-semibold text-sm">{mask(formatCurrency(Number(s.total)))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </div>

          <div className="data-surface">
            <div className="p-3 md:p-4 border-b flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <p className="text-sm font-semibold tracking-tight">{t('lowStock.title')}</p>
              {lowStockMeta.total > 0 && <Badge variant="destructive" className="ml-auto text-xs">{lowStockMeta.total}</Badge>}
            </div>
            <div className="divide-y">
              {stockLoading && !lowStockResult ? (
                <div className="p-3"><ListSkeleton items={3} /></div>
              ) : !lowStock.length ? (
                <div className="p-4 text-sm text-muted-foreground text-center">{t('lowStock.allOk')}</div>
              ) : lowStock.map((item: any) => (
                <div key={item.id} className="p-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => router.push(`/products?search=${encodeURIComponent(item.sku || item.productName)}`)}
                    aria-label={`${item.productName} (${item.sku})`}
                  >
                    <p className="text-sm font-medium truncate">{item.productName}</p>
                    <p className="text-xs text-muted-foreground">{item.sku}</p>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className={`text-sm font-bold ${item.quantity === 0 ? 'text-destructive' : item.quantity <= 5 ? 'text-amber-500' : 'text-stock-high'}`}>{mask(String(item.quantity))}</span>
                      <p className="text-xs text-muted-foreground">{t('lowStock.min')} {mask(String(item.minStock))}</p>
                    </div>
                    {!item.trackImei && (
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title={tp('stockDialog.title')} onClick={() => { setStockItem(item); setStockQty('') }}>
                        <Plus className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {lowStockMeta.totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 border-t p-2.5">
                <p className="text-xs text-muted-foreground">
                  {t('lowStock.page', { current: lowStockMeta.page, total: lowStockMeta.totalPages })}
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => setLowStockPage(page => Math.max(1, page - 1))}
                    disabled={!lowStockMeta.hasPreviousPage}
                    aria-label={t('lowStock.previousPage')}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 w-7 p-0"
                    onClick={() => setLowStockPage(page => page + 1)}
                    disabled={!lowStockMeta.hasNextPage}
                    aria-label={t('lowStock.nextPage')}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>


      <Dialog open={!!stockItem} onOpenChange={(open) => { if (!open) { setStockItem(null); setStockQty('') } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{tp('stockDialog.title')}</DialogTitle></DialogHeader>
          {stockItem && (
            <form
              className="space-y-3 mt-2"
              onSubmit={(e) => { e.preventDefault(); if (!stockQty) return; addStockMutation.mutate({ productId: stockItem.productId, quantity: Number(stockQty) }) }}
            >
              <div className="rounded-lg border p-3">
                <div className="font-medium text-sm">{stockItem.productName}</div>
                <div className="text-xs text-muted-foreground font-mono">{stockItem.sku}</div>
              </div>
              <div className="space-y-1.5">
                <Label>{tp('stockDialog.quantityToAdd')}</Label>
                <Input type="number" min="1" step="1" value={stockQty} onChange={(e) => setStockQty(e.target.value)} required autoFocus />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => { setStockItem(null); setStockQty('') }}>{tp('stockDialog.cancel')}</Button>
                <Button type="submit" disabled={!stockQty || addStockMutation.isPending}>
                  {addStockMutation.isPending ? tp('stockDialog.adding') : tp('stockDialog.addStock')}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ReceiptDialog sale={receiptSale} onClose={() => setReceiptSale(null)} />

      </div>
    </div>
  )
}
