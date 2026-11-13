import { connect as tlsConnect, type TLSSocket, type PeerCertificate } from 'node:tls';
import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';
import { blankOutcome, parseHostPort, classifyNetError } from './tcp.prober';

/**
 * TLS/SSL 端口探测：完成 TCP 建连 + TLS 握手 + 证书校验（rejectUnauthorized）
 * 即 UP。记录分阶段耗时（tcpConnectMs / tlsHandshakeMs）与证书到期时间
 * （certExpiresAt，供 CERT_EXPIRY 告警规则使用）。
 */
export async function probeTls(t: ProbeTargetSpec): Promise<ProbeOutcome> {
  const base = blankOutcome();
  const addr = parseHostPort(t.endpoint, 443);
  if (!addr) {
    base.errorCode = 'BAD_ENDPOINT';
    base.errorMessage = `TLS endpoint must be host:port, got "${t.endpoint}"`;
    return base;
  }

  const started = performance.now();
  return new Promise<ProbeOutcome>((resolve) => {
    let settled = false;
    let tcpAt: number | null = null;
    let socket: TLSSocket | null = null;

    const finish = (outcome: ProbeOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      outcome.latencyMs = Math.round(performance.now() - started);
      socket?.destroy();
      resolve(outcome);
    };

    const timer = setTimeout(
      () => finish({ ...base, errorCode: 'TIMEOUT', errorMessage: `tls handshake timeout after ${t.timeoutMs}ms` }),
      t.timeoutMs,
    );

    socket = tlsConnect({
      host: addr.host,
      port: addr.port,
      servername: isIP(addr.host) ? undefined : addr.host, // SNI + 证书主机名校验
      rejectUnauthorized: true,
    });

    // 底层 TCP 建立时刻（TLSSocket 继承 net.Socket，connect 先于 secureConnect）
    socket.on('connect', () => {
      tcpAt = performance.now();
    });

    socket.on('secureConnect', () => {
      const handshakeDone = performance.now();
      const cert: PeerCertificate = socket!.getPeerCertificate();
      const expiresAt = cert?.valid_to ? new Date(cert.valid_to) : null;
      finish({
        ...base,
        ok: true,
        status: 'UP',
        tcpConnectMs: tcpAt !== null ? Math.round(tcpAt - started) : null,
        tlsHandshakeMs: Math.round(handshakeDone - (tcpAt ?? started)),
        resolvedAddress: socket!.remoteAddress ?? null,
        certExpiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
      });
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      const code = err.code;
      const tlsCodes = [
        'CERT_HAS_EXPIRED',
        'CERT_NOT_YET_VALID',
        'DEPTH_ZERO_SELF_SIGNED_CERT',
        'SELF_SIGNED_CERT_IN_CHAIN',
        'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        'UNABLE_TO_GET_ISSUER_CERT',
        'CERT_SIGNATURE_FAILURE',
        'ERR_TLS_CERT_ALTNAME_INVALID',
        'EPROTO',
      ];
      finish({
        ...base,
        errorCode: code && tlsCodes.includes(code) ? 'TLS_ERROR' : classifyNetError(err),
        errorMessage: err.message.slice(0, 500),
      });
    });
  });
}
