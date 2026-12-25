import { IsInt, Max, Min } from "class-validator";
import { Type } from "class-transformer";
import { MAX_EXTRA_TIME_MINUTES } from "../../exams/exam-timing";

export class SetExtraTimeDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_EXTRA_TIME_MINUTES)
  extra_time_minutes!: number;
}
