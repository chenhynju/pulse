import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';
import { performance } from 'node:perf_hooks';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';
import { blankOutcome } from './tcp.prober';

/**
 * DNS 解析探测：域名必须能解析出至少一条 A/AAAA 记录。
 * 解析耗时记 dnsLookupMs；首条地址记 resolvedAddress。
 * P1 使用系统 resolver（/etc/resolv.conf 或 OS 默认）；自定义 DNS 服务器
 * （dig @8.8.8.8 语义）后续通过 target.headers 里的 dnsServer 字段扩展。
 */
export async function probeDns(t: ProbeTargetSpec): Promise<ProbeOutcome> {
  const base = blankOutcome();
  const host = t.endpoint.trim().replace(/^\[|\]$/g,'');
  if (!host) {
    base.errorCode = 'BAD_ENDPOINT';
    base.errorMessage = `DNS endpoint must be a hostname, got "${t.endpoint}"`;
    return base;
  }

  const started = performance.now();
  try {
    const addresses = isIP(host) ? [host] : await resolveHost(host, t.timeoutMs);
    const elapsed = Math.round(performance.now() - started);
    if (addresses.length === 0) {
      return { ...base, dnsLookupMs: elapsed, latencyMs: elapsed, errorCode: 'NXDOMAIN', errorMessage: 'no A/AAAA record' };
    }
    return {
      ...base,
      ok: true,
      status: 'UP',
      dnsLookupMs: elapsed,
      latencyMs: elapsed,
      resolvedAddress: addresses[0],
    };
  } catch (err) {
    const elapsed = Math.round(performance.now() - started);
    const e = err as NodeJS.ErrnoException;
    return {
      ...base,
      dnsLookupMs: elapsed,
      latencyMs: elapsed,
      errorCode: e.code === 'ENOTFOUND' ? 'NXDOMAIN' : e.code === 'ETIMEOUT' || e.code === 'ESERVFAIL' ? 'DNS_ERROR' : 'DNS_ERROR',
      errorMessage: e.message.slice(0, 500),
    };
  }
}

async function resolveHost(host: string, timeoutMs: number): Promise<string[]> {
  const lookup = async (): Promise<string[]> => {
    try {
      return await dns.resolve4(host);
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      // 有 AAAA 没 A 也算解析成功
      if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') return dns.resolve6(host);
      throw err;
    }
  };
  return withTimeout(lookup(), timeoutMs, `dns resolve timeout after ${timeoutMs}ms`);
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(message) as NodeJS.ErrnoException;
      e.code = 'ETIMEOUT';
      reject(e);
    }, ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
