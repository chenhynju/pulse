import {
  IsString,
  ValidateIf,
  MinLength,
  MaxLength,
  IsOptional,
  IsIn,
  IsInt,
  IsBoolean,
  IsArray,
  IsObject,
  Max,
  Min,
  ArrayMaxSize,
} from 'class-validator';

const TARGET_TYPES = ['HTTP', 'TCP', 'DNS', 'TLS'] as const;
const HTTP_METHODS = ['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE'] as const;

export class CreateTargetDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name: string;

  @IsIn(TARGET_TYPES)
  type: (typeof TARGET_TYPES)[number];

  // HTTP: 完整 URL；TCP/TLS: host:port；DNS: 域名
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  endpoint: string;

  @IsOptional()
  @IsIn(HTTP_METHODS)
  method?: (typeof HTTP_METHODS)[number];

  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  followRedirects?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(5)
  @Max(86400)
  intervalSec?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(500)
  @Max(30000)
  timeoutMs?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(100, { each: true })
  @Max(599, { each: true })
  expectedStatuses?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  expectedText?: string;
}

export class UpdateTargetDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  endpoint?: string;

  @IsOptional()
  @IsIn(HTTP_METHODS)
  method?: (typeof HTTP_METHODS)[number] | null;

  @IsOptional()
  @IsObject()
  headers?: Record<string, string> | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  body?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  followRedirects?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(5)
  @Max(86400)
  intervalSec?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(500)
  @Max(30000)
  timeoutMs?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(100, { each: true })
  @Max(599, { each: true })
  expectedStatuses?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  expectedText?: string | null;
}
