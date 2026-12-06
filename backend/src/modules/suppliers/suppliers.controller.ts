import { Controller, Get, Post, Patch, Delete, Param, Query, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { SuppliersService } from './suppliers.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { CreateSupplierPaymentDto } from './dto/create-supplier-payment.dto';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('suppliers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  @Permissions('suppliers.view')
  findAll(@Query() paginationDto: PaginationDto) {
    return this.suppliersService.findAll(paginationDto);
  }

  @Get(':id')
  @Permissions('suppliers.view')
  findOne(@Param('id') id: string) { return this.suppliersService.findOne(id); }

  @Get(':id/ledger')
  @Permissions('suppliers.view')
  getSupplierLedger(
    @Param('id') id: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.suppliersService.getSupplierLedger(
      id,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Get(':id/history')
  @Permissions('suppliers.view')
  getSupplierHistory(
    @Param('id') id: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.suppliersService.getSupplierHistory(
      id,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Post()
  @Permissions('suppliers.create')
  create(@Body() dto: CreateSupplierDto) { return this.suppliersService.create(dto); }

  @Post('payments')
  @Permissions('suppliers.edit')
  createPayment(@Body() dto: CreateSupplierPaymentDto) { return this.suppliersService.createPayment(dto); }

  @Patch(':id')
  @Permissions('suppliers.edit')
  update(@Param('id') id: string, @Body() dto: Partial<CreateSupplierDto>) { return this.suppliersService.update(id, dto); }

  @Delete(':id')
  @Permissions('suppliers.delete')
  remove(@Param('id') id: string) { return this.suppliersService.remove(id); }
}