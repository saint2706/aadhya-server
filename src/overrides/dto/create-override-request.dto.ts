import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateOverrideRequestDto {
  @IsUUID()
  personId: string;

  @IsString()
  @IsNotEmpty()
  intelligence: string;

  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(0)
  @Max(100)
  requestedValue: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reason: string;
}

export class RejectOverrideRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  rejectedReason?: string;
}
