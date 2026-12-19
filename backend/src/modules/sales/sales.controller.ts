import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { SalesService } from './sales.service';
import { CreateSaleDto } from './dto/create-sale.dto';
import { AddPaymentDto } from './dto/add-payment.dto';
import { SalesQueryDto } from './dto/sales-query.dto';
import { RefundSaleDto } from './dto/refund-sale.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('sales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get()
  @Permissions('sales.view')
  findAll(@Query() queryDto: SalesQueryDto) {
    return this.salesService.findAll(queryDto);
  }

  @Get('deleted/list')
  @Permissions('sales.view')
  findDeleted(@Query() queryDto: SalesQueryDto) {
    return this.salesService.findDeleted(queryDto);
  }

  // Must stay above ':id' so "refunds" is not read as a sale id.
  @Get('refunds/list')
  @Permissions('sales.view')
  findRefunds(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('state') state?: 'active' | 'cancelled',
  ) {
    return this.salesService.findRefunds({
      page: Number(page) || 1,
      limit: Math.min(Number(limit) || 20, 100),
      search,
      state,
    });
  }

  @Get(':id')
  @Permissions('sales.view')
  findOne(@Param('id') id: string) { return this.salesService.findOne(id); }

  @Post()
  @Permissions('sales.create')
  create(@Body() dto: CreateSaleDto, @Req() req: any) {
    return this.salesService.create(dto, req.user);
  }

  @Post('payments')
  @Permissions('sales.edit')
  addPayment(@Body() dto: AddPaymentDto, @Req() req: any) { return this.salesService.addPayment(dto, req.user?.id); }

  /** Body is optional: send { itemIds } to refund only some lines of the sale. */
  @Patch(':id/refund')
  @Permissions('sales.edit')
  refund(@Param('id') id: string, @Body() dto: RefundSaleDto, @Req() req: any) {
    return this.salesService.refund(id, dto, req.user?.id);
  }

  @Patch(':id/refunds/:refundId/cancel')
  @Permissions('sales.edit')
  cancelRefund(@Param('id') id: string, @Param('refundId') refundId: string) {
    return this.salesService.cancelRefund(id, refundId);
  }

  @Patch(':id/restore')
  @Permissions('sales.edit')
  restore(@Param('id') id: string) {
    return this.salesService.restore(id);
  }

  @Delete(':id')
  @Permissions('sales.delete')
  delete(@Param('id') id: string) { return this.salesService.delete(id); }

  @Patch(':id/payment-status')
  @Permissions('sales.edit')
  updatePaymentStatus(
    @Param('id') id: string,
    @Body('status') status: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID',
  ) {
    return this.salesService.updatePaymentStatus(id, status);
  }
}