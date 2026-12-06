import { Controller, Get, Post, Delete, Param, Query, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ImeiService } from './imei.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('imei')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('imei')
export class ImeiController {
  constructor(private readonly imeiService: ImeiService) {}

  @Get('product/:productId')
  @Permissions('products.view')
  findByProduct(@Param('productId') productId: string) {
    return this.imeiService.findByProduct(productId);
  }

  @Get('product/:productId/available')
  @Permissions('products.view')
  findAvailable(@Param('productId') productId: string) {
    return this.imeiService.findAvailable(productId);
  }

  @Get('product/:productId/stats')
  @Permissions('products.view')
  getStats(@Param('productId') productId: string) {
    return this.imeiService.getStats(productId);
  }

  @Post('product/:productId')
  @Permissions('products.edit')
  register(@Param('productId') productId: string, @Body() body: { imeis: string[] }) {
    return this.imeiService.register(productId, body.imeis);
  }

  @Delete(':id')
  @Permissions('products.edit')
  remove(@Param('id') id: string) {
    return this.imeiService.remove(id);
  }

  @Get('search')
  @Permissions('products.view')
  search(@Query('q') query: string) {
    return this.imeiService.search(query);
  }

  @Post('validate')
  @Permissions('products.view')
  validate(@Body() body: { imeis: string[] }) {
    return this.imeiService.validateUniqueness(body.imeis);
  }
}