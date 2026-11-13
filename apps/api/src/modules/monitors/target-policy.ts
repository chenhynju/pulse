import { BadRequestException } from '@nestjs/common';
import { isIP } from 'node:net';

/** Syntax policy only. Internal endpoints require trusted, isolated self-hosted workers. */
export function validateTarget(type: string, endpoint: string, headers?: unknown): void {
  const fail = () => { throw new BadRequestException({ code: 'INVALID_TARGET', message: '地址或 Headers 格式不正确' }); };
  if (!endpoint || endpoint !== endpoint.trim()) fail();
  if (type === 'HTTP') {
    try {
      const url = new URL(endpoint);
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) fail();
    } catch { fail(); }
  } else {
    const match = endpoint.match(/^\[([^\]]+)\](?::(\d+))?$/) ?? endpoint.match(/^([^:]+)(?::(\d+))?$/);
    if (!match) fail();
    const host = match![1];
    const port = match![2];
    const hostname = host.length <= 253 && host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part));
    if (!isIP(host) && !hostname) fail();
    if (type === 'DNS' && port) fail();
    if (type === 'TCP' && !port) fail();
    if (port && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) fail();
  }
  if (headers != null) {
    if (typeof headers !== 'object' || Array.isArray(headers)) fail();
    for (const [key, value] of Object.entries(headers as object)) {
      if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(key) || typeof value !== 'string' || /[\r\n]/.test(value)) fail();
    }
  }
}

export function auditTarget(target: {name?:string;type?:string;endpoint?:string;intervalSec?:number;timeoutMs?:number;method?:unknown;followRedirects?:boolean;expectedStatuses?:number[];headers?:unknown;body?:unknown;expectedText?:unknown}) {
  let endpoint = target.endpoint;
  try { const url = new URL(endpoint ?? ''); for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, '***'); url.hash = ''; endpoint = url.toString(); } catch { /* TCP/DNS endpoint */ }
  return {name:target.name,type:target.type,endpoint,intervalSec:target.intervalSec,timeoutMs:target.timeoutMs,method:target.method,
    followRedirects:target.followRedirects,expectedStatuses:target.expectedStatuses,
    headers:target.headers ? '***' : null,body:target.body ? '***' : null,expectedText:target.expectedText ? '***' : null};
}
