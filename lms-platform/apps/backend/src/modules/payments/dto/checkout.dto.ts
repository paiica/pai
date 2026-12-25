import { IsString, IsOptional, IsUUID, IsEmail, IsInt, Min, MaxLength, IsArray, ArrayMaxSize } from "class-validator";

export class CreateCheckoutDto {
  @IsString()
  @MaxLength(200)
  certification_slug: string;

  @IsOptional()
  @IsUUID()
  application_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class CourseCheckoutDto {
  @IsUUID()
  course_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  promo_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

// Every paid item in the student's cart, checked out as one Stripe payment.
export class CartCheckoutDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("all", { each: true })
  course_ids?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  certification_slugs?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  promo_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class CertificationCheckoutDto {
  @IsString()
  @MaxLength(200)
  certification_slug: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  promo_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class ProgramCheckoutDto {
  @IsUUID()
  program_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  promo_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class EventCheckoutDto {
  @IsUUID()
  event_id: string;

  @IsString()
  @MaxLength(200)
  name: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsString()
  @MaxLength(200)
  address_line1: string;

  @IsString()
  @MaxLength(100)
  city: string;

  @IsString()
  @MaxLength(100)
  state_province: string;

  @IsString()
  @MaxLength(20)
  postal_code: string;

  @IsString()
  @MaxLength(100)
  country: string;

  @IsString()
  @MaxLength(150)
  profession: string;

  @IsString()
  @MaxLength(150)
  job_title: string;

  @IsString()
  @MaxLength(200)
  education: string;

  @IsInt()
  @Min(0)
  years_experience: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  promo_code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class RenewalCheckoutDto {
  @IsUUID()
  certificate_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class RetakeCheckoutDto {
  @IsUUID()
  enrollment_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;
}

export class ReactivationCheckoutDto {
  @IsUUID()
  enrollment_id: string;
}

export class RefundDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
