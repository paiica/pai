import { IsNumber, Min, Max, ValidationArguments } from "class-validator";
import { ValidatorConstraint, ValidatorConstraintInterface, Validate } from "class-validator";
import { ApiProperty } from "@nestjs/swagger";

@ValidatorConstraint({ name: "splitSumsTo100", async: false })
class SplitSumsTo100Constraint implements ValidatorConstraintInterface {
  validate(_: number, args: ValidationArguments) {
    const { professor_percentage, paii_percentage } = args.object as SplitDto;
    return Math.abs((professor_percentage ?? 0) + (paii_percentage ?? 0) - 100) < 0.01;
  }
  defaultMessage() {
    return "professor_percentage and paii_percentage must sum to 100";
  }
}

export class SplitDto {
  @ApiProperty({ example: 70 })
  @IsNumber()
  @Min(0)
  @Max(100)
  @Validate(SplitSumsTo100Constraint)
  professor_percentage: number;

  @ApiProperty({ example: 30 })
  @IsNumber()
  @Min(0)
  @Max(100)
  paii_percentage: number;
}
