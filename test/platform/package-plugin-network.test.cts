// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),net=require('node:net'),dns=require('node:dns'),https=require('node:https'),{EventEmitter}=require('node:events');
const N=require('../../dist/runtime/platform/package-plugin-network.cjs');
test('network addresses reject local, reserved, translated and documentation ranges',()=>{
 for(const address of ['127.0.0.1','10.1.2.3','100.64.1.2','169.254.1.1','172.31.2.3','192.168.1.1','198.18.1.2','203.0.113.8','224.0.0.1','::1','fc00::1','fe80::1','::ffff:127.0.0.1','64:ff9b::808:808','2001:db8::1','2002:0808:0808::1','3fff::1'])assert.equal(N.publicAddress(address),false,address);
 for(const address of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111','2001:4860:4860::8888'])assert.equal(N.publicAddress(address),true,address);
});
test('connection lookup rejects mixed or changed DNS answers and returns validated addresses',async()=>{
 const lookup=answers=>(_host,_options,callback)=>callback(null,answers);
 const resolve=(answers,options={})=>new Promise((ok,fail)=>N.checkedLookup('approved.example',options,(error,...values)=>error?fail(error):ok(values),lookup(answers)));
 await assert.rejects(resolve([{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}]),/pkg-network-address/);
 await assert.rejects(resolve([{address:'::ffff:127.0.0.1',family:6}]),/pkg-network-address/);
 assert.deepEqual(await resolve([{address:'8.8.8.8',family:4}]),['8.8.8.8',4]);
 assert.deepEqual(await resolve([{address:'8.8.8.8',family:4}],{all:true}),[[{address:'8.8.8.8',family:4}]]);
});
test('actual connection rejects literal loopback and a DNS answer pointing to loopback',async t=>{
 let connections=0;const server=net.createServer(socket=>{connections++;socket.destroy();});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;assert.throws(()=>N.request(`https://127.0.0.1:${port}/`,{}),/pkg-network-address/);
 const original=dns.lookup;dns.lookup=(host,options,callback)=>callback(null,[{address:'127.0.0.1',family:4}]);
 try{await assert.rejects(N.request(`https://approved.example:${port}/`,{}),/pkg-network-address/);}finally{dns.lookup=original;}
 assert.equal(connections,0);
});
test('TLS transport keeps validated lookup and limits redirects and response size',async()=>{
 const original=https.request;let status=200,body=Buffer.from('ok'),seen;
 https.request=(url,options,callback)=>{seen={url,options};const req=new EventEmitter();req.end=()=>queueMicrotask(()=>{const res=new EventEmitter();res.statusCode=status;res.headers={'content-type':'text/plain'};res.destroy=()=>{};callback(res);if(status<300||status>=400){res.emit('data',body);res.emit('end');}});return req;};
 try{
  assert.deepEqual(await N.request('https://example.com/',{method:'GET',headers:{}}),{status:200,contentType:'text/plain',body:'ok'});
  assert.equal(seen.options.lookup,N.checkedLookup);assert.equal(seen.options.agent,false);assert.equal(seen.url.hostname,'example.com');
  status=302;await assert.rejects(N.request('https://example.com/',{headers:{}}),/pkg-network-redirect/);
  status=200;body=Buffer.alloc(8193);await assert.rejects(N.request('https://example.com/',{headers:{}}),/pkg-network-size/);
 }finally{https.request=original;}
});
