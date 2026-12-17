import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { DashboardService } from './dashboard.service'
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator'

@ApiTags('dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('stats')
  @Permissions('reports.view')
  getStats() { return this.dashboardService.getStats() }

  @Get('chart-data')
  @Permissions('reports.view')
  getChartData(@Query('period') period?: string) {
    return this.dashboardService.getChartData(period)
  }

  @Get('top-products')
  @Permissions('reports.view')
  getTopProducts() { return this.dashboardService.getTopProducts() }

  @Get('recent-sales')
  @Permissions('sales.view')
  getRecentSales(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.dashboardService.getRecentSales(
      limit ? parseInt(limit, 10) : 10,
      page ? parseInt(page, 10) : 1
    )
  }

  @Get('low-stock')
  @Permissions('inventory.view')
  getLowStock(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.dashboardService.getLowStock(
      limit ? parseInt(limit, 10) : 10,
      page ? parseInt(page, 10) : 1,
    )
  }

  @Get('todays-sales-detail')
  @Permissions('sales.view')
  getTodaysSalesDetail() {
    return this.dashboardService.getTodaysSalesDetail()
  }

  @Get('outstanding-receivables')
  @Permissions('reports.view')
  getOutstandingReceivables() {
    return this.dashboardService.getOutstandingReceivables()
  }

  @Get('outstanding-payables')
  @Permissions('reports.view')
  getOutstandingPayables() {
    return this.dashboardService.getOutstandingPayables()
  }

  @Get('net-profit')
  @Permissions('reports.view')
  getNetProfit(
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.dashboardService.getNetProfit(
      startDate ? new Date(startDate) : undefined,
      endDate ? new Date(endDate) : undefined,
    )
  }
}