import { IsString, Length } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class MfaConfirmSetupDto {
  @ApiProperty({ description: "6-digit code from the authenticator app, proving the scanned secret works", example: "123456" })
  @IsString()
  @Length(6, 6)
  code: string;
}
