'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {api} from '@/lib/api';
import {useAuthStore} from '@/store/auth';
const kinds=[['rules','告警规则'],['channels','通知渠道'],['maintenance','维护窗口'],['pages','状态页发布']] as const;
const ruleTypes=[['FAILURE_CONSECUTIVE','连续失败'],['LATENCY_P95','p95延迟'],['UPTIME_PERCENT','样本可用率'],['STATUS_CHANGE','状态抖动'],['CERT_EXPIRY','证书到期']];
export default function Settings(){
 const org=useAuthStore(s=>s.currentOrgId),canEdit=useAuthStore(s=>s.hasPerm)('monitor:target:edit');
 const [kind,setKind]=useState('rules'),[rows,setRows]=useState<any[]>([]),[targets,setTargets]=useState<any[]>([]),[form,setForm]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const refresh=()=>setRevision(value=>value+1);
 useEffect(()=>{let alive=true;setForm(null);setRows([]);setBusy(true);setError('');
  Promise.all([api.get(`/monitors/settings/${kind}`),api.get('/monitors/targets')]).then(([r,t])=>{if(alive){setRows(r.data);setTargets(t.data);}}).catch(()=>{if(alive)setError('配置加载失败，请重试');}).finally(()=>{if(alive)setBusy(false);});
  return()=>{alive=false;};
 },[org,kind,revision]);
 const change=(key:string,value:any)=>setForm((old:any)=>({...old,[key]:value}));
 const save=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError('');try{
   let payload:any={};
   if(kind==='rules')payload={name:form.name,targetId:form.targetId,type:form.type,enabled:form.enabled,threshold:Number(form.threshold),consecutive:Number(form.consecutive),windowMin:Number(form.windowMin),cooldownMin:Number(form.cooldownMin)};
   if(kind==='channels'){payload={name:form.name,type:form.type,enabled:form.enabled};if(form.address){payload.config=form.type==='EMAIL'?{to:form.address.split(',').map((s:string)=>s.trim()).filter(Boolean)}:form.type==='SLACK'?{webhookUrl:form.address}:{url:form.address,...(form.secret?{secret:form.secret}:{})};}}
   if(kind==='maintenance')payload={targetId:form.targetId||null,startsAt:new Date(form.startsAt).toISOString(),endsAt:new Date(form.endsAt).toISOString(),reason:form.reason};
   if(kind==='pages')payload={title:form.title,slug:form.slug,description:form.description,enabled:form.enabled,visibility:form.visibility,targetIds:form.targetIds};
   if(form.id)await api.patch(`/monitors/settings/${kind}/${form.id}`,payload);else await api.post(`/monitors/settings/${kind}`,payload);
   setForm(null);await refresh();
 }catch(e:any){setError(Array.isArray(e.response?.data?.message)?e.response.data.message.join('；'):e.response?.data?.message??'保存失败，请检查配置后重试');}finally{setBusy(false);}};
 const start=(row?:any)=>{setError('');setForm({name:'',title:'',slug:'',description:'',reason:'',enabled:true,visibility:'PUBLIC',targetIds:[],targetId:targets[0]?.id??'',type:kind==='channels'?'WEBHOOK':'FAILURE_CONSECUTIVE',threshold:1000,consecutive:3,windowMin:5,cooldownMin:30,startsAt:'',endsAt:'',...row,address:'',secret:'',...(row?.startsAt?{startsAt:localDate(row.startsAt),endsAt:localDate(row.endsAt)}:{})});};
 return <main className="p-6 max-w-5xl mx-auto space-y-5"><h1 className="text-2xl font-semibold">监控配置</h1><p className="text-slate-500">规则匹配的事件将投递到本组织所有已启用渠道。维护期继续采样，暂停告警并从时间加权 SLA 中排除。</p>
 <div className="flex flex-wrap gap-2">{kinds.map(([key,label])=><button key={key} onClick={()=>setKind(key)} className={`px-4 py-2 rounded ${kind===key?'bg-blue-600 text-white':'bg-slate-100'}`}>{label}</button>)}</div>
 {error&&<p role="alert" className="text-red-600">{error} <button onClick={refresh}>重新加载</button></p>}
 {kind==='channels'&&<p className="bg-amber-50 p-3 rounded">渠道地址和签名密钥加密保存，不回显。编辑时留空保留原配置。EMAIL 需要部署方配置并授权邮件发送；未配置时不会显示为投递成功。</p>}
 {kind==='pages'&&<p className="bg-amber-50 p-3 rounded">启用后，任何知道地址的人均可匿名查看所选组件名称、状态和事故时间。UNLISTED 不是访问控制；不发布端点、错误详情或凭据。</p>}
 {canEdit&&!form&&<button className="bg-blue-600 text-white rounded px-4 py-2" onClick={()=>start()}>新建{kinds.find(k=>k[0]===kind)?.[1]}</button>}
 {form&&<form onSubmit={save} className="border rounded-xl p-5 space-y-4 bg-white">
  {kind!=='maintenance'&&<Field label={kind==='pages'?'公开标题':'名称'} value={kind==='pages'?form.title:form.name} onChange={v=>change(kind==='pages'?'title':'name',v)} required/>}
  {(kind==='rules'||kind==='maintenance')&&<label className="block">监控目标<select className="block border rounded p-2 w-full" value={form.targetId??''} onChange={e=>change('targetId',e.target.value)}>{kind==='maintenance'&&<option value="">本组织全部目标</option>}{targets.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
  {kind==='rules'&&<><label className="block">规则类型<select className="block border p-2 w-full" value={form.type} onChange={e=>change('type',e.target.value)}>{ruleTypes.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <div className="grid sm:grid-cols-2 gap-3"><Field label="连续失败/翻转次数" type="number" value={form.consecutive} onChange={v=>change('consecutive',v)}/><Field label="阈值：毫秒 / 可用率基点(9900=99%) / 证书剩余天数" type="number" value={form.threshold} onChange={v=>change('threshold',v)}/><Field label="回看窗口（分钟）" type="number" value={form.windowMin} onChange={v=>change('windowMin',v)}/><Field label="冷却（分钟）" type="number" value={form.cooldownMin} onChange={v=>change('cooldownMin',v)}/></div></>}
  {kind==='channels'&&<><label>渠道类型<select className="block border p-2 w-full" value={form.type} onChange={e=>change('type',e.target.value)}>{['WEBHOOK','SLACK','EMAIL'].map(t=><option key={t}>{t}</option>)}</select></label><Field label={form.type==='EMAIL'?'收件邮箱（英文逗号分隔）':'通知URL'} value={form.address} onChange={v=>change('address',v)} required={!form.id}/>{form.type==='WEBHOOK'&&<Field type="password" label="HMAC签名密钥（可选；更新URL时需重新填写）" value={form.secret} onChange={v=>change('secret',v)}/>}</>}
  {kind==='maintenance'&&<><Field label="开始时间（本机时区）" type="datetime-local" required value={form.startsAt} onChange={v=>change('startsAt',v)}/><Field label="结束时间（本机时区）" type="datetime-local" required value={form.endsAt} onChange={v=>change('endsAt',v)}/><Field label="维护说明" value={form.reason} onChange={v=>change('reason',v)}/></>}
  {kind==='pages'&&<><Field label="URL标识（小写字母、数字、连字符，至少3位）" required value={form.slug} onChange={v=>change('slug',v)}/><Field label="公开描述" value={form.description} onChange={v=>change('description',v)}/><label>可见性<select className="block border p-2" value={form.visibility} onChange={e=>change('visibility',e.target.value)}><option>PUBLIC</option><option>UNLISTED</option></select></label><fieldset className="space-y-2"><legend>明确选择发布组件</legend>{targets.map(t=><label className="block" key={t.id}><input type="checkbox" checked={form.targetIds.includes(t.id)} onChange={e=>change('targetIds',e.target.checked?[...form.targetIds,t.id]:form.targetIds.filter((id:string)=>id!==t.id))}/> {t.name}</label>)}</fieldset></>}
  {kind!=='maintenance'&&<label className="block"><input type="checkbox" checked={form.enabled} onChange={e=>change('enabled',e.target.checked)}/> 启用</label>}
  <div className="flex gap-3"><button disabled={busy} className="bg-blue-600 text-white rounded px-4 py-2">{busy?'保存中…':'保存'}</button><button type="button" onClick={()=>setForm(null)}>取消</button></div>
 </form>}
 {busy&&!form?<p>加载中…</p>:rows.length===0?<p className="p-6 text-slate-500 border rounded">暂无配置，请新建。</p>:<div className="space-y-3">{rows.map(row=><article key={row.id} className="bg-white border rounded-lg p-4 flex flex-wrap gap-4 justify-between"><div><strong>{row.name??row.title??row.reason??'维护窗口'}</strong><p className="text-sm text-slate-500">{kind==='maintenance'?`${new Date(row.startsAt).toLocaleString()} — ${new Date(row.endsAt).toLocaleString()}`:`${row.type??row.visibility} · ${row.enabled?'已启用':'已停用'}`}</p>{kind==='pages'&&<Link className="text-blue-600" target="_blank" href={`/status/${row.slug}`}>查看公开状态页 ↗</Link>}</div>{canEdit&&<div className="flex gap-4"><button onClick={()=>start(row)}>编辑</button><button className="text-red-600" onClick={async()=>{if(!confirm('确认删除此配置？现有事故历史将保留。'))return;try{await api.delete(`/monitors/settings/${kind}/${row.id}`);await refresh();}catch{setError('删除失败，请重试');}}}>删除</button></div>}</article>)}</div>}
 <Link className="text-blue-600" href="/monitors/reports">查看 SLA 与投递记录 →</Link></main>;
}
function Field({label,value,onChange,type='text',required=false}:{label:string;value:any;onChange:(s:string)=>void;type?:string;required?:boolean}){return <label className="block text-sm">{label}<input className="block w-full border rounded p-2 mt-1" type={type} value={value??''} onChange={e=>onChange(e.target.value)} required={required}/></label>;}
function localDate(raw:string){const d=new Date(raw);return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
