import { Controller, Get, Post, Patch, Param, Query, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { PurchaseOrdersService } from './purchase-orders.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('purchase-orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrdersService: PurchaseOrdersService) {}

  @Get()
  @Permissions('suppliers.view')
  findAll(@Query('supplierId') supplierId?: string) {
    return this.purchaseOrdersService.findAll(supplierId);
  }

  @Get(':id')
  @Permissions('suppliers.view')
  findOne(@Param('id') id: string) {
    return this.purchaseOrdersService.findOne(id);
  }

  @Post()
  @Permissions('suppliers.create')
  create(@Body() dto: CreatePurchaseOrderDto) {
    return this.purchaseOrdersService.create(dto);
  }

  @Patch(':id/receive')
  @Permissions('suppliers.edit')
  receive(@Param('id') id: string) {
    return this.purchaseOrdersService.receive(id);
  }

  @Patch(':id/cancel')
  @Permissions('suppliers.edit')
  cancel(@Param('id') id: string) {
    return this.purchaseOrdersService.cancel(id);
  }

  @Patch(':id/payment-status')
  @Permissions('suppliers.edit')
  updatePaymentStatus(@Param('id') id: string, @Body('status') status: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID') {
    return this.purchaseOrdersService.updatePaymentStatus(id, status);
  }
}