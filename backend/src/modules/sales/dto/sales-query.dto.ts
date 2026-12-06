import { IsOptional, IsString, IsEnum } from 'class-validator';
import { Type } from 'class-transformer';
import { PaginationDto } from '../../../common/dto/pagination.dto';

export class SalesQueryDto extends PaginationDto {
  @IsOptional()
  @Type(() => Date)
  dateFrom?: Date;

  @IsOptional()
  @Type(() => Date)
  dateTo?: Date;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsEnum(['PAID', 'PARTIALLY_PAID', 'UNPAID'])
  paymentStatus?: 'PAID' | 'PARTIALLY_PAID' | 'UNPAID';

  @IsOptional()
  @IsEnum(['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'ON_HOLD'])
  status?: 'COMPLETED' | 'REFUNDED' | 'PARTIALLY_REFUNDED' | 'ON_HOLD';

  @IsOptional()
  @IsEnum(['CASH', 'CARD', 'BANK_TRANSFER', 'QR'])
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  userId?: string;
}
