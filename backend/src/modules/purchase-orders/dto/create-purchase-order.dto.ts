import { IsString, IsNumber, IsInt, IsOptional, IsArray, ValidateNested, IsDateString, Min } from 'class-validator';
import { Type } from 'class-transformer';

class PurchaseOrderItemDto {
  @IsString()
  productId: string;

  @Type(() => Number) @IsNumber() @IsInt() @Min(1)
  quantity: number;

  @Type(() => Number) @IsNumber() @Min(0)
  costPrice: number;
}

export class CreatePurchaseOrderDto {
  @IsString()
  supplierId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderItemDto)
  items: PurchaseOrderItemDto[];

  @IsOptional()
  @IsNumber() @Min(0)
  tax?: number;

  @IsOptional()
  @IsNumber() @Min(0)
  amountPaid?: number;

  @IsOptional()
  @IsDateString()
  expectedDelivery?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
