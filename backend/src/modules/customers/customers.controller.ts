import { Controller, Get, Post, Patch, Delete, Param, Query, Body, Req, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { RecordCustomerPaymentDto } from './dto/record-customer-payment.dto';
import { PaginationDto } from '../../common/dto/pagination.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('customers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  @Permissions('customers.view')
  findAll(@Query() paginationDto: PaginationDto) {
    return this.customersService.findAll(paginationDto);
  }

  @Get(':id')
  @Permissions('customers.view')
  findOne(@Param('id') id: string) { return this.customersService.findOne(id); }

  @Get(':id/ledger')
  @Permissions('customers.view')
  getCustomerLedger(
    @Param('id') id: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.customersService.getCustomerLedger(
      id,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Get(':id/history')
  @Permissions('customers.view')
  getCustomerHistory(
    @Param('id') id: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.customersService.getCustomerHistory(
      id,
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    );
  }

  @Post(':id/payments')
  @Permissions('customers.edit')
  recordPayment(@Param('id') id: string, @Body() dto: RecordCustomerPaymentDto, @Req() req: any) {
    return this.customersService.recordPayment(id, dto, req.user?.id);
  }

  @Post()
  @Permissions('customers.create')
  create(@Body() dto: CreateCustomerDto) { return this.customersService.create(dto); }

  @Patch(':id')
  @Permissions('customers.edit')
  update(@Param('id') id: string, @Body() dto: Partial<CreateCustomerDto>) { return this.customersService.update(id, dto); }

  @Delete(':id')
  @Permissions('customers.edit')
  remove(@Param('id') id: string) { return this.customersService.remove(id); }
}