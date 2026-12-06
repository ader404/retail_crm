import { Controller, Get, Post, Patch, Param, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { InventoryService } from './inventory.service';
import { AdjustStockDto } from './dto/inventory.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';

@ApiTags('inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @Permissions('inventory.view')
  findAll() { return this.inventoryService.findAll(); }

  @Get('low-stock')
  @Permissions('inventory.view')
  findLowStock() { return this.inventoryService.findLowStock(); }

  @Post('adjust')
  @Permissions('inventory.edit')
  adjustStock(@Body() dto: AdjustStockDto) { return this.inventoryService.adjustStock(dto); }

  @Post('increment')
  @Permissions('inventory.edit')
  incrementStock(@Body() dto: AdjustStockDto) { return this.inventoryService.incrementStock(dto); }
}