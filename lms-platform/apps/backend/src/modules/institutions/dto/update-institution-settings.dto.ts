import {
  IsString,
  IsOptional,
  MaxLength,
  IsUrl,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class UpdateInstitutionSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({}, { message: "logo_url must be a valid URL" })
  logo_url?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({}, { message: "website must be a valid URL" })
  website?: string | null;
}
