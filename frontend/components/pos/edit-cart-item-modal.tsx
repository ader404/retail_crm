'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Edit2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatCurrency } from '@/lib/utils'

interface CartItem {
  lineId?: string
  product: {
    id: string
    name: string
    sellingPrice: number
  }
  quantity: number
  price: number
  discount: number
}

interface EditCartItemModalProps {
  item: CartItem | null
  open: boolean
  maxQuantity: number
  onClose: () => void
  onSave: (itemId: string, updates: { quantity: number; price: number; discount: number; discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' }) => void
}

export function EditCartItemModal({ item, open, maxQuantity, onClose, onSave }: EditCartItemModalProps) {
  const t = useTranslations('pos.editItem')
  const tCommon = useTranslations('actions')

  const [quantity, setQuantity] = useState(item?.quantity || 1)
  const [price, setPrice] = useState(item?.price || 0)
  const [discount, setDiscount] = useState(item?.discount || 0)
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>('PERCENTAGE')

  // Re-sync local state when a cart line is opened or its values change.
  useEffect(() => {
    if (open && item) {
      setQuantity(Math.min(item.quantity, Math.max(1, maxQuantity)))
      setPrice(item.price)
      setDiscount(item.discount * item.quantity)
      setDiscountType('FIXED_AMOUNT')
    }
  }, [open, item?.lineId, item?.product.id, item?.quantity, item?.price, item?.discount, maxQuantity])

  if (!item) return null

  const quantityLimit = Math.max(1, maxQuantity)
  const safeQuantity = Math.min(Math.max(1, Math.floor(quantity)), quantityLimit)
  const safePrice = Math.max(0, price)
  const subtotal = safePrice * safeQuantity
  const safeDiscount = Math.max(0, discount)
  const discountAmount = discountType === 'PERCENTAGE'
    ? subtotal * Math.min(safeDiscount, 100) / 100
    : Math.min(safeDiscount, subtotal)
  const total = subtotal - discountAmount

  const handleSave = () => {
    if (maxQuantity < 1) return
    // The backend applies the item discount as a FIXED amount PER UNIT:
    // line total = (sellingPrice - discount) * quantity.
    let perUnit = 0
    if (discountType === 'PERCENTAGE') {
      perUnit = safePrice * Math.min(safeDiscount, 100) / 100
    } else {
      perUnit = safeQuantity > 0 ? discountAmount / safeQuantity : 0
    }
    perUnit = Math.min(Math.max(0, perUnit), safePrice)
    onSave(item.lineId ?? item.product.id, { quantity: safeQuantity, price: safePrice, discount: perUnit, discountType })
    onClose()
  }

  const handleReset = () => {
    setPrice(item.product.sellingPrice)
    setDiscount(0)
    setDiscountType('PERCENTAGE')
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Product Name */}
          <div>
            <Label className="text-muted-foreground">{t('product')}</Label>
            <div className="font-medium mt-1">{item.product.name}</div>
          </div>

          {/* Quantity */}
          <div>
            <Label htmlFor="quantity">{t('quantity')}</Label>
            <Input
              id="quantity"
              type="number"
              min="1"
              max={maxQuantity}
              value={safeQuantity}
              disabled={maxQuantity < 1}
              onChange={(e) => setQuantity(Math.min(Math.max(1, parseInt(e.target.value) || 1), quantityLimit))}
            />
          </div>

          {/* Unit Price */}
          <div>
            <Label htmlFor="price">{t('unitPrice')}</Label>
            <div className="flex gap-2">
              <Input
                id="price"
                type="number"
                min="0"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                className="flex-1"
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleReset}
                size="sm"
              >
                {t('reset')}
              </Button>
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              {t('originalPrice')}: {formatCurrency(item.product.sellingPrice)}
            </div>
          </div>

          {/* Item Discount */}
          <div>
            <Label>{t('itemDiscount')}</Label>
            <div className="flex gap-2">
              <Select value={discountType} onValueChange={(v: any) => setDiscountType(v)}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PERCENTAGE">%</SelectItem>
                  <SelectItem value="FIXED_AMOUNT">DH</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="number"
                min="0"
                step={discountType === 'PERCENTAGE' ? '1' : '0.01'}
                max={discountType === 'PERCENTAGE' ? '100' : subtotal}
                value={discount}
                onChange={(e) => {
                  const nextDiscount = Math.max(0, parseFloat(e.target.value) || 0)
                  setDiscount(discountType === 'PERCENTAGE' ? Math.min(nextDiscount, 100) : Math.min(nextDiscount, subtotal))
                }}
                className="flex-1"
              />
            </div>
          </div>

          {/* Summary */}
          <div className="space-y-2 pt-2 border-t">
            <div className="flex justify-between text-sm">
              <span>{t('subtotal')}</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>{t('discount')}</span>
                <span>-{formatCurrency(discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold">
              <span>{t('lineTotal')}</span>
              <span>{formatCurrency(total)}</span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" onClick={onClose} className="flex-1">
              {tCommon('cancel')}
            </Button>
            <Button onClick={handleSave} disabled={maxQuantity < 1} className="flex-1">
              {tCommon('save')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
