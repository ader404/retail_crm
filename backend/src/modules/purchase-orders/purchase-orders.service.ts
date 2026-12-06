import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';

@Injectable()
export class PurchaseOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(supplierId?: string) {
    return this.prisma.purchaseOrder.findMany({
      where: supplierId ? { supplierId } : undefined,
      include: {
        supplier: true,
        items: {
          include: {
            product: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: true,
        items: {
          include: {
            product: true,
          },
        },
        payments: true,
      },
    });

    if (!po) throw new NotFoundException('Purchase order not found');
    return po;
  }

  async create(dto: CreatePurchaseOrderDto) {
    const orderNumber = `PO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const subtotal = dto.items.reduce((sum, item) => sum + item.costPrice * item.quantity, 0);
    const total = subtotal + (dto.tax || 0);
    if (total <= 0) {
      throw new BadRequestException('Purchase order total must be greater than zero');
    }
    const amountPaid = Math.min(dto.amountPaid ?? 0, total);
    const amountDue = total - amountPaid;

    let paymentStatus: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';
    if (amountPaid >= total) {
      paymentStatus = 'PAID';
    } else if (amountPaid > 0) {
      paymentStatus = 'PARTIALLY_PAID';
    } else {
      paymentStatus = 'UNPAID';
    }

    return this.prisma.$transaction(async (tx) => {
      const purchaseOrder = await tx.purchaseOrder.create({
        data: {
          orderNumber,
          supplierId: dto.supplierId,
          subtotal,
          tax: dto.tax || 0,
          total,
          amountPaid,
          amountDue,
          paymentStatus,
          expectedDelivery: dto.expectedDelivery ? new Date(dto.expectedDelivery) : undefined,
          notes: dto.notes,
          items: {
            create: dto.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              costPrice: item.costPrice,
            })),
          },
        },
        include: {
          supplier: true,
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      // Update supplier balances
      await tx.supplier.update({
        where: { id: dto.supplierId },
        data: {
          totalDebt: { increment: amountDue },
          totalPaid: { increment: amountPaid },
        },
      });

      // Create payment record if amount paid
      if (amountPaid > 0) {
        await tx.supplierPayment.create({
          data: {
            supplierId: dto.supplierId,
            purchaseOrderId: purchaseOrder.id,
            amount: amountPaid,
            paymentMethod: 'CASH',
            notes: 'Initial payment on purchase order',
          },
        });
      }

      return purchaseOrder;
    });
  }

  async receive(id: string) {
    return this.prisma.$transaction(async (tx) => {
      // Claim the receive atomically so two concurrent receives cannot both
      // pass the status check and double-increment inventory.
      const claimed = await tx.purchaseOrder.updateMany({
        where: { id, status: { in: ['PENDING', 'PARTIAL'] } },
        data: { status: 'RECEIVED' },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('Purchase order already received or cannot be modified');
      }

      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });

      // Update all items to received
      for (const item of po.items) {
        await tx.purchaseOrderItem.update({
          where: { id: item.id },
          data: { receivedQty: item.quantity },
        });

        // Update inventory
        await tx.inventory.upsert({
          where: { productId: item.productId },
          create: {
            productId: item.productId,
            quantity: item.quantity,
            minStock: 5,
          },
          update: {
            quantity: { increment: item.quantity },
          },
        });

        // Activate the product
        await tx.product.update({
          where: { id: item.productId },
          data: { isActive: true },
        });
      }

      return tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: {
          supplier: true,
          items: {
            include: { product: true },
          },
        },
      });
    });
  }

  async cancel(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { supplier: true },
      });
      if (po.status === 'RECEIVED') {
        throw new BadRequestException('Cannot cancel a purchase order that has already been received');
      }

      const cancelled = await tx.purchaseOrder.updateMany({
        where: { id, status: { notIn: ['RECEIVED', 'CANCELLED'] } },
        data: { status: 'CANCELLED' },
      });
      if (cancelled.count === 0) {
        throw new BadRequestException('Purchase order already received or cancelled');
      }

      // Reverse the supplier debt recorded at creation, and zero the
      // outstanding balance: goods that will never arrive are not a liability.
      const outstanding = Number(po.amountDue);
      if (outstanding > 0) {
        const debt = Number(po.supplier?.totalDebt ?? 0);
        await tx.supplier.update({
          where: { id: po.supplierId },
          data: { totalDebt: Math.max(0, debt - outstanding) },
        });
        await tx.purchaseOrder.update({
          where: { id },
          data: { amountDue: 0 },
        });
      }

      return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { supplier: true, items: { include: { product: true } } } });
    });
  }

  async updatePaymentStatus(id: string, status: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID') {
    // Money flags only: recording cash is suppliers.createPayment's job, this
    // endpoint just corrects the status label.
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id } });
    if (!po) throw new NotFoundException('Purchase order not found');
    if (po.status === 'CANCELLED') {
      throw new BadRequestException('Cannot update payment status of a cancelled purchase order');
    }

    return this.prisma.purchaseOrder.update({
      where: { id },
      data: { paymentStatus: status },
    });
  }
}
