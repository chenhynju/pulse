/**
 * 探测结果的传输模型，字段对齐 mon_probe_result。
 * prober 只产出数据，不碰数据库；持久化由 processor 负责。
 */
export interface ProbeOutcome {
  ok: boolean;
  status: 'UP' | 'DOWN';
  httpStatus: number | null;
  latencyMs: number | null;
  dnsLookupMs: number | null;
  tcpConnectMs: number | null;
  tlsHandshakeMs: number | null;
  ttfbMs: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  resolvedAddress: string | null;
  certExpiresAt: Date | null;
}

/** target 表中探测所需的最小字段集（避免 processor 传整行之外的东西）。 */
export interface ProbeTargetSpec {
  id: string;
  type: 'HTTP' | 'TCP' | 'DNS' | 'TLS';
  endpoint: string;
  method: 'GET' | 'POST' | 'HEAD' | 'PUT' | 'PATCH' | 'DELETE' | null;
  headers: unknown;
  body: string | null;
  followRedirects: boolean;
  timeoutMs: number;
  expectedStatuses: number[];
  expectedText: string | null;
}
