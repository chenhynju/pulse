import {
  IsString,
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

  @IsOptional()
  @IsBoolean()
  followRedirects?: boolean;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(86400)
  intervalSec?: number;

  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(30000)
  timeoutMs?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  expectedStatuses?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  expectedText?: string;
}

export class UpdateTargetDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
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

  @IsOptional()
  @IsBoolean()
  followRedirects?: boolean;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(86400)
  intervalSec?: number;

  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(30000)
  timeoutMs?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  expectedStatuses?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  expectedText?: string | null;
}
