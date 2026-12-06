import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ReportsService } from './reports.service'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator'

@ApiTags('reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('sales')
  @Permissions('reports.view')
  salesSummary(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.salesSummary(dateFrom, dateTo) }

  @Get('expenses')
  @Permissions('reports.view')
  expensesSummary(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.expensesSummary(dateFrom, dateTo) }

  @Get('top-products')
  @Permissions('reports.view')
  topProducts(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('limit') limit?: string,
  ) { return this.reportsService.topProducts(dateFrom, dateTo, limit ? +limit : 10) }

  @Get('payment-methods')
  @Permissions('reports.view')
  paymentMethods(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.paymentMethods(dateFrom, dateTo) }

  @Get('revenue-vs-expenses')
  @Permissions('reports.view')
  revenueVsExpenses(
    @Query('year') year: string,
  ) { return this.reportsService.revenueVsExpenses(+year || new Date().getFullYear()) }

  @Get('profit')
  @Permissions('reports.view')
  profitReport(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.profitReport(dateFrom, dateTo) }

  @Get('outstanding-receivables')
  @Permissions('reports.view')
  outstandingReceivables() {
    return this.reportsService.outstandingReceivables()
  }

  @Get('outstanding-payables')
  @Permissions('reports.view')
  outstandingPayables() {
    return this.reportsService.outstandingPayables()
  }

  @Get('loans')
  @Permissions('reports.view')
  loanReport(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
    @Query('type') type?: string,
  ) {
    return this.reportsService.loanReport(dateFrom, dateTo, type)
  }

  @Get('purchases')
  @Permissions('reports.view')
  purchaseReport(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.purchaseReport(dateFrom, dateTo) }

  @Get('cashflow')
  @Permissions('reports.view')
  cashflowReport(
    @Query('dateFrom') dateFrom: string,
    @Query('dateTo') dateTo: string,
  ) { return this.reportsService.cashflowReport(dateFrom, dateTo) }

  @Get('cash-flow')
  @Permissions('reports.view')
  cashFlowReport(
    @Query('date') date: string,
  ) { return this.reportsService.cashFlowReport(date) }

  // ── Cheque Reports ─────────────────────────────────────────────

  @Get('cheques/summary')
  @Permissions('reports.view')
  chequeSummary(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) { return this.reportsService.chequeSummary(dateFrom, dateTo) }

  @Get('cheques/status-distribution')
  @Permissions('reports.view')
  chequeStatusDistribution(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) { return this.reportsService.chequeStatusDistribution(dateFrom, dateTo) }

  @Get('cheques/monthly-activity')
  @Permissions('reports.view')
  chequeMonthlyActivity(
    @Query('year') year?: string,
  ) { return this.reportsService.chequeMonthlyActivity(year ? +year : new Date().getFullYear()) }

  @Get('cheques/upcoming')
  @Permissions('reports.view')
  chequeUpcoming() { return this.reportsService.chequeUpcoming() }

  @Get('cheques/overdue')
  @Permissions('reports.view')
  chequeOverdue() { return this.reportsService.chequeOverdue() }

  @Get('cheques/by-bank')
  @Permissions('reports.view')
  chequeByBank(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) { return this.reportsService.chequeByBank(dateFrom, dateTo) }

  @Get('cheques/details')
  @Permissions('reports.view')
  chequeDetails(
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('bankName') bankName?: string,
  ) { return this.reportsService.chequeDetails(dateFrom, dateTo, type, status, bankName) }
}