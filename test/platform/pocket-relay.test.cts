const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { X509Certificate, createHash } = require('node:crypto');
const { publishRelay, relayAddress } = require('../../dist/runtime/platform/pocket-relay.cjs');

test('independent relay forwards a pinned device TLS stream over mutual TLS', {timeout:45000}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-relay-'));
  const binary = path.join(root, process.platform === 'win32' ? 'relay.exe' : 'relay');
  let child;
  t.after(async () => {
    if (child && child.exitCode === null) {
      const exit = once(child,'exit');
      child.kill();
      await exit;
    }
    fs.rmSync(root, {recursive:true,force:true,maxRetries:4});
  });
  execFileSync('go', ['build','-o',binary,'./cmd/desket-relay']);
  const service = await require('selfsigned').generate([{name:'commonName',value:'localhost'}], {
    extensions:[{name:'subjectAltName',altNames:[{type:2,value:'localhost'}]}]
  });
  const device = await require('selfsigned').generate([{name:'commonName',value:'Device'}], {keyType:'ec',curve:'P-256'});
  const identity = {cert:device.cert,key:device.private};
  const pin = createHash('sha256').update(new X509Certificate(device.cert).raw).digest('base64url');
  fs.writeFileSync(path.join(root,'cert.pem'), service.cert);
  fs.writeFileSync(path.join(root,'key.pem'), service.private,{mode:0o600});
  const target = tls.createServer(identity, socket => socket.pipe(socket));
  target.listen(0,'127.0.0.1');
  await once(target,'listening');
  t.after(() => target.close());
  const reserve = require('node:net').createServer();
  reserve.listen(0);
  await once(reserve,'listening');
  const port = reserve.address().port;
  reserve.close();
  await once(reserve,'close');
  child = spawn(binary,['-host','localhost','-listen',':'+port,'-cert','cert.pem','-key','key.pem'],{cwd:root,windowsHide:true});
  await new Promise<void>((resolve,reject) => {
    const timer = setTimeout(() => reject(Error('registration timeout')),12000);
    const stop = publishRelay('localhost',identity,{host:'127.0.0.1',port:target.address().port}, state => {
      if (state) { clearTimeout(timer); resolve(); }
    },{port,ca:service.cert});
    t.after(stop);
  });
  const servername = relayAddress('localhost',pin).split(':')[0];
  const link = tls.connect({host:'127.0.0.1',port,servername,rejectUnauthorized:false});
  t.after(() => link.destroy());
  await once(link,'secureConnect');
  assert.deepEqual(link.getPeerCertificate().raw,new X509Certificate(device.cert).raw);
  link.write('pinned');
  assert.equal((await once(link,'data'))[0].toString(),'pinned');
});

test('NAT-PMP checks the returned TCP port, renews the lease and expires stale hints', {timeout:6000}, async t => {
  const { mapTcp } = require('../../dist/runtime/platform/pocket-nat.cjs');
  const gateway = require('node:dgram').createSocket('udp4');
  gateway.bind(0,'127.0.0.1');
  await once(gateway,'listening');
  t.after(() => gateway.close());
  let requests = 0;
  gateway.on('message',(data, source) => {
    const send = reply => gateway.send(reply,source.port,source.address);
    if (data[1] === 0) {
      send(Buffer.from([0,128,0,0,0,0,0,1,8,8,4,4]));
      return;
    }
    assert.equal(data[1],2);
    assert.equal(data.readUInt16BE(4),39761);
    if (++requests > 1) return;
    const reply = Buffer.alloc(16);
    reply[1] = 130;
    reply.writeUInt16BE(39763,10);
    reply.writeUInt32BE(1,12);
    send(reply);
    reply.writeUInt16BE(39761,8);
    send(Buffer.from(reply));
  });
  const events: string[] = [];
  await new Promise<void>(resolve => {
    const close = mapTcp('127.0.0.1',39761, endpoint => {
      events.push(endpoint);
      if (!endpoint) resolve();
    }, async () => '127.0.0.1', gateway.address().port);
    t.after(close);
  });
  assert.deepEqual(events,['8.8.4.4:39763','']);
  assert.ok(requests >= 2);
});
