import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Min, Max, IsObject, IsArray, ArrayMaxSize, IsISO8601 } from 'class-validator';
export class SettingsDto {
  @IsOptional() @IsString() @Length(1,100) name?:string;
  @IsOptional() @IsString() @Length(1,100) title?:string;
  @IsOptional() @IsString() @Length(1,100) targetId?:string;
  @IsOptional() @IsBoolean() enabled?:boolean;
  @IsOptional() @IsIn(['FAILURE_CONSECUTIVE','LATENCY_P95','UPTIME_PERCENT','STATUS_CHANGE','CERT_EXPIRY','SLACK','WEBHOOK','EMAIL']) type?:string;
  @IsOptional() @IsInt() @Min(0) @Max(10000000) threshold?:number;
  @IsOptional() @IsInt() @Min(1) @Max(1440) windowMin?:number;
  @IsOptional() @IsInt() @Min(1) @Max(100) consecutive?:number;
  @IsOptional() @IsInt() @Min(0) @Max(10080) cooldownMin?:number;
  @IsOptional() @IsObject() config?:Record<string,unknown>;
  @IsOptional() @IsISO8601() startsAt?:string;
  @IsOptional() @IsISO8601() endsAt?:string;
  @IsOptional() @IsString() @Length(0,500) reason?:string;
  @IsOptional() @IsString() @Length(3,80) slug?:string;
  @IsOptional() @IsString() @Length(0,1000) description?:string;
  @IsOptional() @IsIn(['PUBLIC','UNLISTED']) visibility?:string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({each:true}) targetIds?:string[];
}
