import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AlertNotifierService} from '../src/alerting/alert-notifier.service';
test('EMAIL sends text with stable idempotency key; HTTP failure propagates; disabled never sends',async()=>{
 const previous={enabled:process.env.EMAIL_DELIVERY_ENABLED,key:process.env.RESEND_API_KEY,from:process.env.EMAIL_FROM},fetchBefore=global.fetch;
 const notifier:any=new AlertNotifierService({} as any);let calls=0;
 try {
  process.env.EMAIL_DELIVERY_ENABLED='true';process.env.RESEND_API_KEY='synthetic-test-only';process.env.EMAIL_FROM='ops@example.test';
  global.fetch=async(url:any,init:any)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.equal(init.headers['Idempotency-Key'],'delivery-test');const body=JSON.parse(init.body);assert.equal(body.text,'synthetic');assert.deepEqual(body.to,['receiver@example.test']);return new Response('{}',{status:200});};
  await notifier.send({type:'EMAIL',config:{to:['receiver@example.test']}},{title:'alert',detail:'synthetic',deliveryId:'delivery-test'});
  global.fetch=async()=>new Response('{}',{status:503});
  await assert.rejects(()=>notifier.send({type:'EMAIL',config:{to:['receiver@example.test']}},{title:'alert',detail:'synthetic'}),/503/);
  process.env.EMAIL_DELIVERY_ENABLED='false';await assert.rejects(()=>notifier.send({type:'EMAIL',config:{to:['receiver@example.test']}},{title:'alert',detail:'synthetic'}),/not configured/);assert.equal(calls,1);
 }finally{global.fetch=fetchBefore;for(const [key,value] of [['EMAIL_DELIVERY_ENABLED',previous.enabled],['RESEND_API_KEY',previous.key],['EMAIL_FROM',previous.from]]){if(value===undefined)delete process.env[key!];else process.env[key!]=value;}}
});
