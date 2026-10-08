import { performance } from 'node:perf_hooks';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';

/**
 * HTTP/HTTPS 探测器。
 *
 * 骨架范围：Node 20 全局 fetch + 总耗时；分阶段 timing（DNS/TCP/TLS/TTFB）
 * 与 TLS 证书到期日需要 undici diagnostics channel 或自建 net/tls 探针，
 * 标记为 TODO，下一轮补齐（schema 列已预留）。
 */
export async function probeHttp(t: ProbeTargetSpec): Promise<ProbeOutcome> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('probe timeout')), t.timeoutMs);

  const base: ProbeOutcome = {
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

  try {
    const res = await fetch(t.endpoint, {
      method: t.method ?? 'GET',
      headers: normalizeHeaders(t.headers),
      body: t.method === 'GET' || t.method === 'HEAD' ? undefined : (t.body ?? undefined),
      redirect: t.followRedirects ? 'follow' : 'manual',
      signal: controller.signal,
    });

    base.httpStatus = res.status;

    // 断言 1：状态码。expectedStatuses 为空时接受任意 2xx/3xx。
    const statusOk = t.expectedStatuses && t.expectedStatuses.length > 0
      ? t.expectedStatuses.includes(res.status)
      : res.status >= 200 && res.status < 400;

    // 断言 2：响应体包含 expectedText（HEAD/无文本要求时跳过）。
    let textOk = true;
    if (t.expectedText) {
      const text = await res.text();
      textOk = text.includes(t.expectedText);
    }

    base.ok = statusOk && textOk;
    base.status = base.ok ? 'UP' : 'DOWN';
    if (!statusOk) base.errorCode = 'STATUS_MISMATCH';
    else if (!textOk) base.errorCode = 'TEXT_MISMATCH';

    return base;
  } catch (err) {
    const code = classifyError(err, controller.signal);
    base.errorCode = code;
    base.errorMessage = err instanceof Error ? err.message.slice(0, 500) : String(err);
    return base;
  } finally {
    clearTimeout(timer);
    base.latencyMs = Math.round(performance.now() - started);
  }
}

function normalizeHeaders(input: unknown): Record<string, string> | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function classifyError(err: unknown, signal: AbortSignal): string {
  if (signal.aborted) return 'TIMEOUT';
  const cause = (err as { cause?: { code?: string } })?.cause?.code;
  const code = (err as { code?: string })?.code ?? cause;
  switch (code) {
    case 'ENOTFOUND':
      return 'DNS_ERROR';
    case 'ECONNREFUSED':
      return 'CONN_REFUSED';
    case 'ECONNRESET':
      return 'CONN_RESET';
    case 'CERT_HAS_EXPIRED':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return 'TLS_ERROR';
    default:
      return 'HTTP_ERROR';
  }
}
