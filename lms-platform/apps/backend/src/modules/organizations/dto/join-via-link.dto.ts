import {
  IsEmail,
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsArray,
  IsUUID,
} from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

export class JoinViaLinkDto {
  @ApiProperty({ example: "sarah.chen@example.com" })
  @IsEmail()
  email: string;

  @ApiProperty({ example: "SecurePass123!", minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, {
    message: "Password must contain at least one uppercase letter, one lowercase letter, and one number",
  })
  password: string;

  @ApiProperty({ example: "Sarah" })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  first_name: string;

  @ApiProperty({ example: "Chen" })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  last_name: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID(4, { each: true })
  certification_ids: string[];
}
