const {createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');
function key(){const value=process.env.TARGET_SECRET_KEY;if(!value||!/^[0-9a-f]{64}$/i.test(value))throw new Error('TARGET_SECRET_KEY must be a 32-byte hex key for target credentials');return Buffer.from(value,'hex');}
function seal(value){if(value==null)return null;const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return 'pulse:v1:'+iv.toString('base64')+':'+cipher.getAuthTag().toString('base64')+':'+data.toString('base64');}
function open(value){if(value==null)return null;const text=typeof value==='object'?value.$pulseSecret:value;if(typeof text!=='string'||!text.startsWith('pulse:v1:'))return value;const [, ,iv,tag,data]=text.split(':');const cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64'));cipher.setAuthTag(Buffer.from(tag,'base64'));return JSON.parse(Buffer.concat([cipher.update(Buffer.from(data,'base64')),cipher.final()]).toString('utf8'));}
function protect(target){return {...target,headers:target.headers?{$pulseSecret:seal(target.headers)}:null,body:target.body==null?null:seal(target.body)};}
function reveal(target){return {...target,headers:open(target.headers),body:open(target.body)};}
module.exports={seal,open,protect,reveal};
