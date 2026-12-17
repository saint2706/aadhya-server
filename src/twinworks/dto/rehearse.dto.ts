import { IsArray, IsNotEmpty, IsString, IsUUID } from 'class-validator';

export class RehearseDto {
  @IsUUID()
  personId: string;

  @IsString()
  @IsNotEmpty()
  roleId: string;

  @IsArray()
  @IsString({ each: true })
  supports: string[];
}
