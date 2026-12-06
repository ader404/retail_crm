import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ExpensesService } from './expenses.service'
import { CreateExpenseDto } from './dto/create-expense.dto'
import { ExpensesQueryDto } from './dto/expenses-query.dto'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator'

@ApiTags('expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Post()
  @Permissions('expenses.create')
  create(@Body() dto: CreateExpenseDto) { return this.expensesService.create(dto) }

  @Get()
  @Permissions('expenses.view')
  findAll(@Query() queryDto: ExpensesQueryDto) {
    return this.expensesService.findAll(queryDto)
  }

  @Get(':id')
  @Permissions('expenses.view')
  findOne(@Param('id') id: string) { return this.expensesService.findOne(id) }

  @Patch(':id')
  @Permissions('expenses.edit')
  update(@Param('id') id: string, @Body() dto: Partial<CreateExpenseDto>) { return this.expensesService.update(id, dto) }

  @Delete(':id')
  @Permissions('expenses.delete')
  delete(@Param('id') id: string) { return this.expensesService.delete(id) }
}