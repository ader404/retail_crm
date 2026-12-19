'use client'

import { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Search, Plus, Minus, Trash2, ShoppingCart, CreditCard, Banknote, X, Package, ScanBarcode, User, Clock, Edit2, Smartphone, ChevronUp, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Header } from '@/components/layout/header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CustomerSelectionModal } from '@/components/pos/customer-selection-modal'
import { EditCartItemModal } from '@/components/pos/edit-cart-item-modal'
import { HoldSalesModal } from '@/components/pos/hold-sales-modal'
import { AuthImage } from '@/components/ui/auth-image'
import { useAuth } from '@/contexts/auth-context'
import api from '@/lib/api'
import { formatCurrency } from '@/lib/utils'
import { ReceiptDialog } from '@/components/receipt/receipt-dialog'
import type { ReceiptSale } from '@/components/receipt/receipt-content'

interface Product {
  id: string; name: string; sku: string; barcode?: string; sellingPrice: number; costPrice: number; imageUrl?: string
  category: { name: string }; brand?: { name: string }
  inventory?: { quantity: number } | null; trackImei?: boolean
  _count?: { imeiDevices: number }
}
interface Customer { id: string; name: string; phone?: string }
interface CartItem { lineId: string; product: Product; quantity: number; price: number; discount: number; imeiDeviceIds?: string[]; imeiNumbers?: string[] }

// Unique per-line key; falls back to product id for held sales persisted by older versions
function lineKey(item: CartItem): string {
  return item.lineId ?? item.product.id
}

function makeLineId(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export default function POSPage() {
  const t = useTranslations('pos')
  const { user, hasPermission } = useAuth()
  const canEditSales = hasPermission('sales.edit')
  const PAYMENT_METHODS = [
    { value: 'CASH', label: t('payment.methods.cash'), icon: Banknote },
    { value: 'CARD', label: t('payment.methods.card'), icon: CreditCard },
    { value: 'BANK_TRANSFER', label: t('payment.methods.bankTransfer'), icon: CreditCard },
    { value: 'QR', label: t('payment.methods.qr'), icon: ScanBarcode },
  ]
  const queryClient = useQueryClient()
  const [userId, setUserId] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])
  // Mobile only: the cart is a collapsible bottom panel so it never hides the product grid.
  const [cartOpen, setCartOpen] = useState(false)
  const [discount, setDiscount] = useState(0)
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>('PERCENTAGE')
  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [cashReceived, setCashReceived] = useState('')
  const [amountPaid, setAmountPaid] = useState('')
  const [receiptSale, setReceiptSale] = useState<ReceiptSale | null>(null)
  const [customerModalOpen, setCustomerModalOpen] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null)
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [selectedBrand, setSelectedBrand] = useState<string>('all')
  const [editingItem, setEditingItem] = useState<CartItem | null>(null)
  const [holdSalesOpen, setHoldSalesOpen] = useState(false)
  const [heldSales, setHeldSales] = useState<any[]>([])
  const [imeiDialogProduct, setImeiDialogProduct] = useState<Product | null>(null)
  const [availableImeis, setAvailableImeis] = useState<any[]>([])
  const [selectedImeis, setSelectedImeis] = useState<string[]>([])
  const [imeiInput, setImeiInput] = useState('')

  // Load held sales from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem('pos-held-sales')
    if (saved) {
      try {
        setHeldSales(JSON.parse(saved))
      } catch (e) {
        console.error('Failed to load held sales:', e)
      }
    }
  }, [])

  // Save held sales to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('pos-held-sales', JSON.stringify(heldSales))
  }, [heldSales])

  // Auto-set logged-in user as cashier
  useEffect(() => {
    if (user?.id && !userId) {
      setUserId(user.id)
    }
  }, [user, userId])

  // Fetch all data without pagination for POS (pass high limit)
  const { data: productsData, isLoading: productsLoading, isError: productsError, refetch: refetchProducts } = useQuery<any>({
    queryKey: ['pos-products'],
    queryFn: () => api.get('/products?limit=1000').then(r => r.data)
  })
  const products = productsData?.data || []

  const { data: customersData } = useQuery<any>({
    queryKey: ['customers-all'],
    queryFn: () => api.get('/customers?limit=100').then(r => r.data)
  })
  const customers = customersData?.data || []

  const { data: usersData } = useQuery<any>({
    queryKey: ['users-all'],
    queryFn: () => api.get('/users?limit=100').then(r => r.data)
  })
  const users = usersData || []

  const { data: categoriesData } = useQuery<any>({
    queryKey: ['categories-all'],
    queryFn: () => api.get('/products/categories').then(r => r.data)
  })
  const categories = categoriesData || []

  const { data: brandsData } = useQuery<any>({
    queryKey: ['brands-all'],
    queryFn: () => api.get('/products/brands').then(r => r.data)
  })
  const brands = brandsData || []

  const saleMutation = useMutation({
    mutationFn: (data: any) => api.post('/sales', data),
    onSuccess: (res) => {
      toast.success(t('toast.saleCompleted', { invoiceNumber: res.data.invoiceNumber }))
      setCart([]); setDiscount(0); setDiscountType('PERCENTAGE'); setCustomerId(''); setSelectedCustomer(null); setPaymentOpen(false); setCashReceived(''); setAmountPaid('')
      setReceiptSale(res.data)
      queryClient.invalidateQueries({ queryKey: ['pos-products'] })
    },
    onError: (e: any) => toast.error(e.response?.data?.message ?? t('toast.saleFailed')),
  })

  const filtered = products.filter((p: any) => {
    // Search filter
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.sku ?? '').toLowerCase().includes(search.toLowerCase()) ||
      (p.barcode ?? '').toLowerCase().includes(search.toLowerCase())

    // Category filter
    const matchesCategory = selectedCategory === 'all' || p.category?.id === selectedCategory

    // Brand filter
    const matchesBrand = selectedBrand === 'all' || p.brand?.id === selectedBrand

    return matchesSearch && matchesCategory && matchesBrand
  })

  function getStock(p: Product) {
    // For products that track IMEI, use the count of available IMEI devices
    if (p.trackImei && p._count?.imeiDevices !== undefined) {
      return p._count.imeiDevices
    }
    // Otherwise use inventory quantity
    return p.inventory?.quantity ?? 0
  }

async function handleBarcode(code: string) {
    const trimmed = code.trim()
    if (!trimmed) return
    if (/^\d{4,15}$/.test(trimmed)) {
      try {
        const { data: found } = await api.get(`/imei/search?q=${encodeURIComponent(trimmed)}`)
        const devices = Array.isArray(found) ? found.filter((d: any) => String(d.imei).endsWith(trimmed)) : []
        if (devices.length > 0) {
          const availableList = devices.filter((d: any) => d.status === 'AVAILABLE')
          if (availableList.length > 1) {
            toast.error(`${availableList.length} devices end with ${trimmed} — type more digits`)
            return
          }
          const available = availableList[0]
          if (available) {
            const product = products.find((p: any) => p.id === available.productId)
            if (product) {
              setCart(prev => [...prev, { lineId: makeLineId(), product, quantity: 1, price: product.sellingPrice, discount: 0, imeiDeviceIds: [available.id], imeiNumbers: [available.imei] }])
              setSearch('')
              return
            }
          } else {
            toast.error(t('toast.imeiAlreadySold'))
            setSearch('')
            return
          }
        }
      } catch {}
    }
    const local = products.find((p: any) => p.barcode === trimmed || p.sku === trimmed)
    if (local) { addToCart(local); setSearch(''); return }
    try {
      const { data } = await api.get<Product | null>(`/products/barcode/${encodeURIComponent(trimmed)}`)
      if (data) { addToCart(data); setSearch('') } else { toast.error(t('toast.barcodeNotFound', { code: trimmed })) }
    } catch {
      toast.error(t('toast.barcodeNotFound', { code: trimmed }))
    }
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && search.trim()) {
      e.preventDefault()
      handleBarcode(search)
    }
  }

  async function handleImeiLookup() {
    const imei = imeiInput.trim()
    // Full IMEI (15 digits) or just the last 4+ digits
    if (!/^\d{4,15}$/.test(imei)) { toast.error(t('imeiDialog.enterValidImei')); return }
    try {
      const result = await api.get(`/imei/search?q=${encodeURIComponent(imei)}`)
      const all = result.data
      // A partial entry means the END of the IMEI; a full one must match exactly
      const devices = (all || []).filter((d: any) => String(d.imei).endsWith(imei))
      if (devices.length === 0) { toast.error(t('imeiDialog.deviceNotFound')); return }
      const availableList = devices.filter((d: any) => d.status === 'AVAILABLE')
      if (availableList.length === 0) { toast.error(t('imeiDialog.alreadySold')); return }
      if (availableList.length > 1) {
        toast.error(`${availableList.length} devices end with ${imei} — type more digits`)
        return
      }
      const available = availableList[0]
      const product = products.find((p: any) => p.id === available.productId)
      if (!product) { toast.error(t('imeiDialog.productNotFound')); return }
      addToCart(product, available.id, available.imei)
      setImeiInput('')
    } catch (e) {
      toast.error(t('toast.imeiFetchFailed'))
    }
  }

  function addToCart(product: Product, imeiDeviceId?: string, imeiNumber?: string) {
    if (product.trackImei && !imeiDeviceId) {
      setImeiDialogProduct(product)
      setSelectedImeis([])
      api.get(`/imei/product/${product.id}/available`).then(res => {
        setAvailableImeis(res.data || [])
      }).catch(() => {
        setAvailableImeis([])
        toast.error(t('toast.imeiFetchFailed'))
      })
      return
    }
    const stock = getStock(product)
    // One cart line per product — IMEI devices always merge into the product's
    // single line, so a product can never appear twice in the cart.
    const existing = cart.find(i => i.product.id === product.id)
    const currentQty = existing?.quantity ?? 0
    if (currentQty >= stock) { toast.error(t('toast.noMoreStock')); return }
    setCart(prev => {
      if (existing && imeiDeviceId) {
        // Barcode-scanned IMEI joins the product's grouped line
        return prev.map(i => lineKey(i) === lineKey(existing)
          ? {
              ...i,
              quantity: i.quantity + 1,
              imeiDeviceIds: [...(i.imeiDeviceIds || []), imeiDeviceId],
              imeiNumbers: imeiNumber ? [...(i.imeiNumbers || []), imeiNumber] : (i.imeiNumbers || []),
            }
          : i)
      }
      if (existing) {
        return prev.map(i => lineKey(i) === lineKey(existing) ? { ...i, quantity: i.quantity + 1 } : i)
      }
      return [...prev, { lineId: makeLineId(), product, quantity: 1, price: product.sellingPrice, discount: 0, ...(imeiDeviceId ? { imeiDeviceIds: [imeiDeviceId], imeiNumbers: imeiNumber ? [imeiNumber] : [] } : {}) }]
    })
  }

  function handleImeiConfirm() {
    if (!imeiDialogProduct || selectedImeis.length === 0) return
    const product = imeiDialogProduct
    const selectedNumbers = availableImeis
      .filter((d: any) => selectedImeis.includes(d.id))
      .map((d: any) => d.imei)
    setCart(prev => {
      // Group into the product's single line: selecting IMEIs twice yields one
      // line carrying all chosen devices, never a duplicate product row.
      const existing = prev.find(i => i.product.id === product.id)
      if (existing) {
        const mergedImeis = [...new Set([...(existing.imeiDeviceIds || []), ...selectedImeis])]
        const mergedNumbers = [...(existing.imeiNumbers || []), ...selectedNumbers.filter((n: string) => !(existing.imeiNumbers || []).includes(n))]
        return prev.map(i => lineKey(i) === lineKey(existing)
          ? { ...i, quantity: mergedImeis.length, imeiDeviceIds: mergedImeis, imeiNumbers: mergedNumbers }
          : i)
      }
      return [...prev, { lineId: makeLineId(), product, quantity: selectedImeis.length, price: product.sellingPrice, discount: 0, imeiDeviceIds: selectedImeis, imeiNumbers: selectedNumbers }]
    })
    setImeiDialogProduct(null)
    setSelectedImeis([])
  }

  function updateQty(id: string, delta: number) {
    const item = cart.find(i => lineKey(i) === id)
    if (!item) return
    const stockLimit = item.imeiDeviceIds?.length ?? getStock(item.product)
    if (delta > 0 && item.quantity >= stockLimit) {
      toast.error(t('toast.noMoreStock'))
      return
    }

    setCart(prev => prev.map(i => {
      if (lineKey(i) !== id) return i
      const max = Math.max(1, i.imeiDeviceIds?.length ?? getStock(i.product))
      const next = Math.max(1, i.quantity + delta)
      return { ...i, quantity: Math.min(next, max) }
    }))
  }

  function updatePrice(id: string, price: number) {
    setCart(prev => prev.map(i => lineKey(i) === id ? { ...i, price } : i))
  }

  function removeFromCart(id: string) { setCart(prev => prev.filter(i => lineKey(i) !== id)) }

  function handleEditItem(item: CartItem) {
    setEditingItem(item)
  }

  function handleSaveEditedItem(itemId: string, updates: { quantity: number; price: number; discount: number; discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' }) {
    setCart(prev => prev.map(i => {
      if (lineKey(i) === itemId) {
        // IMEI lines: quantity is dictated by the selected devices (the backend
        // validates device count == quantity per product).
        const stockLimit = i.imeiDeviceIds?.length ?? getStock(i.product)
        const quantity = i.imeiDeviceIds?.length
          ? i.imeiDeviceIds.length
          : Math.min(Math.max(1, updates.quantity), Math.max(1, stockLimit))
        return {
          ...i,
          quantity,
          price: updates.price,
          discount: updates.discount
        }
      }
      return i
    }))
    setEditingItem(null)
  }

  function handleHoldSale(name: string) {
    const newHeldSale = {
      id: `held-${Date.now()}`,
      name,
      cart,
      discount,
      discountType,
      customerId,
      customerName: selectedCustomer?.name,
      timestamp: Date.now()
    }
    setHeldSales(prev => [...prev, newHeldSale])
    setCart([])
    setDiscount(0)
    setDiscountType('PERCENTAGE')
    setCustomerId('')
    setSelectedCustomer(null)
    toast.success(t('toast.saleHeld'))
  }

  function handleResumeSale(sale: any) {
    setCart(canEditSales
      ? sale.cart
      : sale.cart.map((item: CartItem) => ({ ...item, price: item.product.sellingPrice, discount: 0 })))
    setDiscount(canEditSales ? sale.discount : 0)
    setDiscountType(sale.discountType)
    if (sale.customerId) {
      setCustomerId(sale.customerId)
      setSelectedCustomer({ id: sale.customerId, name: sale.customerName })
    }
    setHeldSales(prev => prev.filter(s => s.id !== sale.id))
    toast.success(t('toast.saleResumed'))
  }

  function handleDeleteHeldSale(id: string) {
    setHeldSales(prev => prev.filter(s => s.id !== id))
  }

  // Line total matches backend semantics: (sellingPrice - fixed per-unit discount) * quantity.
  // Percentage discount is clamped at 100% exactly like the backend, so what
  // the cashier sees is always what will actually be charged.
  const subtotal = cart.reduce((s, i) => s + (i.price - i.discount) * i.quantity, 0)
  const safeDiscount = Math.max(0, discount)
  const discountAmount = discountType === 'PERCENTAGE' ? (subtotal * Math.min(safeDiscount, 100) / 100) : safeDiscount
  const total = Math.max(0, subtotal - discountAmount)
  const paidAmount = amountPaid ? Number(amountPaid) : (paymentMethod === 'CASH' && cashReceived ? Number(cashReceived) : total)
  const change = paymentMethod === 'CASH' ? Math.max(0, Number(cashReceived) - total) : 0
  const amountDue = Math.max(0, total - paidAmount)

  function handleCheckout() {
    if (cart.length === 0) { toast.error(t('toast.cartEmpty')); return }
    if (!userId) { toast.error(t('toast.selectCashierFirst')); return }

    const finalAmountPaid = amountPaid ? Number(amountPaid) : (paymentMethod === 'CASH' && cashReceived ? Number(cashReceived) : total)

    saleMutation.mutate({
      userId,
      customerId: (customerId && customerId !== 'walkin') ? customerId : undefined,
      paymentMethod,
      discount: discountType === 'PERCENTAGE' ? Math.min(safeDiscount, 100) : discountAmount,
      discountType,
      amountPaid: Math.min(finalAmountPaid, total),
      items: cart.map(i => ({ productId: i.product.id, quantity: i.imeiDeviceIds?.length || i.quantity, costPrice: i.product.costPrice, sellingPrice: i.price, discount: i.discount, imeiDeviceIds: i.imeiDeviceIds })),
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <Header title={t('title')} />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left — product grid */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:border-e">
          <div className="p-3 md:p-4 border-b space-y-3">
            {/* Customer Selection */}
            <Button
              type="button"
              variant="outline"
              onClick={() => setCustomerModalOpen(true)}
              className="w-full justify-start h-10"
            >
              <User className="me-2 h-4 w-4 shrink-0" />
              {selectedCustomer ? (
                <span className="truncate font-medium">{selectedCustomer.name}</span>
              ) : (
                <span className="text-muted-foreground">{t('filters.walkInCustomer')}</span>
              )}
            </Button>

            {/* Search and filters */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_140px_140px_auto]">
              <div className="relative col-span-2 min-w-0 sm:col-span-1">
                <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={t('search.placeholder')}
                  placeholder={t('search.placeholder')}
                  className="h-9 ps-9 pe-9"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                />
                {search && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('search.clearSearch')}
                    onClick={() => setSearch('')}
                    className="absolute end-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger aria-label={t('productFilters.allCategories')} className="h-9 w-full">
                  <SelectValue placeholder={t('productFilters.allCategories')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('productFilters.allCategories')}</SelectItem>
                  {categories.map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedBrand} onValueChange={setSelectedBrand}>
                <SelectTrigger aria-label={t('productFilters.allBrands')} className="h-9 w-full">
                  <SelectValue placeholder={t('productFilters.allBrands')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('productFilters.allBrands')}</SelectItem>
                  {brands.map((b: any) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(selectedCategory !== 'all' || selectedBrand !== 'all') && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => { setSelectedCategory('all'); setSelectedBrand('all') }}
                  className="col-span-2 h-9 sm:col-span-1"
                >
                  {t('productFilters.resetFilters')}
                </Button>
              )}
            </div>

            {/* IMEI Scanner */}
            <div className="relative">
              <ScanBarcode className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="pos-imei-input"
                aria-label={t('imeiDialog.scanImei')}
                placeholder={t('imeiDialog.scanImei')}
                className="h-9 ps-9 font-mono text-xs"
                value={imeiInput}
                onChange={(e) => setImeiInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleImeiLookup()}
              />
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto p-3 md:grid-cols-3 md:p-4 lg:grid-cols-4 xl:grid-cols-5">
            {productsLoading ? (
              <div role="status" aria-label={t('search.loading')} className="col-span-full grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 10 }, (_, index) => (
                  <div key={index} aria-hidden="true" className="animate-pulse rounded-md border bg-card p-2.5">
                    <div className="aspect-[16/9] rounded-sm bg-muted" />
                    <div className="mt-3 h-3 w-4/5 rounded bg-muted" />
                    <div className="mt-2 h-3 w-2/5 rounded bg-muted" />
                    <div className="mt-4 h-4 w-1/2 rounded bg-muted" />
                  </div>
                ))}
              </div>
            ) : productsError && products.length === 0 ? (
              <div role="alert" className="col-span-full flex flex-col items-center justify-center gap-3 py-12 text-center">
                <Package className="h-8 w-8 text-muted-foreground" />
                <p className="max-w-sm text-sm text-muted-foreground">{t('search.loadError')}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => refetchProducts()}>
                  {t('search.retry')}
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <div role="status" aria-live="polite" className="col-span-full flex flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
                <Package className="h-8 w-8 opacity-60" />
                <p className="text-sm">{products.length === 0 ? t('search.noProducts') : t('search.noResults')}</p>
              </div>
            ) : (
              filtered.map((p: any) => {
              const stock = getStock(p)
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={stock === 0}
                  onClick={() => addToCart(p)}
                  className="group min-w-0 rounded-md border border-border bg-card p-2.5 text-start transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <div className="relative mb-2.5 aspect-[16/9] overflow-hidden rounded-sm bg-muted">
                    <AuthImage
                      src={p.imageUrl}
                      alt={p.name}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      fallback={<div className="flex h-full w-full items-center justify-center"><Package className="h-7 w-7 text-muted-foreground" /></div>}
                    />
                  </div>
                  <h3 className="line-clamp-2 min-h-9 text-sm font-medium leading-tight">{p.name}</h3>
                  <div className="mt-3 truncate text-sm font-semibold tabular-nums text-foreground">{formatCurrency(p.sellingPrice)}</div>
                  <div className={`mt-1 text-xs ${stock > 0 ? 'text-muted-foreground' : 'text-destructive'}`}>
                    {stock > 0 ? t('product.left', { count: stock }) : t('product.out')}
                  </div>
                </button>
              )
            }))}
          </div>
        </div>

        {/* Right — cart */}
        <div className="flex min-h-0 w-full flex-col border-t lg:w-80 lg:border-t-0 xl:w-96">
          <div className="flex shrink-0 items-center gap-2 border-b p-3 md:p-4">
            <button
              type="button"
              aria-expanded={cartOpen}
              aria-controls="pos-cart-content"
              onClick={() => setCartOpen(open => !open)}
              className="flex min-w-0 flex-1 items-center gap-2 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <ShoppingCart className="h-4 w-4 shrink-0" />
              <span className="truncate text-sm font-medium">{t('cart.title')}</span>
              <Badge variant="secondary" className="shrink-0">{t('cart.items', { count: cart.length })}</Badge>
              {!cartOpen && cart.length > 0 && (
                <span className="ms-auto truncate text-sm font-semibold tabular-nums">{formatCurrency(total)}</span>
              )}
              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border">
                {cartOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
              </span>
            </button>
            <div className="hidden min-w-0 flex-1 items-center gap-2 lg:flex">
              <ShoppingCart className="h-4 w-4 shrink-0" />
              <span className="truncate text-sm font-medium">{t('cart.title')}</span>
              <Badge variant="secondary" className="shrink-0">{t('cart.items', { count: cart.length })}</Badge>
              {cart.length > 0 && <span className="ms-auto text-sm font-semibold tabular-nums">{formatCurrency(total)}</span>}
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t('holdSales.title')}
              className="h-8 w-8 shrink-0"
              onClick={() => setHoldSalesOpen(true)}
              title={t('holdSales.title')}
            >
              <Clock className="h-4 w-4" />
            </Button>
          </div>

          <div id="pos-cart-content" className={`min-h-0 flex-1 overflow-y-auto max-h-[40vh] lg:max-h-none ${cartOpen ? '' : 'hidden lg:block'}`}>
            {cart.length === 0 ? (
              <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-muted-foreground">
                <ShoppingCart className="h-7 w-7 opacity-50" />
                <p>{t('cart.empty')}</p>
              </div>
            ) : (
              <div className="divide-y">
                {cart.map(item => (
                  <div key={lineKey(item)} className="space-y-2.5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{item.product.name}</div>
                        {item.imeiNumbers && item.imeiNumbers.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.imeiNumbers.map((imei, idx) => (
                              <Badge key={idx} variant="outline" className="text-[10px] font-mono">
                                <Smartphone className="me-1 h-2.5 w-2.5" />
                                {imei}
                              </Badge>
                            ))}
                          </div>
                        )}
                        <div className="mt-1 flex items-center gap-2">
                          <Label htmlFor={`pos-price-${lineKey(item)}`} className="sr-only">{t('editItem.unitPrice')}</Label>
                          <Input
                            id={`pos-price-${lineKey(item)}`}
                            type="number" min="0" step="0.01"
                            value={item.price}
                            disabled={!canEditSales}
                            onChange={e => updatePrice(lineKey(item), Number(e.target.value))}
                            aria-label={t('editItem.unitPrice')}
                            className="h-8 w-28 text-end text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {canEditSales && (
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleEditItem(item)} aria-label={t('cart.editItem', { product: item.product.name })} title={t('cart.editItem', { product: item.product.name })}>
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => removeFromCart(lineKey(item))} aria-label={t('cart.removeItem', { product: item.product.name })} title={t('cart.removeItem', { product: item.product.name })}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label={t('cart.decreaseQuantity', { product: item.product.name })} onClick={() => updateQty(lineKey(item), -1)}><Minus className="h-3 w-3" /></Button>
                        <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                        <Button type="button" variant="outline" size="icon" className="h-8 w-8" aria-label={t('cart.increaseQuantity', { product: item.product.name })} onClick={() => updateQty(lineKey(item), 1)}><Plus className="h-3 w-3" /></Button>
                      </div>
                      <span className="text-sm font-medium tabular-nums">{formatCurrency((item.price - item.discount) * item.quantity)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Totals + checkout */}
          <div className="shrink-0 space-y-2 border-t p-3 md:p-4">
            <div className={`space-y-1.5 text-sm ${cartOpen ? '' : 'hidden lg:block'}`}>
              <div className="flex justify-between text-muted-foreground"><span>{t('totals.subtotal')}</span><span>{formatCurrency(subtotal)}</span></div>
              {canEditSales && (
                <div className="flex items-center gap-2">
                  <Select value={discountType} onValueChange={(v: 'PERCENTAGE' | 'FIXED_AMOUNT') => setDiscountType(v)}>
                    <SelectTrigger className="h-7 w-24 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PERCENTAGE">{t('totals.percentage')}</SelectItem>
                      <SelectItem value="FIXED_AMOUNT">{t('totals.fixedAmount')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input type="number" min="0" max={discountType === 'PERCENTAGE' ? 100 : undefined} step="0.01" value={discount || ''} placeholder="0.00" onChange={e => setDiscount(Math.max(0, Number(e.target.value) || 0))} className="h-7 flex-1 text-end text-sm" />
                </div>
              )}
              {discount > 0 && (
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{t('totals.discountAmount')}</span>
                  <span>-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-base pt-1.5 border-t"><span>{t('totals.total')}</span><span>{formatCurrency(total)}</span></div>
            </div>
            <Button className="w-full" size="lg" disabled={cart.length === 0} onClick={() => setPaymentOpen(true)}>
              {t('checkout.charge', { amount: formatCurrency(total) })}
            </Button>
          </div>
        </div>
      </div>

      {/* Payment modal */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t('payment.completePayment')}</DialogTitle></DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>{t('totals.subtotal')}</span>
                <span className="tabular-nums">{formatCurrency(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{t('totals.discountAmount')}</span>
                  <span className="tabular-nums">-{formatCurrency(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t pt-2 text-base font-semibold">
                <span>{t('totals.total')}</span>
                <span className="tabular-nums">{formatCurrency(total)}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button key={m.value} type="button" aria-pressed={paymentMethod === m.value} onClick={() => setPaymentMethod(m.value)}
                  className={`flex items-center gap-2 rounded-md border p-3 text-start text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${paymentMethod === m.value ? 'border-primary bg-primary/5' : 'hover:bg-accent/50'}`}>
                  <m.icon className="h-4 w-4" />{m.label}
                </button>
              ))}
            </div>

            {/* Partial Payment Option - Only for registered customers */}
            {customerId && customerId !== 'walkin' && (
              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between text-sm">
                  <Label htmlFor="pos-amount-paid">{t('payment.partialPayment')}</Label>
                  <span className="text-xs text-muted-foreground">{t('payment.optional')}</span>
                </div>
                <Input
                  id="pos-amount-paid"
                  type="number"
                  min="0"
                  max={total}
                  step="0.01"
                  value={amountPaid}
                  onChange={e => setAmountPaid(e.target.value)}
                  placeholder={t('payment.fullAmount', { amount: formatCurrency(total) })}
                  className="text-end text-sm"
                />
                {amountPaid && Number(amountPaid) < total && (
                  <div className="text-xs space-y-1">
                    <div className="flex justify-between text-muted-foreground">
                      <span>{t('payment.amountPaid')}</span>
                      <span className="font-medium text-foreground">{formatCurrency(Number(amountPaid))}</span>
                    </div>
                    <div className="flex justify-between text-red-600 font-semibold">
                      <span>{t('payment.amountDue')}</span>
                      <span>{formatCurrency(amountDue)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {paymentMethod === 'CASH' && (
              <div className="space-y-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pos-cash-received">{t('payment.cashReceived')}</Label>
                  <Input id="pos-cash-received" type="number" min="0" step="0.01" value={cashReceived} onChange={e => setCashReceived(e.target.value)} autoFocus className="text-end" />
                </div>
                {Number(cashReceived) > 0 && <div className="flex justify-between text-sm font-medium"><span>{t('payment.change')}</span><span className="text-emerald-500">{formatCurrency(change)}</span></div>}
              </div>
            )}

            <Button
              className="w-full"
              size="lg"
              disabled={
                saleMutation.isPending ||
                (paymentMethod === 'CASH' && !amountPaid && Number(cashReceived) < total) ||
                (!!amountPaid && Number(amountPaid) <= 0)
              }
              onClick={handleCheckout}
            >
              {saleMutation.isPending ? t('payment.processing') :
               amountPaid && Number(amountPaid) < total ? t('payment.confirmPartialPayment') :
               t('payment.confirmSale')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ReceiptDialog sale={receiptSale} onClose={() => setReceiptSale(null)} />

      <CustomerSelectionModal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        onSelect={(customer) => {
          setSelectedCustomer(customer)
          setCustomerId(customer?.id || '')
        }}
        selectedCustomerId={customerId}
      />

      {canEditSales && (
        <EditCartItemModal
          item={editingItem}
          open={!!editingItem}
          maxQuantity={editingItem?.imeiDeviceIds?.length ?? (editingItem ? getStock(editingItem.product) : 1)}
          onClose={() => setEditingItem(null)}
          onSave={handleSaveEditedItem}
        />
      )}

      <HoldSalesModal
        open={holdSalesOpen}
        onClose={() => setHoldSalesOpen(false)}
        heldSales={heldSales}
        onResume={handleResumeSale}
        onDelete={handleDeleteHeldSale}
        onHold={handleHoldSale}
        currentCart={cart}
      />

      <Dialog open={!!imeiDialogProduct} onOpenChange={(open) => { if (!open) { setImeiDialogProduct(null); setSelectedImeis([]) } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5" />
              {t('imeiDialog.title')}
            </DialogTitle>
          </DialogHeader>
          {imeiDialogProduct && (
            <div className="space-y-4 mt-2">
              <div className="text-sm text-muted-foreground">
                {imeiDialogProduct.name}
              </div>
              {availableImeis.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-4">
                  {t('imeiDialog.noAvailable')}
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto border rounded-lg divide-y">
                  {availableImeis.map((imei: any) => (
                    <label key={imei.id} className="flex items-center gap-3 p-3 hover:bg-accent/50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedImeis.includes(imei.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedImeis(prev => [...prev, imei.id])
                          } else {
                            setSelectedImeis(prev => prev.filter(id => id !== imei.id))
                          }
                        }}
                        className="h-4 w-4 rounded border-input"
                      />
                      <span className="text-sm font-mono">{imei.imei}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => { setImeiDialogProduct(null); setSelectedImeis([]) }}>
                  {t('imeiDialog.cancel')}
                </Button>
                <Button onClick={handleImeiConfirm} disabled={selectedImeis.length === 0}>
                  {t('imeiDialog.confirm', { count: selectedImeis.length })}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
