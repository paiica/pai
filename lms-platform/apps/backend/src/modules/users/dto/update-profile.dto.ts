import {
  IsOptional, IsString, IsBoolean, IsInt, IsArray, IsEnum, IsObject,
  MaxLength, ArrayMaxSize, Min, Max,
} from "class-validator";
import { Transform } from "class-transformer";
import { CareerStatus } from "@prisma/client";

// Admin/student edit forms submit a cleared numeric field as "" (an empty
// text input), which the service already treats as "set to null" — @IsInt
// would otherwise reject that string before it ever reaches the service.
const emptyStringToNull = Transform(({ value }: { value: unknown }) => (value === "" ? null : value));

// Every field here must mirror UsersService.updateProfile's `colTypes` map
// exactly — the global ValidationPipe runs with forbidNonWhitelisted:true,
// so any field a caller sends that isn't declared below is now a hard 400
// instead of being silently ignored like it was under `dto: any`.
export class UpdateProfileDto {
  @IsOptional() @IsString() @MaxLength(100)
  first_name?: string;

  @IsOptional() @IsString() @MaxLength(100)
  last_name?: string;

  @IsOptional() @IsString() @MaxLength(150)
  display_name?: string;

  @IsOptional() @IsString() @MaxLength(2048)
  avatar_url?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  bio?: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  // Stored via `new Date(raw).toISOString()` in the service — kept as a
  // loosely-validated string (ISO date or null) rather than @IsDateString
  // so an already-working "" / null clear-the-field flow isn't broken.
  @IsOptional() @IsString() @MaxLength(40)
  date_of_birth?: string | null;

  @IsOptional() @IsString() @MaxLength(30)
  gender?: string;

  @IsOptional() @IsString() @MaxLength(100)
  country?: string;

  @IsOptional() @IsString() @MaxLength(60)
  timezone?: string;

  @IsOptional() @IsString() @MaxLength(10)
  language?: string;

  @emptyStringToNull @IsOptional() @IsEnum(CareerStatus)
  career_status?: CareerStatus | null;

  @IsOptional() @IsString() @MaxLength(150)
  job_title?: string;

  @IsOptional() @IsString() @MaxLength(150)
  company?: string;

  @IsOptional() @IsString() @MaxLength(100)
  industry?: string;

  @emptyStringToNull @IsOptional() @IsInt() @Min(0) @Max(80)
  years_experience?: number | null;

  @IsOptional() @IsString() @MaxLength(2048)
  linkedin_url?: string;

  @IsOptional() @IsString() @MaxLength(200)
  university?: string;

  @IsOptional() @IsString() @MaxLength(200)
  degree_program?: string;

  @emptyStringToNull @IsOptional() @IsInt() @Min(1950) @Max(2100)
  graduation_year?: number | null;

  @IsOptional() @IsString() @MaxLength(100)
  nationality?: string;

  // Free-form entry lists — capped at a generous but bounded size instead
  // of the unbounded JSON blob the audit flagged. Not deep-validating each
  // entry's internal shape (that's owned by each frontend's own form), just
  // making sure nobody can post an arbitrarily large payload here.
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsObject({ each: true })
  education_entries?: Record<string, unknown>[];

  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsObject({ each: true })
  experience_entries?: Record<string, unknown>[];

  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsObject({ each: true })
  addresses?: Record<string, unknown>[];

  @IsOptional() @IsString() @MaxLength(2048)
  resume_url?: string;

  @IsOptional() @IsBoolean()
  email_notifications?: boolean;

  @IsOptional() @IsBoolean()
  marketing_emails?: boolean;

  // Set true when the student finishes or skips TAVI's portal tour.
  @IsOptional() @IsBoolean()
  onboarding_tour_seen?: boolean;
}
