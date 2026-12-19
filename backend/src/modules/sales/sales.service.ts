import { Injectable, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateSaleDto } from './dto/create-sale.dto';
import { AddPaymentDto } from './dto/add-payment.dto';
import { SalesQueryDto } from './dto/sales-query.dto';
import { RefundSaleDto } from './dto/refund-sale.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { ImeiService } from '../imei/imei.service';
import { PaginatedResult } from '../../common/dto/pagination.dto';
import { roleHasPermission } from '../../common/role-permissions';

const SALE_INCLUDE = {
  customer: true,
  user: { select: { id: true, name: true, email: true } },
  items: { include: { product: { include: { category: true } }, imeiDevice: true } },
  imeiDevices: { select: { id: true, imei: true, productId: true } },
  payments: true,
  loan: true,  // NEW: Include linked loan for partial-payment sales
  refunds: {
    orderBy: { createdAt: 'desc' as const },
    include: { items: { include: { product: { select: { id: true, name: true } } } } },
  },
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Decimal columns serialize as strings; the UI expects numbers.
function serializeSale(sale: any) {
  const num = (v: any) => (v === null || v === undefined ? v : Number(v));
  return {
    ...sale,
    total: num(sale.total),
    subtotal: num(sale.subtotal),
    discount: num(sale.discount),
    tax: num(sale.tax),
    amountPaid: num(sale.amountPaid),
    amountDue: num(sale.amountDue),
    items: sale.items?.map((i: any) => ({
      ...i,
      costPrice: num(i.costPrice),
      sellingPrice: num(i.sellingPrice),
      discount: num(i.discount),
      total: num(i.total),
    })),
    refunds: sale.refunds?.map((r: any) => ({
      ...r,
      amount: num(r.amount),
      subtotalReduced: num(r.subtotalReduced),
      discountReduced: num(r.discountReduced),
      taxReduced: num(r.taxReduced),
      dueReduced: num(r.dueReduced),
      paidReduced: num(r.paidReduced),
      loanReduced: num(r.loanReduced),
      items: r.items?.map((i: any) => ({ ...i, total: num(i.total), sellingPrice: num(i.sellingPrice) })),
    })),
  };
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly imeiService: ImeiService,
  ) {}

  async findAll(queryDto?: SalesQueryDto): Promise<PaginatedResult<any>> {
    const page = queryDto?.page || 1;
    const limit = queryDto?.limit || 20;
    const search = queryDto?.search || '';
    const sortBy = queryDto?.sortBy || 'createdAt';
    const sortOrder = queryDto?.sortOrder || 'desc';

    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: null,  // Exclude soft-deleted sales
    };

    // Search filter
    // One search box matches the invoice, the customer (name or phone), any
    // product on the sale (name, SKU, barcode) and the IMEI of a sold device.
    const term = search.trim();
    if (term) {
      where.OR = [
        { invoiceNumber: { contains: term } },
        { customer: { OR: [{ name: { contains: term } }, { phone: { contains: term } }] } },
        {
          items: {
            some: {
              OR: [
                { product: { OR: [{ name: { contains: term } }, { sku: { contains: term } }, { barcode: { contains: term } }] } },
                { imeiDevice: { imei: { contains: term } } },
              ],
            },
          },
        },
      ];
    }

    // Date range filter (the client sends the exact start/end instants)
    if (queryDto?.dateFrom || queryDto?.dateTo) {
      where.createdAt = {};
      if (queryDto.dateFrom) where.createdAt.gte = new Date(queryDto.dateFrom);
      if (queryDto.dateTo) where.createdAt.lte = new Date(queryDto.dateTo);
    }

    // Customer filter
    if (queryDto?.customerId) {
      where.customerId = queryDto.customerId;
    }

    // Payment status filter
    if (queryDto?.paymentStatus) {
      where.paymentStatus = queryDto.paymentStatus;
    }

    // Sale status filter
    if (queryDto?.status) {
      where.status = queryDto.status;
    }

    // Payment method filter
    if (queryDto?.paymentMethod) {
      where.paymentMethod = queryDto.paymentMethod;
    }

    // User/cashier filter
    if (queryDto?.userId) {
      where.userId = queryDto.userId;
    }

    const [data, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        skip,
        take: limit,
        include: SALE_INCLUDE,
        orderBy: { [sortBy]: sortOrder },
      }),
      this.prisma.sale.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      data: data.map(sale => ({
        ...sale,
        total: Number(sale.total),
        subtotal: Number(sale.subtotal),
        discount: Number(sale.discount),
        tax: Number(sale.tax),
        amountPaid: Number(sale.amountPaid),
        amountDue: Number(sale.amountDue),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  findOne(id: string) {
    return this.prisma.sale.findUniqueOrThrow({ where: { id }, include: SALE_INCLUDE });
  }

  async create(dto: CreateSaleDto, actor: { id: string; role: string }) {
    const lowStockAlerts: string[] = [];
    let invoiceNumberForNotify = '';
    let totalForNotify = 0;
    const canEditSales = roleHasPermission(actor.role, 'sales.edit');

    const sale = await this.prisma.$transaction(async (tx) => {
      const items = await Promise.all(dto.items.map(async (item) => {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
          select: { costPrice: true, sellingPrice: true },
        });
        if (!product) throw new BadRequestException(`Product "${item.productId}" was not found`);

        const catalogPrice = Number(product.sellingPrice);
        const itemDiscount = item.discount ?? 0;
        if (itemDiscount > (canEditSales ? item.sellingPrice : catalogPrice)) {
          throw new BadRequestException('An item discount cannot exceed its unit price');
        }
        if (!canEditSales && (item.sellingPrice !== catalogPrice || itemDiscount !== 0)) {
          throw new ForbiddenException('Only users with sales.edit can override sale prices or discounts');
        }

        return {
          ...item,
          sellingPrice: canEditSales ? item.sellingPrice : catalogPrice,
          costPrice: Number(product.costPrice),
          discount: itemDiscount,
        };
      }));

      if (!canEditSales && ((dto.discount ?? 0) !== 0 || (dto.tax ?? 0) !== 0)) {
        throw new ForbiddenException('Only users with sales.edit can apply sale discounts or tax adjustments');
      }

      const subtotal = items.reduce((sum, item) => sum + (item.sellingPrice - item.discount) * item.quantity, 0);
      const discount = dto.discount ?? 0;
      const discountType = (dto.discountType as any) || 'PERCENTAGE';
      const tax = dto.tax ?? 0;

      // Calculate total based on discount type
      let total: number;
      if (discountType === 'FIXED_AMOUNT') {
        total = subtotal - discount + tax;
      } else {
        // PERCENTAGE — clamp at 100% defensively
        total = subtotal - (subtotal * Math.min(discount, 100) / 100) + tax;
      }

      if (total <= 0) {
        throw new BadRequestException('Sale total must be greater than zero — check discount and tax values');
      }

      // amountPaid must never exceed the sale total — any cash the customer
      // hands over beyond the total is simply "change" returned to them and is
      // NOT revenue. Cap it so amountDue never goes negative and revenue/payment
      // records reflect only the actual sale value.
      const rawAmountPaid = dto.amountPaid ?? total;
      const amountPaid = Math.min(rawAmountPaid, total);
      const amountDue = total - amountPaid;

      // Determine payment status
      let paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';
      if (amountPaid >= total) {
        paymentStatus = 'PAID';
      } else if (amountPaid > 0) {
        paymentStatus = 'PARTIALLY_PAID';
      } else {
        paymentStatus = 'UNPAID';
      }

      const invoiceNumber = `INV-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          customerId: dto.customerId ?? null,
          userId: canEditSales ? dto.userId : actor.id,
          paymentMethod: dto.paymentMethod as any,
          subtotal,
          discount,
          discountType: discountType as any,
          tax,
          total,
          amountPaid,
          amountDue,
          paymentStatus: paymentStatus as any,
          notes: dto.notes,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              costPrice: i.costPrice,
              sellingPrice: i.sellingPrice,
              discount: i.discount ?? 0,
              total: (i.sellingPrice - (i.discount ?? 0)) * i.quantity,
              imeiDeviceId: (i as any).imeiDeviceIds?.[0] ?? null,
            })),
          },
          payments: amountPaid > 0 ? {
            create: [{ method: dto.paymentMethod as any, amount: amountPaid }],
          } : undefined,
        },
        include: SALE_INCLUDE,
      });

      // Deduct inventory with atomic check (prevents race condition).
      // IMEI-tracked products are excluded: their stock IS the set of
      // AVAILABLE devices, which is validated and synced below instead — their
      // inventory row intentionally starts at 0 and a numeric check would
      // reject every IMEI sale.
      const updatedInventories = await Promise.all(
        dto.items.map(async (item) => {
          const product = await tx.product.findUnique({ where: { id: item.productId } });

          if (!product?.trackImei) {
            const updated = await tx.inventory.updateMany({
              where: {
                productId: item.productId,
                quantity: { gte: item.quantity } // Only update if quantity is sufficient
              },
              data: { quantity: { decrement: item.quantity } },
            });

            // If no rows updated, stock was insufficient
            if (updated.count === 0) {
              throw new BadRequestException(`Insufficient stock for "${product?.name ?? item.productId}"`);
            }
          } else if ((item as any).imeiDeviceIds?.length) {
            // Devices are validated and marked sold below; keep the inventory
            // row aligned with the remaining AVAILABLE device count.
            const remaining = await tx.imeiDevice.count({
              where: { productId: item.productId, status: 'AVAILABLE', id: { notIn: (item as any).imeiDeviceIds } },
            });
            await tx.inventory.updateMany({
              where: { productId: item.productId },
              data: { quantity: remaining },
            });
          }

          // Fetch updated inventory for low stock check
          return tx.inventory.findUnique({
            where: { productId: item.productId },
            include: { product: true },
          });
        }),
      );

      for (const inventory of updatedInventories) {
        if (inventory && inventory.quantity <= inventory.minStock) {
          lowStockAlerts.push(inventory.product.name);
        }
      }

      // Create loan for partial payment (if customer exists and amount is due)
      if (dto.customerId && amountDue > 0) {
        const loanNumber = `LOAN-SALE-${invoiceNumber}`;

        // Create the loan linked to this sale
        await tx.loan.create({
          data: {
            loanNumber,
            type: 'CUSTOMER_LOAN',
            customerId: dto.customerId,
            saleId: sale.id,
            principalAmount: amountDue,
            amountDue: amountDue,
            reason: `Partial payment for sale ${invoiceNumber}`,
            status: 'ACTIVE',
          }
        });

        // Increment customer debt (Loan creation does NOT auto-increment, we do it manually)
        await tx.customer.update({
          where: { id: dto.customerId },
          data: { debt: { increment: amountDue } },
        });
      }

      invoiceNumberForNotify = invoiceNumber;
      totalForNotify = total;

      // Mark IMEI devices as sold (inside transaction for consistency)
      const imeiDeviceIds = dto.items
        .flatMap(i => (i as any).imeiDeviceIds ?? [])
        .filter(Boolean);
      if (imeiDeviceIds.length > 0) {
        // Per-product sold quantities, so devices can be matched against the
        // products they actually belong to.
        const productQuantities = new Map<string, number>();
        for (const item of dto.items) {
          const ids = (item as any).imeiDeviceIds ?? [];
          if (ids.length > 0) {
            productQuantities.set(item.productId, ids.length);
          }
        }
        await this.imeiService.markAsSoldTx(tx, imeiDeviceIds, sale.id, productQuantities);
      }

      return sale;
    }, { timeout: 15000 });

    this.notifications.add('sale', `New sale ${invoiceNumberForNotify} for ${totalForNotify.toFixed(2)} DH`, {
      entityType: 'sale',
      entityId: sale.id,
      targetRoute: '/sales',
    });
    for (const productName of lowStockAlerts) {
      this.notifications.add('low_stock', `Low stock alert: "${productName}" is running low`);
    }

    // Re-read so the response includes the IMEI devices linked to the sale
    // after it was created (needed to print every IMEI on the receipt).
    return this.prisma.sale.findUniqueOrThrow({ where: { id: sale.id }, include: SALE_INCLUDE });
  }

  /**
   * Refund some or all lines of a sale. Without `dto.itemIds` every line that
   * is not refunded yet is refunded. Every call is recorded as a SaleRefund so
   * it can be reviewed and cancelled later (see cancelRefund).
   */
  async refund(id: string, dto?: RefundSaleDto, userId?: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      // Claim the sale row first: concurrent refunds of the same sale queue up
      // here, so stock and debt can never be restored twice for the same line.
      const claimed = await tx.sale.updateMany({
        where: { id, status: { not: 'REFUNDED' } },
        data: { updatedAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictException('Sale already refunded');

      const sale = await tx.sale.findUniqueOrThrow({
        where: { id },
        include: { items: { include: { product: { select: { trackImei: true } } } }, loan: true },
      });

      const active = sale.items.filter((i) => !i.refundId);
      if (active.length === 0) throw new ConflictException('Sale already refunded');

      let selected = active;
      if (dto?.itemIds?.length) {
        const wanted = new Set(dto.itemIds);
        selected = active.filter((i) => wanted.has(i.id));
        if (selected.length !== wanted.size) {
          throw new BadRequestException('One or more items are not part of this sale or are already refunded');
        }
      }
      const isFull = selected.length === active.length;

      // Restore inventory
      for (const item of selected) {
        await tx.inventory.update({
          where: { productId: item.productId },
          data: { quantity: { increment: item.quantity } },
        });
      }

      // Release IMEI devices INSIDE the transaction so a rollback cannot leave
      // devices detached from a sale that is still active.
      let imeiIds: string[] = [];
      if (isFull) {
        const devices = await tx.imeiDevice.findMany({ where: { saleId: id }, select: { id: true } });
        imeiIds = devices.map((d) => d.id);
      } else {
        for (const item of selected.filter((i) => i.product?.trackImei)) {
          const devices = await tx.imeiDevice.findMany({
            where: { saleId: id, productId: item.productId, id: { notIn: imeiIds } },
            select: { id: true },
          });
          // Prefer the device recorded on the line itself.
          devices.sort((a, b) => (a.id === item.imeiDeviceId ? -1 : b.id === item.imeiDeviceId ? 1 : 0));
          imeiIds.push(...devices.slice(0, item.quantity).map((d) => d.id));
        }
      }
      if (imeiIds.length > 0) {
        await tx.imeiDevice.updateMany({
          where: { id: { in: imeiIds } },
          data: { status: 'AVAILABLE', saleId: null },
        });
      }

      const refundData: any = {
        saleId: id,
        userId: userId ?? null,
        reason: dto?.reason?.trim() || null,
        isFull,
        imeiDeviceIds: imeiIds.length > 0 ? imeiIds : undefined,
      };
      let saleUpdate: any;

      if (isFull) {
        // Whole sale: cancel the linked loan and reverse the customer's debt.
        refundData.amount = Number(sale.total);
        refundData.dueReduced = Number(sale.amountDue);
        saleUpdate = { status: 'REFUNDED', amountDue: 0 };

        if (sale.loan && sale.loan.status !== 'CANCELLED' && sale.loan.status !== 'COMPLETED') {
          // Reverse only the CURRENTLY OUTSTANDING balance, not the original principal.
          const outstandingBalance = Number(sale.loan.amountDue);
          await tx.loan.update({
            where: { id: sale.loan.id },
            data: { status: 'CANCELLED', amountDue: 0 },
          });
          if (sale.customerId && outstandingBalance > 0) {
            await tx.customer.update({
              where: { id: sale.customerId },
              data: { debt: { decrement: outstandingBalance } },
            });
          }
          refundData.loanCancelled = true;
          refundData.loanReduced = outstandingBalance;
        }
      } else {
        // Some lines: shrink the sale by the refunded lines' share of the
        // sale-level discount and tax, taking the money out of the unpaid
        // balance first and only then out of what the customer already paid.
        const subtotal = Number(sale.subtotal);
        const total = Number(sale.total);
        const tax = Number(sale.tax);
        const discount = Number(sale.discount);
        const fixedDiscount = sale.discountType === 'FIXED_AMOUNT';

        const lines = round2(selected.reduce((s, i) => s + Number(i.total), 0));
        const ratio = subtotal > 0 ? lines / subtotal : 0;
        const taxReduced = round2(tax * ratio);
        const discountReduced = fixedDiscount ? round2(discount * ratio) : 0;
        const discountValue = fixedDiscount ? discountReduced : round2((lines * Math.min(discount, 100)) / 100);
        const amount = Math.min(total, round2(lines - discountValue + taxReduced));

        const due = Number(sale.amountDue);
        const paid = Number(sale.amountPaid);
        const dueReduced = Math.min(due, amount);
        const paidReduced = Math.min(paid, round2(amount - dueReduced));
        const newDue = round2(due - dueReduced);
        const newPaid = round2(paid - paidReduced);

        let loanReduced = 0;
        if (sale.loan && sale.loan.status === 'ACTIVE' && dueReduced > 0) {
          loanReduced = Math.min(dueReduced, Number(sale.loan.amountDue));
          if (loanReduced > 0) {
            const newLoanDue = round2(Number(sale.loan.amountDue) - loanReduced);
            await tx.loan.update({
              where: { id: sale.loan.id },
              data: {
                principalAmount: round2(Number(sale.loan.principalAmount) - loanReduced),
                amountDue: newLoanDue,
                status: newLoanDue <= 0 ? 'COMPLETED' : 'ACTIVE',
              },
            });
            if (sale.customerId) {
              await tx.customer.update({
                where: { id: sale.customerId },
                data: { debt: { decrement: loanReduced } },
              });
            }
          }
        }

        Object.assign(refundData, {
          amount,
          subtotalReduced: lines,
          discountReduced,
          taxReduced,
          dueReduced,
          paidReduced,
          loanReduced,
        });
        saleUpdate = {
          status: 'PARTIALLY_REFUNDED',
          subtotal: Math.max(0, round2(subtotal - lines)),
          discount: fixedDiscount ? round2(discount - discountReduced) : discount,
          tax: round2(tax - taxReduced),
          total: round2(total - amount),
          amountDue: newDue,
          amountPaid: newPaid,
          paymentStatus: newDue <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
        };
      }

      const refund = await tx.saleRefund.create({ data: refundData });
      await tx.saleItem.updateMany({
        where: { id: { in: selected.map((i) => i.id) } },
        data: { refundId: refund.id },
      });
      await tx.sale.update({ where: { id }, data: saleUpdate });

      return tx.sale.findUniqueOrThrow({ where: { id }, include: SALE_INCLUDE });
    }, { timeout: 15000 });

    this.notifications.add('refund', `Sale ${updated.invoiceNumber} was refunded`, {
      entityType: 'sale',
      entityId: updated.id,
      targetRoute: '/sales',
    });
    return serializeSale(updated);
  }

  /** Refund log across all sales, newest first. */
  async findRefunds(q: { page: number; limit: number; search?: string; state?: 'active' | 'cancelled' }) {
    const where: any = {};
    if (q.state === 'active') where.cancelledAt = null;
    if (q.state === 'cancelled') where.cancelledAt = { not: null };
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.sale = {
        OR: [{ invoiceNumber: { contains: s } }, { customer: { name: { contains: s } } }],
      };
    }

    const [rows, total] = await Promise.all([
      this.prisma.saleRefund.findMany({
        where,
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          sale: {
            select: {
              id: true,
              invoiceNumber: true,
              customer: { select: { name: true } },
              user: { select: { name: true } },
            },
          },
          items: { include: { product: { select: { name: true, sku: true } } } },
        },
      }),
      this.prisma.saleRefund.count({ where }),
    ]);

    const totalPages = Math.ceil(total / q.limit);
    return {
      data: rows.map((r) => ({
        id: r.id,
        saleId: r.saleId,
        invoiceNumber: r.sale.invoiceNumber,
        customerName: r.sale.customer?.name ?? null,
        cashierName: r.sale.user?.name ?? null,
        amount: Number(r.amount),
        isFull: r.isFull,
        reason: r.reason,
        createdAt: r.createdAt,
        cancelledAt: r.cancelledAt,
        items: r.items.map((i) => ({
          id: i.id,
          name: i.product.name,
          sku: i.product.sku,
          quantity: i.quantity,
          total: Number(i.total),
        })),
      })),
      meta: {
        total,
        page: q.page,
        limit: q.limit,
        totalPages,
        hasNextPage: q.page < totalPages,
        hasPreviousPage: q.page > 1,
      },
    };
  }

  /** Undo a refund: puts its lines back on the sale and reverses every effect. */
  async cancelRefund(saleId: string, refundId: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      // Claim: only the transaction that sets cancelledAt proceeds.
      const claimed = await tx.saleRefund.updateMany({
        where: { id: refundId, saleId, cancelledAt: null },
        data: { cancelledAt: new Date() },
      });
      if (claimed.count === 0) throw new ConflictException('Refund not found or already cancelled');

      const refund = await tx.saleRefund.findUniqueOrThrow({
        where: { id: refundId },
        include: { items: { include: { product: { select: { name: true } } } } },
      });
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: saleId }, include: { loan: true } });

      if (sale.deletedAt) throw new BadRequestException('Restore the sale before cancelling its refund');
      if (!refund.isFull && sale.status === 'REFUNDED') {
        throw new BadRequestException('Cancel the full refund of this sale first');
      }

      // Take the goods out of stock again (fails if they were sold meanwhile).
      for (const item of refund.items) {
        const r = await tx.inventory.updateMany({
          where: { productId: item.productId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (r.count === 0) {
          throw new BadRequestException(
            `Not enough stock to cancel this refund for "${item.product?.name ?? item.productId}"`,
          );
        }
      }

      const imeiIds = Array.isArray(refund.imeiDeviceIds) ? (refund.imeiDeviceIds as string[]) : [];
      if (imeiIds.length > 0) {
        const r = await tx.imeiDevice.updateMany({
          where: { id: { in: imeiIds }, status: 'AVAILABLE', saleId: null },
          data: { status: 'SOLD', saleId },
        });
        if (r.count !== imeiIds.length) {
          throw new BadRequestException('Some IMEI devices of this refund were sold again, so it cannot be cancelled');
        }
      }

      const loanReduced = Number(refund.loanReduced);
      let saleUpdate: any;

      if (refund.isFull) {
        saleUpdate = { amountDue: Number(refund.dueReduced) };
        if (refund.loanCancelled && sale.loan) {
          await tx.loan.update({
            where: { id: sale.loan.id },
            data: { status: 'ACTIVE', amountDue: loanReduced },
          });
          if (sale.customerId && loanReduced > 0) {
            await tx.customer.update({
              where: { id: sale.customerId },
              data: { debt: { increment: loanReduced } },
            });
          }
        }
      } else {
        const newDue = round2(Number(sale.amountDue) + Number(refund.dueReduced));
        const newPaid = round2(Number(sale.amountPaid) + Number(refund.paidReduced));
        saleUpdate = {
          subtotal: round2(Number(sale.subtotal) + Number(refund.subtotalReduced)),
          discount: round2(Number(sale.discount) + Number(refund.discountReduced)),
          tax: round2(Number(sale.tax) + Number(refund.taxReduced)),
          total: round2(Number(sale.total) + Number(refund.amount)),
          amountDue: newDue,
          amountPaid: newPaid,
          paymentStatus: newDue <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID',
        };
        if (loanReduced > 0 && sale.loan && sale.loan.status !== 'CANCELLED') {
          await tx.loan.update({
            where: { id: sale.loan.id },
            data: {
              principalAmount: round2(Number(sale.loan.principalAmount) + loanReduced),
              amountDue: round2(Number(sale.loan.amountDue) + loanReduced),
              status: 'ACTIVE',
            },
          });
          if (sale.customerId) {
            await tx.customer.update({
              where: { id: sale.customerId },
              data: { debt: { increment: loanReduced } },
            });
          }
        }
      }

      await tx.saleItem.updateMany({ where: { refundId }, data: { refundId: null } });

      const stillRefunded = await tx.saleRefund.count({ where: { saleId, cancelledAt: null } });
      saleUpdate.status = stillRefunded > 0 ? 'PARTIALLY_REFUNDED' : 'COMPLETED';
      await tx.sale.update({ where: { id: saleId }, data: saleUpdate });

      return tx.sale.findUniqueOrThrow({ where: { id: saleId }, include: SALE_INCLUDE });
    }, { timeout: 15000 });

    this.notifications.add('refund', `Refund on sale ${updated.invoiceNumber} was cancelled`, {
      entityType: 'sale',
      entityId: updated.id,
      targetRoute: '/sales',
    });
    return serializeSale(updated);
  }

  async addPayment(dto: AddPaymentDto, userId?: string) {
    return this.prisma.$transaction(async (tx) => {
      // Read balances INSIDE the transaction so concurrent payments serialize
      // on the row lock instead of computing from a stale snapshot.
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: dto.saleId },
        include: { loan: true },
      });

      if (sale.paymentStatus === 'PAID') {
        throw new BadRequestException('Sale is already fully paid');
      }

      const newAmountPaid = Number(sale.amountPaid) + dto.amount;
      const newAmountDue = Number(sale.amountDue) - dto.amount;

      if (newAmountDue < 0) {
        throw new BadRequestException('Payment amount exceeds remaining balance');
      }

      // Create payment record
      await tx.payment.create({
        data: {
          saleId: dto.saleId,
          method: dto.method as any,
          amount: dto.amount,
        },
      });

      // Optimistic concurrency check: only update if amountPaid is unchanged
      const updatedCount = await tx.sale.updateMany({
        where: { id: dto.saleId, amountPaid: sale.amountPaid },
        data: {
          amountPaid: newAmountPaid,
          amountDue: newAmountDue,
          paymentStatus: (newAmountDue <= 0 ? 'PAID' : 'PARTIALLY_PAID') as any,
        },
      });

      if (updatedCount.count === 0) {
        throw new ConflictException(
          'Sale was modified concurrently, please retry',
        );
      }

      const updatedSale = await tx.sale.findUniqueOrThrow({
        where: { id: dto.saleId },
        include: SALE_INCLUDE,
      });

      // Update customer debt
      if (sale.customerId) {
        await tx.customer.update({
          where: { id: sale.customerId },
          data: {
            debt: { decrement: dto.amount },
            totalPaid: { increment: dto.amount },
          },
        });
        await tx.customerPayment.create({
          data: {
            customerId: sale.customerId,
            saleId: sale.id,
            userId: userId ?? null,
            amount: dto.amount,
            method: dto.method as any,
          },
        });
      }

      // If this sale has a linked loan, update the loan as well
      if (sale.loan) {
        const newLoanAmountPaid = Number(sale.loan.amountPaid) + dto.amount;
        const newLoanAmountDue = Number(sale.loan.amountDue) - dto.amount;

        await tx.loan.updateMany({
          where: { id: sale.loan.id, amountPaid: sale.loan.amountPaid },
          data: {
            amountPaid: newLoanAmountPaid,
            amountDue: newLoanAmountDue,
            status: (newLoanAmountDue <= 0 ? 'COMPLETED' : 'ACTIVE') as any,
          }
        });

        // Create LoanPayment record
        await tx.loanPayment.create({
          data: {
            loanId: sale.loan.id,
            amount: dto.amount,
            paymentMethod: dto.method as any,
          }
        });
      }

      return updatedSale;
    });
  }

  async updatePaymentStatus(id: string, status: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID') {
    const sale = await this.prisma.sale.findUnique({
      where: { id },
      include: { payments: true, loan: true },
    });
    if (!sale) throw new BadRequestException('Sale not found');

    // Prevent changing status if there are recorded payments
    if (sale.payments && sale.payments.length > 0 && status !== sale.paymentStatus) {
      throw new BadRequestException('Cannot change payment status for a sale with recorded payments. Use the payment recording feature instead.');
    }

    return this.prisma.$transaction(async (tx) => {
      let updateData: any = { paymentStatus: status as any };
      const currentAmountPaid = Number(sale.amountPaid);
      const total = Number(sale.total);
      const currentAmountDue = Number(sale.amountDue);

      // Adjust amounts and customer debt based on status change
      if (status === 'PAID' && sale.paymentStatus !== 'PAID') {
        // Mark as fully paid
        const additionalPayment = total - currentAmountPaid;
        updateData.amountPaid = total;
        updateData.amountDue = 0;

        // Create Payment record for audit trail (mirrors addPayment)
        await tx.payment.create({
          data: {
            saleId: id,
            method: sale.paymentMethod as any,
            amount: additionalPayment,
          },
        });

        // Update customer debt if customer exists and there's outstanding debt
        if (sale.customerId && currentAmountDue > 0) {
          await tx.customer.update({
            where: { id: sale.customerId },
            data: {
              debt: { decrement: currentAmountDue },
              totalPaid: { increment: additionalPayment },
            },
          });
        }

        // If this sale has a linked loan, complete it
        if (sale.loan && sale.loan.status === 'ACTIVE') {
          await tx.loan.update({
            where: { id: sale.loan.id },
            data: {
              amountPaid: sale.loan.principalAmount,
              amountDue: 0,
              status: 'COMPLETED',
            },
          });

          // Create LoanPayment record
          await tx.loanPayment.create({
            data: {
              loanId: sale.loan.id,
              amount: additionalPayment,
              paymentMethod: sale.paymentMethod as any,
              reference: 'Manual payment status change to PAID',
            },
          });
        }
      } else if (status === 'UNPAID' && sale.paymentStatus !== 'UNPAID') {
        // Mark as unpaid
        updateData.amountPaid = 0;
        updateData.amountDue = total;

        // Update customer debt if customer exists
        if (sale.customerId) {
          const debtChange = total - currentAmountDue;
          const customerUpdateData: any = {};

          if (debtChange !== 0) {
            customerUpdateData.debt = { increment: debtChange };
          }
          if (currentAmountPaid > 0) {
            customerUpdateData.totalPaid = { decrement: currentAmountPaid };
          }

          if (Object.keys(customerUpdateData).length > 0) {
            await tx.customer.update({
              where: { id: sale.customerId },
              data: customerUpdateData,
            });
          }
        }

        // If this sale has a linked loan that was COMPLETED, reactivate it
        if (sale.loan && sale.loan.status === 'COMPLETED') {
          await tx.loan.update({
            where: { id: sale.loan.id },
            data: {
              amountPaid: 0,
              amountDue: sale.loan.principalAmount,
              status: 'ACTIVE',
            },
          });
        }
      }

      return tx.sale.update({
        where: { id },
        data: updateData,
        include: SALE_INCLUDE,
      });
    });
  }

  async delete(id: string) {
    // First refund the sale (restores inventory, cancels loan, reverses debt)
    await this.refund(id);

    // Then soft-delete by setting deletedAt
    return this.prisma.sale.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: SALE_INCLUDE,
    });
  }

  async findDeleted(queryDto?: SalesQueryDto): Promise<PaginatedResult<any>> {
    const page = queryDto?.page || 1;
    const limit = queryDto?.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      deletedAt: { not: null },
    };

    const [data, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        skip,
        take: limit,
        include: SALE_INCLUDE,
        orderBy: { deletedAt: 'desc' },
      }),
      this.prisma.sale.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async restore(id: string) {
    const existing = await this.prisma.sale.findUnique({ where: { id }, include: { items: { include: { product: true } }, loan: true } });
    if (!existing) throw new BadRequestException('Sale not found');
    if (!existing.deletedAt) throw new BadRequestException('Sale is not deleted');

    return this.prisma.$transaction(async (tx) => {
      // Restore inventory (decrement back to pre-sale levels)
      for (const item of existing.items) {
        const updated = await tx.inventory.updateMany({
          where: { productId: item.productId, quantity: { gte: item.quantity } },
          data: { quantity: { decrement: item.quantity } },
        });
        if (updated.count === 0) {
          throw new BadRequestException(`Insufficient stock to restore "${item.product?.name ?? item.productId}" — other sales may have consumed the inventory`);
        }
      }

      // If loan is CANCELLED, reactivate it and restore customer debt
      if (existing.loan && existing.loan.status === 'CANCELLED') {
        await tx.loan.update({
          where: { id: existing.loan.id },
          data: { status: 'ACTIVE' },
        });
        if (existing.customerId && Number(existing.loan.amountDue) > 0) {
          await tx.customer.update({
            where: { id: existing.customerId },
            data: { debt: { increment: Number(existing.loan.amountDue) } },
          });
        }
      } else if (existing.customerId) {
        // Re-compute the original outstanding balance from the sale totals
        const originalAmountDue = Number(existing.total) - Number(existing.amountPaid);
        if (originalAmountDue > 0) {
          await tx.customer.update({
            where: { id: existing.customerId },
            data: { debt: { increment: originalAmountDue } },
          });
        }
      }

      // Restore sale: remove the soft-delete and restore original balances.
      // SaleStatus has no "partially paid" member — that concept lives on
      // paymentStatus, so the lifecycle status returns to COMPLETED.
      const originalAmountDue = Number(existing.total) - Number(existing.amountPaid);
      await tx.sale.update({
        where: { id },
        data: {
          deletedAt: null,
          status: 'COMPLETED',
          amountDue: originalAmountDue,
        },
      });

      return tx.sale.findUnique({ where: { id }, include: SALE_INCLUDE });
    });
  }
}
