export interface SlaSample { time: Date; ok: boolean }
export interface SlaWindow { startsAt: Date; endsAt: Date }
/** Step-held observations expire after two configured intervals. Missing time is explicit. */
export function timeWeightedSla(samples: SlaSample[], windows: SlaWindow[], start: Date, end: Date, intervalSec: number) {
  const a=+start,b=+end,ttl=intervalSec*2000;
  const points=samples.filter(s=>+s.time<b).sort((x,y)=>+x.time-+y.time);
  const boundaries=new Set<number>([a,b]);
  for(const s of points) {if(+s.time>a)boundaries.add(+s.time);if(+s.time+ttl>a&&+s.time+ttl<b)boundaries.add(+s.time+ttl);}
  for(const w of windows) {boundaries.add(Math.max(a,Math.min(b,+w.startsAt)));boundaries.add(Math.max(a,Math.min(b,+w.endsAt)));}
  const edges=[...boundaries].sort((x,y)=>x-y);let upMs=0,downMs=0,unknownMs=0,maintenanceMs=0,index=-1;
  for(let i=0;i<edges.length-1;i++) {const t=edges[i],duration=edges[i+1]-t;if(duration<=0)continue;
    while(index+1<points.length&&+points[index+1].time<=t)index++;
    if(windows.some(w=>+w.startsAt<=t&&+w.endsAt>t)){maintenanceMs+=duration;continue;}
    const s=points[index];if(!s||t>=+s.time+ttl)unknownMs+=duration;else if(s.ok)upMs+=duration;else downMs+=duration;
  }
  return summarizeSla(upMs,downMs,maintenanceMs,start,end);
}
export function summarizeSla(upMs:number,downMs:number,maintenanceMs:number,start:Date,end:Date){
  const eligibleMs=Math.max(0,+end-+start-maintenanceMs),observedMs=upMs+downMs,unknownMs=Math.max(0,eligibleMs-observedMs);
  return {start:start.toISOString(),end:end.toISOString(),upMs,downMs,unknownMs,maintenanceMs,eligibleMs,
    uptimePercent:eligibleMs?100*upMs/eligibleMs:null,observedUptimePercent:observedMs?100*upMs/observedMs:null,
    coveragePercent:eligibleMs?100*observedMs/eligibleMs:null,policy:'elapsed-step; expires after 2 intervals; maintenance excluded; unknown is not uptime'};
}
