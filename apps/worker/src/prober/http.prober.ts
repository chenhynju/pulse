import * as http from 'node:http';
import * as https from 'node:https';
import { TLSSocket } from 'node:tls';
import { performance } from 'node:perf_hooks';
import {gunzipSync,inflateSync,brotliDecompressSync} from 'node:zlib';
import type { ProbeOutcome, ProbeTargetSpec } from './prober.types';

/** A fresh connection per hop makes DNS/TCP/TLS timings attributable to this probe. */
export async function probeHttp(t:ProbeTargetSpec):Promise<ProbeOutcome>{
 const start=performance.now(),deadline=start+t.timeoutMs;
 const out:ProbeOutcome={ok:false,status:'DOWN',httpStatus:null,latencyMs:null,dnsLookupMs:null,tcpConnectMs:null,tlsHandshakeMs:null,ttfbMs:null,errorCode:null,errorMessage:null,resolvedAddress:null,certExpiresAt:null};
 let url=new URL(t.endpoint),method=t.method??'GET',body=t.body??undefined;
 let headers:Record<string,string>={};if(t.headers&&typeof t.headers==='object')for(const [k,v] of Object.entries(t.headers))if(typeof v==='string')headers[k]=v;
 try {
  for(let hop=0;hop<=5;hop++){
   const current=url,hopStart=performance.now();let socketAt=hopStart,lookupAt=hopStart,connectedAt=hopStart;
   out.dnsLookupMs=null;out.tcpConnectMs=null;out.tlsHandshakeMs=null;out.certExpiresAt=null;
   const response=await new Promise<{status:number;location?:string;text:string}>((resolve,reject)=>{
    if(deadline<=performance.now()){reject(Object.assign(new Error('probe timeout'),{code:'TIMEOUT'}));return;}
    let settled=false;let timer:NodeJS.Timeout|undefined;
    const finish=(error:Error|null,value?:{status:number;location?:string;text:string})=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(value!);};
    const req=(url.protocol==='https:'?https:http).request(url,{method,headers,agent:false},res=>{
     out.httpStatus=res.statusCode??0;out.ttfbMs=Math.round(performance.now()-hopStart);
     if(t.followRedirects&&[301,302,303,307,308].includes(out.httpStatus)&&res.headers.location){finish(null,{status:out.httpStatus,location:res.headers.location,text:''});res.destroy();return;}
     if(!t.expectedText||method==='HEAD'){finish(null,{status:out.httpStatus,text:''});res.destroy();return;}
     const chunks:Buffer[]=[];let size=0;
     res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>1024*1024){finish(Object.assign(new Error('assertion body exceeds 1 MiB'),{code:'BODY_TOO_LARGE'}));res.destroy();}else chunks.push(chunk);});
     res.on('end',()=>{
      try {let bytes=Buffer.concat(chunks);const encoding=String(res.headers['content-encoding']??'').toLowerCase();
       if(encoding==='gzip')bytes=gunzipSync(bytes,{maxOutputLength:1024*1024});
       else if(encoding==='deflate')bytes=inflateSync(bytes,{maxOutputLength:1024*1024});
       else if(encoding==='br')bytes=brotliDecompressSync(bytes,{maxOutputLength:1024*1024});
       else if(encoding&&encoding!=='identity')throw new Error('unsupported content encoding');
       finish(null,{status:out.httpStatus!,text:bytes.toString('utf8')});
      }catch{finish(Object.assign(new Error('response decoding failed or exceeds 1 MiB'),{code:'BODY_DECODE_ERROR'}));}
     });
     res.on('error',e=>finish(e));res.on('aborted',()=>finish(Object.assign(new Error('response aborted'),{code:'ECONNRESET'})));
    });
    timer=setTimeout(()=>req.destroy(Object.assign(new Error('probe timeout'),{code:'TIMEOUT'})),Math.max(1,deadline-performance.now()));
    req.on('socket',socket=>{
     socketAt=performance.now();lookupAt=socketAt;
     socket.on('lookup',()=>{lookupAt=performance.now();out.dnsLookupMs=Math.round(lookupAt-socketAt);});
     socket.on('connect',()=>{connectedAt=performance.now();out.tcpConnectMs=Math.round(connectedAt-lookupAt);out.resolvedAddress=socket.remoteAddress??null;});
     if(socket instanceof TLSSocket)socket.on('secureConnect',()=>{out.tlsHandshakeMs=Math.round(performance.now()-connectedAt);const cert=socket.getPeerCertificate();if(cert.valid_to){const expiry=new Date(cert.valid_to);if(Number.isFinite(+expiry))out.certExpiresAt=expiry;}});
    });
    req.on('error',e=>finish(e));
    if(body&&method!=='GET'&&method!=='HEAD')req.write(body);req.end();
   });
   if(response.location){if(hop===5)throw Object.assign(new Error('too many redirects'),{code:'REDIRECT_LIMIT'});
    url=new URL(response.location,current);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Object.assign(new Error('unsupported redirect'),{code:'REDIRECT_INVALID'});
    if(current.protocol==='https:'&&url.protocol==='http:')throw Object.assign(new Error('HTTPS downgrade rejected'),{code:'REDIRECT_DOWNGRADE'});
    if(url.origin!==current.origin){
     if(!['GET','HEAD'].includes(method)&&![301,302,303].includes(response.status))throw Object.assign(new Error('cross-origin body redirect rejected'),{code:'REDIRECT_UNSAFE'});
     headers=Object.fromEntries(Object.entries(headers).filter(([k])=>['accept','accept-language','user-agent'].includes(k.toLowerCase())));
    }
    if(response.status===303||(method==='POST'&&[301,302].includes(response.status))){method='GET';body=undefined;headers=Object.fromEntries(Object.entries(headers).filter(([k])=>!['content-length','content-type','transfer-encoding'].includes(k.toLowerCase())));}continue;
   }
   const statusOk=t.expectedStatuses?.length?t.expectedStatuses.includes(response.status):response.status>=200&&response.status<400;
   const textOk=!t.expectedText||method==='HEAD'||response.text.includes(t.expectedText);
   out.ok=statusOk&&textOk;out.status=out.ok?'UP':'DOWN';out.errorCode=!statusOk?'STATUS_MISMATCH':!textOk?'TEXT_MISMATCH':null;break;
  }
 }catch(e){const code=(e as NodeJS.ErrnoException).code;out.errorCode=code==='ENOTFOUND'?'DNS_ERROR':code==='ECONNREFUSED'?'CONN_REFUSED':code==='ECONNRESET'?'CONN_RESET':code&&/CERT|TLS|SSL|SELF_SIGNED/.test(code)?'TLS_ERROR':code??'HTTP_ERROR';out.errorMessage=(e as Error).message.slice(0,500);}
 finally{out.latencyMs=Math.round(performance.now()-start);}
 return out;
}
