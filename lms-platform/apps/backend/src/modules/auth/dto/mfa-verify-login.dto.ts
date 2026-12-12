import { IsString, MinLength } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class MfaVerifyLoginDto {
  @ApiProperty({ description: "The mfa_challenge_token returned by POST /auth/login" })
  @IsString()
  challenge_token: string;

  @ApiProperty({ description: "6-digit TOTP code, or an XXXX-XXXX backup code", example: "123456" })
  @IsString()
  @MinLength(6)
  code: string;
}
