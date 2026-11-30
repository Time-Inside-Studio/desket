// @ts-nocheck — Existing JavaScript contracts need explicit types.
function gif(frames,{width=2,height=1}={}){
  const header=Buffer.alloc(13);header.write('GIF89a');header.writeUInt16LE(width,6);header.writeUInt16LE(height,8);header[10]=0x81;
  const chunks=[header,Buffer.from([255,255,255,255,0,0,0,0,255,0,255,0])];
  for(const frame of frames){
    const gce=Buffer.from([0x21,0xf9,4,(frame.disposal||1)*4+(frame.transparent?1:0),frame.delay??10,0,0,0]);
    const descriptor=Buffer.alloc(10);descriptor[0]=0x2c;descriptor.writeUInt16LE(frame.left||0,1);descriptor.writeUInt16LE(frame.top||0,3);descriptor.writeUInt16LE(frame.width||width,5);descriptor.writeUInt16LE(frame.height||height,7);
    const codes=[...(frame.colors||[1,1]).flatMap(c=>[4,c]),5],data=Buffer.alloc(Math.ceil(codes.length*3/8));
    codes.forEach((code,i)=>{const p=i*3;data[p>>>3]|=code<<(p%8);if(p%8>5)data[(p>>>3)+1]|=code>>>(8-p%8);});
    chunks.push(gce,descriptor,Buffer.from([2]));for(let start=0;start<data.length;start+=255){const block=data.subarray(start,start+255);chunks.push(Buffer.from([block.length]),block);}chunks.push(Buffer.from([0]));
  }
  chunks.push(Buffer.from([0x3b]));return Buffer.concat(chunks);
}
module.exports={gif};
