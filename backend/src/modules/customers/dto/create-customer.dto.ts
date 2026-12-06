import { IsString, IsOptional, IsEmail } from 'class-validator'
import { Transform } from 'class-transformer'

// The forms send '' for fields the user left empty. @IsOptional() only skips
// null/undefined, so '' would fail @IsEmail(). Treat blank text as "not provided".
const blankToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value

export class CreateCustomerDto {
  @IsString()
  name: string

  @Transform(blankToUndefined) @IsString() @IsOptional()
  phone?: string

  @Transform(blankToUndefined) @IsEmail() @IsOptional()
  email?: string

  @Transform(blankToUndefined) @IsString() @IsOptional()
  address?: string

  @Transform(blankToUndefined) @IsString() @IsOptional()
  notes?: string
}
