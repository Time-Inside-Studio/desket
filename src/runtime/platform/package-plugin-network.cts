'use strict';
// The resolver is attached to the actual TLS connection, so a second DNS
// lookup cannot change the address after it has passed the policy.
const dns=require('node:dns'),https=require('node:https'),net=require('node:net');
const C=require('./package-contract.cjs');
function ipv4Number(ip){return ip.split('.').reduce((n,v)=>(n<<8n)|BigInt(v),0n);}
function ipv6Number(ip){
 const [left,right]=ip.toLowerCase().split('::');
 const a=left?left.split(':'):[],b=right?right.split(':'):[];
 const parts=right===undefined?a:[...a,...Array(8-a.length-b.length).fill('0'),...b];
 return parts.reduce((n,v)=>(n<<16n)|BigInt('0x'+v),0n);
}
function inRange(n,base,bits,width){return n>>BigInt(width-bits)===base>>BigInt(width-bits);}
const v4Blocked=[['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]].map(([a,b])=>[ipv4Number(a),b]);
const v6Blocked=[['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]].map(([a,b])=>[ipv6Number(a),b]);
function publicAddress(ip){
 const family=net.isIP(ip);
 if(family===4){const n=ipv4Number(ip);return !v4Blocked.some(([base,bits])=>inRange(n,base,bits,32));}
 if(family===6){
  // URL canonicalization converts IPv4-mapped forms to hex. Restricting to
  // global unicast excludes mapped, loopback, unique-local and link-local.
  try{const canonical=new URL('https://['+ip+']/').hostname.slice(1,-1),n=ipv6Number(canonical);
   return inRange(n,ipv6Number('2000::'),3,128)&&!v6Blocked.some(([base,bits])=>inRange(n,base,bits,128));
  }catch{return false;}
 }
 return false;
}
function checkedLookup(hostname,options,callback,lookup=dns.lookup){
 lookup(hostname,{all:true,verbatim:true},(error,addresses)=>{
  if(error)return callback(error);
  if(!Array.isArray(addresses)||!addresses.length||addresses.some(row=>!row||!publicAddress(row.address)||net.isIP(row.address)!==row.family))return callback(C.fault('pkg-network-address'));
  // Node may request all addresses for its connection-family selection.
  if(options?.all)return callback(null,addresses);
  callback(null,addresses[0].address,addresses[0].family);
 });
}
function request(url,options){
 const parsed=new URL(url),hostname=parsed.hostname.replace(/^\[|\]$/g,'');
 C.need(!net.isIP(hostname)||publicAddress(hostname),'pkg-network-address');
 return new Promise((resolve,reject)=>{
  let done=false;const fail=error=>{if(!done){done=true;reject(error);}};
  const req=https.request(parsed,{method:options.method,headers:options.headers,signal:options.signal,agent:false,lookup:checkedLookup},res=>{
   if(res.statusCode>=300&&res.statusCode<400){res.destroy();fail(C.fault('pkg-network-redirect'));return;}
   let size=0;const chunks=[];res.on('data',chunk=>{size+=chunk.length;if(size>8192){res.destroy();fail(C.fault('pkg-network-size'));}else chunks.push(chunk);});
   res.on('error',fail);res.on('aborted',()=>fail(C.fault('pkg-network-response')));
   res.on('end',()=>{if(done)return;done=true;resolve({status:res.statusCode,contentType:typeof res.headers['content-type']==='string'?res.headers['content-type']:null,body:Buffer.concat(chunks).toString('utf8')});});
  });
  req.on('error',fail);req.end(options.body);
 });
}
module.exports={publicAddress,checkedLookup,request};
