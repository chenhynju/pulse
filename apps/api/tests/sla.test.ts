import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timeWeightedSla} from '../src/modules/monitors/sla';
const at=(s:number)=>new Date(s*1000);
test('elapsed weighting differs from sample count and reports unknown gaps',()=>{
 const r=timeWeightedSla([{time:at(0),ok:true},{time:at(10),ok:false}],[],at(0),at(100),20);
 assert.equal(r.upMs,10000);assert.equal(r.downMs,40000);assert.equal(r.unknownMs,50000);
 assert.equal(r.uptimePercent,10);assert.equal(r.observedUptimePercent,20);assert.equal(r.coveragePercent,50);
});
test('overlapping maintenance is excluded once, predecessor and exact expiry are respected',()=>{
 const r=timeWeightedSla([{time:at(-5),ok:true}],[{startsAt:at(10),endsAt:at(30)},{startsAt:at(20),endsAt:at(40)}],at(0),at(60),30);
 assert.equal(r.maintenanceMs,30000);assert.equal(r.upMs,25000);assert.equal(r.unknownMs,5000);assert.equal(r.eligibleMs,30000);
});
test('empty and fully maintained reports never claim 100% uptime',()=>{
 assert.equal(timeWeightedSla([],[],at(0),at(60),5).uptimePercent,0);
 assert.equal(timeWeightedSla([],[{startsAt:at(-10),endsAt:at(100)}],at(0),at(60),5).uptimePercent,null);
});
