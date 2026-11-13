export type TargetType = 'HTTP' | 'TCP' | 'DNS' | 'TLS';
export type HttpMethod = 'GET' | 'POST' | 'HEAD' | 'PUT' | 'PATCH' | 'DELETE';
export interface MonitorTarget {
  id: string; name: string; type: TargetType; endpoint: string; status: 'ACTIVE' | 'PAUSED';
  method: HttpMethod | null; headers: Record<string,string> | null; body: string | null;
  intervalSec: number; timeoutMs: number; expectedText: string | null;
  expectedStatuses: number[]; followRedirects: boolean;
  lastStatus: 'UP' | 'DOWN' | 'DEGRADED' | null; lastError: string | null;
  lastCheckedAt: string | null; lastLatencyMs: number | null;
}
export interface ProbeResult { id: string; time: string; ok: boolean; latencyMs: number | null; httpStatus: number | null; }
export interface AlertEvent { id: string; targetId: string; firedAt: string; payload: {targetName?:string;ruleType?:string} | null; }
export interface MonitorOverview { targets: MonitorTarget[]; firingAlerts: AlertEvent[]; openIncidents: { id:string }[]; }
export interface TargetForm {
  name:string;type:string;endpoint:string;method:string;intervalSec:number;timeoutMs:number;
  expectedText:string;headers:string;body:string;
}
/** Updates omit immutable type; explicit null clears previous optional configuration. */
export function targetPayload(form: TargetForm, editing: boolean) {
  let headers: Record<string,string> | null = null;
  if (form.headers.trim()) {
    try {
      const parsed: unknown = JSON.parse(form.headers);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some(v=>typeof v !== 'string')) throw new Error();
      headers = parsed as Record<string,string>;
    } catch { throw new Error('Headers 必须是值为字符串的 JSON 对象'); }
  }
  return {name:form.name.trim(),...(!editing?{type:form.type}:{}),endpoint:form.endpoint.trim(),
    intervalSec:Number(form.intervalSec),timeoutMs:Number(form.timeoutMs),headers,
    expectedText:form.expectedText || null,...(form.type==='HTTP'?{method:form.method}:{}),body:form.body || null};
}
export function errorMessage(error: unknown, fallback: string): string {
  const e = error as {response?:{data?:{message?:unknown}};message?:string};
  const message = e?.response?.data?.message;
  return Array.isArray(message) ? message.join('；') : typeof message === 'string' ? message : e?.message || fallback;
}
