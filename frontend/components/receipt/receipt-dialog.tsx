'use client'

import { useRef, useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Printer, Download, MessageCircle, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import api from '@/lib/api'
import { escapeHtml } from '@/lib/html'
import { formatCurrency } from '@/lib/utils'
import { ReceiptContent, getItemImeis, ReceiptSale, ReceiptSettings, ReceiptTranslations } from './receipt-content'
import { ReceiptContentA4 } from './receipt-content-a4'

import enReceipt from '@/i18n/translations/en/receipt.json'
import frReceipt from '@/i18n/translations/fr/receipt.json'
import arReceipt from '@/i18n/translations/ar/receipt.json'

interface ReceiptDialogProps {
  sale: ReceiptSale | null
  onClose: () => void
}

type ReceiptFormat = 'standard' | 'a4'

const DEFAULT_SETTINGS: ReceiptSettings = {
  companyName: 'My Store',
  currency: 'USD',
  receiptFooter: 'Thank you for your business!',
  showLogoOnReceipt: true,
  receiptLocale: 'en',
  showPhoneOnReceipt: true,
  showEmailOnReceipt: true,
  showAddressOnReceipt: true,
  showTaxIdOnReceipt: true,
}

const RECEIPT_TRANSLATIONS: Record<string, any> = {
  en: enReceipt,
  fr: frReceipt,
  ar: arReceipt,
}

export function ReceiptDialog({ sale, onClose }: ReceiptDialogProps) {
  const receiptRef = useRef<HTMLDivElement>(null)
  const [generating, setGenerating] = useState(false)
  const [format, setFormat] = useState<ReceiptFormat>('standard')

  const { data: settings = DEFAULT_SETTINGS } = useQuery<ReceiptSettings>({
    queryKey: ['settings'],
    queryFn: () => api.get('/settings').then((r) => r.data),
    enabled: !!sale,
  })

  const translations: ReceiptTranslations = useMemo(() => {
    const locale = settings.receiptLocale || 'en'
    const t = RECEIPT_TRANSLATIONS[locale] || RECEIPT_TRANSLATIONS.en

    return {
      date: t.date,
      cashier: t.cashier,
      customer: t.customer,
      phone: t.phone,
      paymentMethod: t.paymentMethod,
      item: t.item,
      qty: t.qty,
      price: t.price,
      disc: t.disc,
      total: t.total,
      subtotal: t.subtotal,
      discount: t.discount,
      tax: t.tax,
      amountPaid: t.amountPaid,
      amountDue: t.amountDue,
      paymentStatus: t.paymentStatus,
      dialogTitle: t.dialogTitle,
      print: t.print,
      generating: t.generating,
      downloadPdf: t.downloadPdf,
      whatsapp: t.whatsapp,
      gmail: t.gmail,
      popupsBlocked: t.popupsBlocked,
      pdfFailed: t.pdfFailed,
      tel: t.tel,
      taxId: t.taxId,
      invoice: t.invoice,
      fixedDiscount: t.fixedDiscount,
      percentDiscount: t.percentDiscount,
      paymentMethods: {
        CASH: t.paymentMethods.CASH,
        CARD: t.paymentMethods.CARD,
        BANK_TRANSFER: t.paymentMethods.BANK_TRANSFER,
        QR: t.paymentMethods.QR,
      },
      paymentStatuses: {
        PAID: t.paymentStatuses.PAID,
        PARTIALLY_PAID: t.paymentStatuses.PARTIALLY_PAID,
        UNPAID: t.paymentStatuses.UNPAID,
      },
    }
  }, [settings.receiptLocale])

  function handlePrint() {
    const node = receiptRef.current
    if (!node) return
    const isA4 = format === 'a4'
    const width = isA4 ? 1000 : 420
    const printWindow = window.open('', '_blank', `width=${width},height=700`)
    if (!printWindow) { toast.error(translations.popupsBlocked); return }

    // Copy the app's stylesheets so Tailwind classes render the same as on screen
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map((el) => {
        if (el instanceof HTMLLinkElement) return `<link rel="stylesheet" href="${el.href}">`
        return el.outerHTML
      })
      .join('\n')
    const pageSize = isA4 ? 'A4 portrait' : '80mm auto'
    const pageMargin = isA4 ? '12mm' : '4mm'
    const dir = document.documentElement.dir || 'ltr'

    printWindow.document.write(`<!DOCTYPE html>
      <html dir="${dir}">
        <head>
          <meta charset="utf-8">
          <title>${escapeHtml(sale?.invoiceNumber ?? 'Receipt')}</title>
          ${styles}
          <style>
            @page { size: ${pageSize}; margin: ${pageMargin}; }
            html, body { margin: 0; padding: 0; background: #fff; }
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            body > div { margin: 0 auto; }
            @media print { tr { break-inside: avoid; } }
          </style>
        </head>
        <body>${node.outerHTML}</body>
      </html>`)
    printWindow.document.close()

    let printed = false
    const doPrint = () => {
      if (printed) return
      printed = true
      printWindow.focus()
      printWindow.print()
    }
    printWindow.addEventListener('afterprint', () => printWindow.close())
    // Wait for stylesheets and images before printing
    printWindow.addEventListener('load', () => setTimeout(doPrint, 300))
    setTimeout(doPrint, 2000)
  }

  async function generatePdfBlob(): Promise<Blob | null> {
    const node = receiptRef.current
    if (!node) return null
    const { default: html2canvas } = await import('html2canvas')
    const { jsPDF } = await import('jspdf')
    const isA4 = format === 'a4'
    // Render an unclipped copy outside the dialog's scroll container
    const holder = document.createElement('div')
    holder.style.cssText = `position:fixed;left:-10000px;top:0;background:#fff;overflow:visible;height:auto;${isA4 ? 'width:700px;' : ''}`
    const clone = node.cloneNode(true) as HTMLElement
    clone.style.margin = '0'
    if (isA4) {
      clone.style.width = '700px'
      clone.style.maxWidth = 'none'
    }
    holder.appendChild(clone)
    document.body.appendChild(holder)
    const render = (skipImages: boolean) =>
      html2canvas(clone, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        imageTimeout: 4000,
        width: clone.scrollWidth,
        height: clone.scrollHeight,
        windowWidth: clone.scrollWidth + 50,
        windowHeight: clone.scrollHeight + 50,
        scrollX: 0,
        scrollY: 0,
        ignoreElements: (el) => skipImages && el.tagName === 'IMG',
      })
    const withTimeout = <T,>(p: Promise<T>, ms: number) =>
      Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])
    let canvas: HTMLCanvasElement
    try {
      try {
        canvas = await withTimeout(render(false), 8000)
      } catch {
        // Logo likely blocked by CORS; retry without images
        canvas = await withTimeout(render(true), 8000)
      }
    } finally {
      holder.remove()
    }
    const imgData = canvas.toDataURL('image/png')
    if (isA4) {
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
      const margin = 12
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()
      const imageWidth = pageWidth - margin * 2
      const imageHeight = canvas.height / canvas.width * imageWidth
      const printableHeight = pageHeight - margin * 2

      for (let offset = 0; offset < imageHeight; offset += printableHeight) {
        if (offset > 0) pdf.addPage()
        pdf.addImage(imgData, 'PNG', margin, margin - offset, imageWidth, imageHeight)
      }

      return pdf.output('blob')
    }

    const w = canvas.width / 2
    const h = canvas.height / 2
    const pdf = new jsPDF({ unit: 'px', format: [w, h], orientation: w > h ? 'landscape' : 'portrait' })
    pdf.addImage(imgData, 'PNG', 0, 0, w, h)
    return pdf.output('blob')
  }

  async function handleDownloadPdf() {
    setGenerating(true)
    try {
      const blob = await generatePdfBlob()
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `receipt-${sale?.invoiceNumber ?? 'sale'}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      toast.error(translations.pdfFailed)
    } finally {
      setGenerating(false)
    }
  }

  function buildShareText() {
    if (!sale) return ''
    const lines = [
      `${settings.companyName} — Receipt`,
      `Invoice: ${sale.invoiceNumber}`,
      ...sale.items.map((i) => {
        const imeis = getItemImeis(sale, i).map((x) => `\n  IMEI: ${x}`).join('')
        return `${i.quantity} x ${i.product.name} — ${formatCurrency(i.total)}${imeis}`
      }),
      `Total: ${formatCurrency(sale.total)}`,
      settings.receiptFooter,
    ]
    return lines.join('\n')
  }

  function handleShareWhatsApp() {
    const text = encodeURIComponent(buildShareText())
    window.open(`https://wa.me/?text=${text}`, '_blank')
  }

  function handleShareGmail() {
    const subject = encodeURIComponent(`Receipt ${sale?.invoiceNumber ?? ''} — ${settings.companyName}`)
    const body = encodeURIComponent(buildShareText())
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&su=${subject}&body=${body}`, '_blank')
  }

  const receiptLocale = settings.receiptLocale || 'en'
  const formatTranslations = RECEIPT_TRANSLATIONS[receiptLocale] || RECEIPT_TRANSLATIONS.en

  return (
    <Dialog open={!!sale} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={format === 'a4' ? 'w-[calc(100vw-2rem)] sm:max-w-3xl' : 'max-w-md'}>
        <DialogHeader><DialogTitle>{translations.dialogTitle}</DialogTitle></DialogHeader>
        {sale && (
          <div className="space-y-4">
            {/* Format Selection */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">{formatTranslations.format}:</span>
              <Button
                type="button"
                aria-pressed={format === 'standard'}
                variant={format === 'standard' ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setFormat('standard')}
              >
                {formatTranslations.standardReceipt}
              </Button>
              <Button
                type="button"
                aria-pressed={format === 'a4'}
                variant={format === 'a4' ? 'default' : 'outline'}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setFormat('a4')}
              >
                {formatTranslations.a4Receipt}
              </Button>
            </div>

            <div className="flex max-h-[60vh] w-full justify-center overflow-auto rounded-md border bg-white p-2">
              {format === 'a4' ? (
                <ReceiptContentA4 ref={receiptRef} sale={sale} settings={settings} translations={translations} />
              ) : (
                <ReceiptContent ref={receiptRef} sale={sale} settings={settings} translations={translations} />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={handlePrint}><Printer className="h-3.5 w-3.5 mr-2" />{translations.print}</Button>
              <Button variant="outline" size="sm" disabled={generating} onClick={handleDownloadPdf}><Download className="h-3.5 w-3.5 mr-2" />{generating ? translations.generating : translations.downloadPdf}</Button>
              <Button variant="outline" size="sm" onClick={handleShareWhatsApp}><MessageCircle className="h-3.5 w-3.5 mr-2" />{translations.whatsapp}</Button>
              <Button variant="outline" size="sm" onClick={handleShareGmail}><Mail className="h-3.5 w-3.5 mr-2" />{translations.gmail}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
