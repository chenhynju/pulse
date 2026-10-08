'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import PageHeader from '@/components/PageHeader';
import { Card, Button, Badge, Modal, Input, Textarea, Field, Select, Empty, InlineError } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';

const TYPE_HINT: Record<string, string> = {
  HTTP: '完整 URL，如 https://api.example.com/healthz',
  TCP: 'host:port，如 db.internal:5432',
  TLS: 'host:port（默认 443），探测证书+握手',
  DNS: '域名，如 example.com',
};

const EMPTY_FORM = {
  name: '',
  type: 'HTTP',
  endpoint: '',
  method: 'GET',
  intervalSec: 60,
  timeoutMs: 10000,
  expectedText: '',
  headers: '',
  body: '',
};

export default function MonitorsTargetsPage() {
  const hasPerm = useAuthStore((s) => s.hasPerm);
  const [list, setList] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const { data } = await api.get('/monitors/targets');
    setList(data);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setError(null);
    setOpen(true);
  };

  const openEdit = (t: any) => {
    setEditing(t);
    setForm({
      name: t.name,
      type: t.type,
      endpoint: t.endpoint,
      method: t.method ?? 'GET',
      intervalSec: t.intervalSec,
      timeoutMs: t.timeoutMs,
      expectedText: t.expectedText ?? '',
      headers: t.headers ? JSON.stringify(t.headers, null, 2) : '',
      body: t.body ?? '',
    });
    setError(null);
    setOpen(true);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let headers: Record<string, string> | undefined;
      if (form.headers.trim()) {
        try {
          headers = JSON.parse(form.headers);
        } catch {
          throw new Error('Headers 必须是合法 JSON');
        }
      }
      const payload: any = {
        name: form.name,
        type: form.type,
        endpoint: form.endpoint,
        intervalSec: Number(form.intervalSec),
        timeoutMs: Number(form.timeoutMs),
        ...(headers ? { headers } : {}),
        ...(form.expectedText ? { expectedText: form.expectedText } : {}),
        ...(form.type === 'HTTP' ? { method: form.method } : {}),
        ...(form.body ? { body: form.body } : {}),
      };
      if (editing) {
        await api.patch(`/monitors/targets/${editing.id}`, payload);
      } else {
        await api.post('/monitors/targets', payload);
      }
      setOpen(false);
      await refresh();
    } catch (e: any) {
      setError(e.response?.data?.message ?? e.message ?? '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const togglePause = async (t: any) => {
    try {
      await api.post(`/monitors/targets/${t.id}/${t.status === 'ACTIVE' ? 'pause' : 'resume'}`);
      await refresh();
    } catch (e: any) {
      alert(e.response?.data?.message ?? '操作失败');
    }
  };

  const remove = async (t: any) => {
    if (!confirm(`确认删除监控目标「${t.name}」？其时序数据与告警规则将一并删除。`)) return;
    try {
      await api.delete(`/monitors/targets/${t.id}`);
      await refresh();
    } catch (e: any) {
      alert(e.response?.data?.message ?? '删除失败');
    }
  };

  return (
    <div className="p-6">
      <PageHeader title="监控目标" description="HTTP / TCP / DNS / TLS 可用性探测配置">
        {hasPerm('monitor:target:add') ? <Button onClick={openCreate}>新建目标</Button> : null}
      </PageHeader>

      {list.length === 0 ? (
        <Empty text="还没有监控目标，点击右上角新建" />
      ) : (
        <Card>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                <th className="px-4 py-3 font-medium">名称</th>
                <th className="px-4 py-3 font-medium">类型</th>
                <th className="px-4 py-3 font-medium">地址</th>
                <th className="px-4 py-3 font-medium">间隔</th>
                <th className="px-4 py-3 font-medium">最近状态</th>
                <th className="px-4 py-3 font-medium">延迟</th>
                <th className="px-4 py-3 font-medium">最近探测</th>
                <th className="px-4 py-3 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="border-b border-slate-50 hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/monitors/overview?target=${t.id}`} className="font-medium text-blue-600 hover:underline">
                      {t.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3"><Badge tone="violet">{t.type}</Badge></td>
                  <td className="px-4 py-3 max-w-xs truncate text-slate-600" title={t.endpoint}>{t.endpoint}</td>
                  <td className="px-4 py-3 text-slate-600">{t.intervalSec}s</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={t.lastStatus} targetStatus={t.status} lastError={t.lastError} />
                  </td>
                  <td className="px-4 py-3 text-slate-600">{t.lastLatencyMs != null ? `${t.lastLatencyMs} ms` : '-'}</td>
                  <td className="px-4 py-3 text-slate-500 text-xs">
                    {t.lastCheckedAt ? new Date(t.lastCheckedAt).toLocaleString() : '未探测'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      {hasPerm('monitor:target:edit') ? (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => openEdit(t)}>编辑</Button>
                          <Button size="sm" variant="ghost" onClick={() => togglePause(t)}>
                            {t.status === 'ACTIVE' ? '暂停' : '恢复'}
                          </Button>
                        </>
                      ) : null}
                      {hasPerm('monitor:target:remove') && t.status !== 'ACTIVE' ? (
                        <Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove(t)}>删除</Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? '编辑监控目标' : '新建监控目标'}>
        <div className="space-y-3">
          <InlineError message={error} />
          <Field label="名称">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="生产 API 健康检查" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="类型">
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} disabled={!!editing}>
                <option value="HTTP">HTTP(S)</option>
                <option value="TCP">TCP</option>
                <option value="TLS">TLS</option>
                <option value="DNS">DNS</option>
              </Select>
            </Field>
            {form.type === 'HTTP' ? (
              <Field label="Method">
                <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                  {['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>
          <Field label="探测地址" hint={TYPE_HINT[form.type]}>
            <Input value={form.endpoint} onChange={(e) => setForm({ ...form, endpoint: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="间隔（秒）">
              <Input type="number" min={5} max={86400} value={form.intervalSec}
                onChange={(e) => setForm({ ...form, intervalSec: Number(e.target.value) })} />
            </Field>
            <Field label="超时（毫秒）">
              <Input type="number" min={500} max={30000} value={form.timeoutMs}
                onChange={(e) => setForm({ ...form, timeoutMs: Number(e.target.value) })} />
            </Field>
          </div>
          {form.type === 'HTTP' ? (
            <>
              <Field label="Headers（JSON，可选）">
                <Textarea rows={3} value={form.headers} onChange={(e) => setForm({ ...form, headers: e.target.value })}
                  placeholder='{"Authorization": "Bearer ..."}' />
              </Field>
              <Field label="期望响应包含（可选）">
                <Input value={form.expectedText} onChange={(e) => setForm({ ...form, expectedText: e.target.value })} />
              </Field>
            </>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={busy || !form.name || !form.endpoint}>
              {busy ? '保存中…' : '保存'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function StatusBadge({ status, targetStatus, lastError }: { status?: string; targetStatus: string; lastError?: string }) {
  if (targetStatus === 'PAUSED') return <Badge tone="amber">已暂停</Badge>;
  if (status === 'UP') return <Badge tone="green">UP</Badge>;
  if (status === 'DOWN') return <Badge tone="red">{lastError ?? 'DOWN'}</Badge>;
  if (status === 'DEGRADED') return <Badge tone="amber">DEGRADED</Badge>;
  return <Badge tone="slate">待探测</Badge>;
}
