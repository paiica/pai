import { IsString, MinLength } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class MfaDisableDto {
  @ApiProperty({ description: "Current password, required to disable MFA" })
  @IsString()
  @MinLength(1)
  password: string;
}
