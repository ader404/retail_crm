import { forwardRef } from 'react'
import { formatCurrency, formatDateTime, resolveImageUrl } from '@/lib/utils'
import { getItemImeis } from './receipt-content'
import type { ReceiptSale, ReceiptSettings, ReceiptTranslations } from './receipt-content'

export const ReceiptContentA4 = forwardRef<HTMLDivElement, { sale: ReceiptSale; settings: ReceiptSettings; translations: ReceiptTranslations }>(
  ({ sale, settings, translations }, ref) => {
    const paymentStatus = sale.paymentStatus
      ? translations.paymentStatuses[sale.paymentStatus as keyof typeof translations.paymentStatuses]
      : undefined

    return (
      <div
        ref={ref}
        dir={settings.receiptLocale === 'ar' ? 'rtl' : 'ltr'}
        className="mx-auto w-[700px] shrink-0 bg-white px-8 py-8 text-sm leading-6 text-slate-900"
      >
        <header className="flex items-start justify-between gap-6 border-b-2 border-[#C24800] pb-6">
          <div className="flex min-w-0 items-start gap-4">
            {settings.showLogoOnReceipt && settings.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={resolveImageUrl(settings.logoUrl)} alt={settings.companyName} className="h-16 w-16 shrink-0 object-contain" crossOrigin="anonymous" />
            )}
            <div className="min-w-0">
              <h1 className="break-words text-xl font-bold tracking-tight">{settings.companyName}</h1>
              <div className="mt-2 space-y-0.5 text-xs leading-5 text-slate-600">
                {settings.showAddressOnReceipt && settings.address && <p>{settings.address}</p>}
                {settings.showPhoneOnReceipt && settings.phone && <p>{translations.tel} {settings.phone}</p>}
                {settings.showEmailOnReceipt && settings.email && <p>{settings.email}</p>}
                {settings.showTaxIdOnReceipt && settings.taxId && <p>{translations.taxId} {settings.taxId}</p>}
              </div>
            </div>
          </div>
          <div className="shrink-0 text-end">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#A83D00]">{translations.invoice}</p>
            <p className="mt-1 break-all text-2xl font-bold tracking-tight">{sale.invoiceNumber}</p>
            <p className="mt-2 text-xs text-slate-600">{formatDateTime(sale.createdAt)}</p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-6 border-b border-slate-200 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{translations.customer}</p>
            <p className="mt-1 font-semibold">{sale.customer?.name ?? '—'}</p>
            {sale.customer?.phone && <p className="text-xs text-slate-600">{sale.customer.phone}</p>}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div>
              <p className="text-slate-500">{translations.cashier}</p>
              <p className="font-medium">{sale.user.name}</p>
            </div>
            <div>
              <p className="text-slate-500">{translations.paymentMethod}</p>
              <p className="font-medium">{translations.paymentMethods[sale.paymentMethod as keyof typeof translations.paymentMethods] ?? sale.paymentMethod}</p>
            </div>
            {paymentStatus && (
              <div>
                <p className="text-slate-500">{translations.paymentStatus}</p>
                <p className="font-medium">{paymentStatus}</p>
              </div>
            )}
          </div>
        </section>

        <div className="py-6">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-3 py-2 text-start">{translations.item}</th>
                <th className="w-16 px-2 py-2 text-center">{translations.qty}</th>
                <th className="w-24 px-2 py-2 text-end">{translations.price}</th>
                <th className="w-20 px-2 py-2 text-end">{translations.disc}</th>
                <th className="w-28 px-3 py-2 text-end">{translations.total}</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((item) => (
                <tr key={item.id} className="border-b border-slate-100 align-top">
                  <td className="break-words px-3 py-3">
                    <p className="font-semibold">{item.product.name}</p>
                    {getItemImeis(sale, item).map((imei) => (
                      <p key={imei} className="font-mono text-xs text-slate-500">IMEI: {imei}</p>
                    ))}
                  </td>
                  <td className="px-2 py-3 text-center tabular-nums">{item.quantity}</td>
                  <td className="px-2 py-3 text-end tabular-nums">{formatCurrency(item.sellingPrice)}</td>
                  <td className="px-2 py-3 text-end tabular-nums">{item.discount > 0 ? formatCurrency(item.discount) : '—'}</td>
                  <td className="px-3 py-3 text-end font-semibold tabular-nums">{formatCurrency(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="flex justify-end border-t border-slate-200 pt-5">
          <div className="w-full max-w-[320px] space-y-1 text-sm">
            <div className="flex justify-between gap-4 py-1">
              <span className="text-slate-600">{translations.subtotal}</span>
              <span className="tabular-nums">{formatCurrency(sale.subtotal)}</span>
            </div>
            {sale.discount > 0 && (
              <div className="flex justify-between gap-4 py-1">
                <span className="text-slate-600">{translations.discount} {sale.discountType === 'FIXED_AMOUNT' ? translations.fixedDiscount : translations.percentDiscount}</span>
                <span className="tabular-nums">-{formatCurrency(sale.discount)}</span>
              </div>
            )}
            {sale.tax > 0 && (
              <div className="flex justify-between gap-4 py-1">
                <span className="text-slate-600">{translations.tax}</span>
                <span className="tabular-nums">{formatCurrency(sale.tax)}</span>
              </div>
            )}
            <div className="mt-2 flex justify-between gap-4 rounded-md bg-[#FFF3E8] px-4 py-3 text-base font-bold">
              <span>{translations.total}</span>
              <span className="tabular-nums">{formatCurrency(sale.total)}</span>
            </div>
            {sale.customer?.name && sale.amountPaid !== undefined && (
              <div className="space-y-1 border-t border-slate-200 pt-2">
                <div className="flex justify-between gap-4 py-1">
                  <span className="text-slate-600">{translations.amountPaid}</span>
                  <span className="tabular-nums">{formatCurrency(sale.amountPaid)}</span>
                </div>
                {sale.amountDue !== undefined && sale.amountDue > 0 && (
                  <div className="flex justify-between gap-4 py-1 font-semibold text-[#8E3300]">
                    <span>{translations.amountDue}</span>
                    <span className="tabular-nums">{formatCurrency(sale.amountDue)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <footer className="mt-8 border-t border-slate-200 pt-4 text-center">
          <p className="whitespace-pre-line font-medium">{settings.receiptFooter}</p>
          <p className="mt-2 text-xs text-slate-500">{sale.invoiceNumber}</p>
        </footer>
      </div>
    )
  },
)
ReceiptContentA4.displayName = 'ReceiptContentA4'
