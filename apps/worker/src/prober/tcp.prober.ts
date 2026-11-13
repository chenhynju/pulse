import { connect as netConnect, type Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';

export function blankOutcome(): ProbeOutcome {
  return {
    ok: false,
    status: 'DOWN',
    httpStatus: null,
    latencyMs: null,
    dnsLookupMs: null,
    tcpConnectMs: null,
    tlsHandshakeMs: null,
    ttfbMs: null,
    errorCode: null,
    errorMessage: null,
    resolvedAddress: null,
    certExpiresAt: null,
  };
}

/** 解析 "host:port"（IPv6 用 "[::1]:443"），缺省端口时返回 null。 */
export function parseHostPort(endpoint: string, defaultPort?: number): { host: string; port: number } | null {
  const trimmed = endpoint.trim();
  const bracket = trimmed.match(/^\[(.+)\]:(\d+)$/);
  if (bracket) {
    const port = Number(bracket[2]);
    return port > 0 && port < 65536 ? { host: bracket[1], port } : null;
  }
  const colonCount = (trimmed.match(/:/g) ?? []).length;
  if (colonCount === 0) {
    return defaultPort ? { host: trimmed, port: defaultPort } : null;
  }
  if (colonCount === 1) {
    const idx = trimmed.lastIndexOf(':');
    const port = Number(trimmed.slice(idx + 1));
    if (Number.isInteger(port) && port > 0 && port < 65536) {
      return { host: trimmed.slice(0, idx), port };
    }
    return null;
  }
  // 裸 IPv6 无端口
  return defaultPort ? { host: trimmed, port: defaultPort } : null;
}

/**
 * TCP 端口探测：建连成功即 UP，耗时即 tcpConnectMs/latencyMs。
 */
export async function probeTcp(t: ProbeTargetSpec): Promise<ProbeOutcome> {
  const base = blankOutcome();
  const addr = parseHostPort(t.endpoint);
  if (!addr) {
    base.errorCode = 'BAD_ENDPOINT';
    base.errorMessage = `TCP endpoint must be host:port, got "${t.endpoint}"`;
    return base;
  }

  const started = performance.now();
  return new Promise<ProbeOutcome>((resolve) => {
    let settled = false;
    let socket: Socket | null = null;

    const finish = (outcome: ProbeOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      outcome.latencyMs = Math.round(performance.now() - started);
      socket?.destroy();
      resolve(outcome);
    };

    const timer = setTimeout(
      () => finish({ ...base, errorCode: 'TIMEOUT', errorMessage: `connect timeout after ${t.timeoutMs}ms` }),
      t.timeoutMs,
    );

    socket = netConnect({ host: addr.host, port: addr.port });
    socket.setNoDelay(true);

    socket.on('connect', () => {
      finish({
        ...base,
        ok: true,
        status: 'UP',
        tcpConnectMs: Math.round(performance.now() - started),
        resolvedAddress: socket?.remoteAddress ?? null,
      });
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        ...base,
        errorCode: classifyNetError(err),
        errorMessage: err.message.slice(0, 500),
      });
    });
  });
}

export function classifyNetError(err: NodeJS.ErrnoException): string {
  switch (err.code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'DNS_ERROR';
    case 'ECONNREFUSED':
      return 'CONN_REFUSED';
    case 'ECONNRESET':
      return 'CONN_RESET';
    case 'ETIMEDOUT':
      return 'TIMEOUT';
    case 'EACCES':
    case 'EPERM':
      return 'FORBIDDEN';
    default:
      return 'NET_ERROR';
  }
}
