'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import PageHeader from '@/components/PageHeader';
import { Card, Badge, Empty, Select } from '@/components/ui';
import { api } from '@/lib/api';

const RANGES = [
  { label: '最近 1 小时', minutes: 60 },
  { label: '最近 24 小时', minutes: 60 * 24 },
  { label: '最近 7 天', minutes: 60 * 24 * 7 },
];

export default function MonitorsOverviewPage() {
  const [data, setData] = useState<{ targets: any[]; firingAlerts: any[]; openIncidents: any[] } | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [minutes, setMinutes] = useState(60);
  const [results, setResults] = useState<any[]>([]);

  useEffect(() => {
    api.get('/monitors/overview').then((r) => {
      setData(r.data);
      // 支持从 targets 列表页 ?target=id 深链进入（client-only 读取，避免 Suspense 边界要求）
      const fromUrl = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('target') : null;
      setSelectedId(fromUrl ?? r.data.targets[0]?.id ?? '');
    });
  }, []);

  const loadResults = useCallback(async (targetId: string, m: number) => {
    if (!targetId) {
      setResults([]);
      return;
    }
    const { data: rows } = await api.get(`/monitors/targets/${targetId}/results?minutes=${m}`);
    setResults(rows);
  }, []);

  useEffect(() => {
    loadResults(selectedId, minutes);
    const timer = setInterval(() => loadResults(selectedId, minutes), 30_000);
    return () => clearInterval(timer);
  }, [selectedId, minutes, loadResults]);

  const selected = data?.targets.find((t) => t.id === selectedId) ?? null;
  const upCount = data?.targets.filter((t) => t.status === 'ACTIVE' && t.lastStatus === 'UP').length ?? 0;
  const downCount = data?.targets.filter((t) => t.status === 'ACTIVE' && t.lastStatus === 'DOWN').length ?? 0;

  const summary = useMemo(() => {
    if (results.length === 0) return null;
    const okCount = results.filter((r) => r.ok).length;
    const latencies = results.map((r) => r.latencyMs).filter((v): v is number => v != null).sort((a, b) => a - b);
    const p95 = latencies.length ? latencies[Math.max(0, Math.ceil(0.95 * latencies.length) - 1)] : null;
    return {
      uptimePct: ((okCount / results.length) * 100).toFixed(2),
      p95,
      probes: results.length,
    };
  }, [results]);

  const chartData = useMemo(
    () => results.map((r) => ({ time: new Date(r.time).getTime(), latency: r.latencyMs, ok: r.ok })),
    [results],
  );

  return (
    <div className="p-6 space-y-4">
      <PageHeader title="可用性总览" description="全组织监控目标健康状态与响应时延" />

      {/* 统计卡 */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard label="监控目标" value={data?.targets.length ?? '-'} />
        <StatCard label="正常" value={upCount} tone="text-emerald-600" />
        <StatCard label="故障" value={downCount} tone="text-red-600" />
        <StatCard label="告警中" value={data?.firingAlerts.length ?? '-'} tone="text-red-600" />
        <StatCard label="未关单故障" value={data?.openIncidents.length ?? '-'} tone="text-amber-600" />
      </div>

      {/* FIRING 告警 */}
      {data && data.firingAlerts.length > 0 ? (
        <Card className="border-red-200">
          <div className="px-4 py-3 border-b border-slate-100 text-sm font-medium text-red-700">
            告警中（{data.firingAlerts.length}）
          </div>
          <div className="divide-y divide-slate-50">
            {data.firingAlerts.map((a) => (
              <div key={a.id} className="px-4 py-2.5 flex items-center gap-3 text-sm">
                <Badge tone="red">FIRING</Badge>
                <span className="text-slate-700">{(a.payload as any)?.targetName ?? a.targetId}</span>
                <Badge tone="slate">{(a.payload as any)?.ruleType ?? ''}</Badge>
                <span className="ml-auto text-xs text-slate-400">{new Date(a.firedAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* 目标详情图表 */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <Select value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="w-56">
            {(data?.targets ?? []).map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
          <Select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-36">
            {RANGES.map((r) => (
              <option key={r.minutes} value={r.minutes}>{r.label}</option>
            ))}
          </Select>
          {selected ? <Badge tone="violet">{selected.type}</Badge> : null}
          {summary ? (
            <div className="ml-auto flex gap-4 text-sm text-slate-600">
              <span>可用率 <b className={Number(summary.uptimePct) >= 99 ? 'text-emerald-600' : 'text-red-600'}>{summary.uptimePct}%</b></span>
              <span>p95 <b className="text-slate-800">{summary.p95 ?? '-'} ms</b></span>
              <span className="text-xs text-slate-400 self-center">{summary.probes} 个探测点</span>
            </div>
          ) : null}
        </div>

        {!selectedId ? (
          <Empty text="还没有监控目标" />
        ) : chartData.length === 0 ? (
          <Empty text="该时间范围内暂无探测数据（worker 未启动或目标新建）" />
        ) : (
          <>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 5, right: 12, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis
                    dataKey="time"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={(t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} unit="ms" width={64} />
                  <Tooltip
                    labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                    formatter={(v) => [`${v} ms`, '延迟']}
                    contentStyle={{ fontSize: 12, borderRadius: 8 }}
                  />
                  <Line type="monotone" dataKey="latency" stroke="#2563eb" strokeWidth={1.5} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
            {/* 状态带：UP 绿 / DOWN 红，一眼看故障窗口 */}
            <div className="flex gap-[2px] mt-3 overflow-hidden">
              {chartData.map((d, i) => (
                <div
                  key={i}
                  title={`${new Date(d.time).toLocaleString()} ${d.ok ? 'UP' : 'DOWN'}`}
                  className={`h-3 flex-1 min-w-[2px] rounded-sm ${d.ok ? 'bg-emerald-400' : 'bg-red-500'}`}
                />
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-2xl font-semibold mt-1 ${tone ?? 'text-slate-800'}`}>{value}</div>
    </Card>
  );
}
