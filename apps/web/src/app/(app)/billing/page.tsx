'use client';
import { useEffect, useState, useCallback } from 'react';
import PageHeader from '@/components/PageHeader';
import { Card, Button, Badge, Input, Field, InlineError } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';

export default function BillingPage() {
  const hasPerm = useAuthStore((s) => s.hasPerm);
  const [overview, setOverview] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [o, p] = await Promise.all([
      api.get('/billing/overview'),
      api.get('/billing/plans'),
    ]);
    setOverview(o.data);
    setPlans(p.data);
    if (hasPerm('billing:manage')) {
      api.get('/billing/events').then((r) => setEvents(r.data)).catch(() => setEvents([]));
    }
  }, [hasPerm]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const subscribe = async (code: string) => {
    setError(null);
    if (!confirm(`确认在沙盒环境切换到「${code}」套餐？不会产生真实支付。`)) return;
    try {
      await api.post('/billing/subscribe', { planCode: code, interval: 'monthly' });
      await refresh();
    } catch (e: any) {
      setError(e.response?.data?.message ?? '变更失败');
    }
  };


  const ent=overview?.entitlement;
  const seatsUsed=overview?.activeSeats ?? 0;
  return (
    <div className="p-6">
      <PageHeader
        title="套餐与权益"
        description="服务替身：当前为沙盒环境，所有变更不产生真实扣款"
      />

      <InlineError message={error} />

      {/* 当前权益 */}
      {overview ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Stat label="当前套餐" value={overview.organization.plan?.name ?? '-'} />
          <Stat
            label="席位使用"
            value={`${seatsUsed} / ${ent.seatsIncluded}`}
            warn={seatsUsed >= ent.seatsIncluded}
          />
          <Stat
            label="AI 额度"
            value={`${(ent.aiCreditsUsed / 10000).toFixed(1)} / ${(ent.aiCreditsTotal / 10000).toFixed(0)} 万 tokens`}
          />
          <Stat label="项目上限 / 存储" value={`${ent.maxProjects} 个 / ${ent.storageGb} GB`} />
        </div>
      ) : null}

      {/* 套餐选择 */}
      {hasPerm('billing:change') ? (
        <div className="grid md:grid-cols-3 gap-4 mb-6">
          {plans.map((p) => {
            const current = overview?.organization.plan?.code === p.code;
            return (
              <Card key={p.code} className="p-5">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-slate-800">{p.name}</h3>
                  {current ? <Badge tone="green">当前套餐</Badge> : null}
                </div>
                <div className="mt-3">
                  <span className="text-2xl font-semibold text-slate-800">
                    ¥{Number(p.priceMonthly)}
                  </span>
                  <span className="text-sm text-slate-400"> /月 · ¥{Number(p.priceYearly)}/年</span>
                </div>
                <ul className="mt-4 space-y-1.5 text-xs text-slate-600">
                  <li>{p.seatsIncluded} 个席位</li>
                  <li>{(p.aiCredits / 10000).toFixed(0)} 万 AI tokens/月</li>
                  <li>{p.maxProjects} 个项目 · {p.storageGb} GB 存储</li>
                </ul>
                <Button
                  className="w-full mt-5"
                  variant={current ? 'secondary' : 'primary'}
                  disabled={current}
                  onClick={() => subscribe(p.code)}
                >
                  {current ? '使用中' : '沙盒切换'}
                </Button>
              </Card>
            );
          })}
        </div>
      ) : null}

      <p className="mb-6 text-xs text-slate-500">当前计费为沙盒演示。签名 Webhook 幂等验收由管理员在 CLI 执行，不在浏览器中生成或暴露签名密钥。</p>

      {/* 计费事件 */}
      {hasPerm('billing:manage') ? (
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">计费事件（最近 50 条）</h2>
          {events.length === 0 ? (
            <p className="text-xs text-slate-400">暂无事件</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-100">
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">Event ID</th>
                  <th className="py-2 pr-3">类型</th>
                  <th className="py-2">时间</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-3 text-slate-600">{e.provider}</td>
                    <td className="py-2 pr-3 text-slate-600">{e.eventId}</td>
                    <td className="py-2 pr-3 text-slate-600">{e.type}</td>
                    <td className="py-2 text-slate-400">{new Date(e.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      ) : null}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Card className="p-4">
      <div className={`text-lg font-semibold ${warn ? 'text-red-600' : 'text-slate-800'}`}>{value}</div>
      <div className="text-xs text-slate-500 mt-1">{label}</div>
    </Card>
  );
}
