'use client';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
export default function PlatformAudit(){const [rows,setRows]=useState<any[]>([]),[error,setError]=useState('');useEffect(()=>{api.get('/platform/audit').then(r=>setRows(r.data)).catch(()=>setError('无法读取平台审计，仅平台管理员可访问'));},[]);return <main className="p-6 space-y-4"><h1 className="text-2xl font-semibold">平台操作审计</h1><p>独立于租户角色与租户操作日志。最近100条。</p>{error&&<p role="alert">{error}</p>}{rows.map(r=><article className="border rounded p-3" key={r.id}><strong>{r.action}</strong><p>{r.resource_type} · {r.resource_id} · {new Date(r.created_at).toLocaleString()}</p><p className="text-sm text-slate-500">actor {r.actor_id} · trace {r.trace_id}</p></article>)}</main>;}
