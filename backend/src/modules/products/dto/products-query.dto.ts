import { IsOptional, IsString, IsIn, MaxLength } from 'class-validator';
import { PaginationDto } from '../../../common/dto/pagination.dto';

// Extends the shared pagination DTO with optional product filters.
// Every field is optional, so existing callers (e.g. POS) are unaffected.
export class ProductsQueryDto extends PaginationDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  categoryId?: string;

  // a brand id, or "none" for products without a brand
  @IsOptional()
  @IsString()
  @MaxLength(50)
  brandId?: string;

  @IsOptional()
  @IsIn(['imei', 'non-imei'])
  imei?: 'imei' | 'non-imei';

  // comma-separated product ids (used by the IMEI search on the products page)
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  ids?: string;
}
