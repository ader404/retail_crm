import { IsArray, IsOptional, IsString, ArrayNotEmpty } from 'class-validator';

export class RefundSaleDto {
  /** Sale line ids to refund. Omit to refund every line that is not refunded yet. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  itemIds?: string[];

  @IsOptional()
  @IsString()
  reason?: string;
}
