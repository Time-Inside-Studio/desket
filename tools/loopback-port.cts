// @ts-nocheck — Existing JavaScript contracts need explicit types.
// QA servers use OS-selected ports. This Windows host allocates from 1024,
// including ports which fetch forbids before sending an HTTP request.
// Never change the machine's TCP configuration or weaken the HTTP client.
const forbidden=new Set([1719,1720,1723,2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080]);
async function listenLoopback(server){
  // A later fixture may receive the same OS port. Do not leave pooled clients
  // holding a connection to a server that its test has already closed.
  server.maxRequestsPerSocket=1;
  while(true){
    await new Promise((resolve,reject)=>{
      const failed=error=>{server.removeListener('listening',ready);reject(error);};
      const ready=()=>{server.removeListener('error',failed);resolve();};
      server.once('error',failed);server.once('listening',ready);server.listen(0,'127.0.0.1');
    });
    if(!forbidden.has(server.address().port))return server;
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
}
module.exports={listenLoopback,forbidden};
