// Generates public, synthetic author samples. No profile, private key, network
// source or copyrighted character artwork is read by this tool.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../docs/package-examples'),C=require('../dist/runtime/platform/package-contract.cjs');
function write(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.isBuffer(value)?value:JSON.stringify(value,null,2)+'\n');}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
function manifest(id,name,kind){return {packageType:kind==='character'?'character':'asset-extension',packageId:'example.'+id,publisherId:'example.author',version:'1.0.0',name,license:'MIT',host:'>=0.3.0-0 <0.4.0',contentKind:kind,
 ...(kind==='character'?{contentManifest:'payload/character-pack.json',dependencies:[]}:{target:{characterId:'example.companion',compatibleMajor:1},dependencies:[{packageType:'character',packageId:'example.companion',range:'1.0.0',optional:false}]})};}
function writeSchema() {
 write(path.join(root,'../package-schemas-v4.json'),{format:'pet-package-public-schemas',version:4,schemas:C.schemas});
}
function prepare(){
 const character=path.join(root,'character'),payload=path.join(character,'payload');if(fs.existsSync(payload))throw Error('Public character sample already exists; review existing files instead of overwriting');
 write(path.join(root,'media/payload/scene.png'),png);
 require('./create-character-pack.cts').createStaticPack({root:payload,image:path.join(root,'media/payload/scene.png'),characterId:'example.companion',name:'示例伙伴'});
 write(path.join(character,'manifest.json'),manifest('companion','最小角色示例','character'));
 const wav=Buffer.alloc(44+1600);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);
 write(path.join(root,'media/payload/silence.wav'),wav);write(path.join(root,'media/manifest.json'),manifest('media','图片与音频示例','media'));
 const gif=Buffer.from('47494638396101000100800000ef444422c55e21ff0b4e45545343415045322e30030100000021f90400140000002c000000000100010000020244010021f90400140000002c00000000010001000002024c01003b','hex');
 write(path.join(root,'animation/payload/blink.gif'),gif);
 write(path.join(root,'animation/payload/character-pack.json'),{formatVersion:2,packageType:'extension',packageId:'example.animation',targetCharacterId:'example.companion',packageVersion:'1.0.0',compatibleMajor:1,name:'双色循环动画示例',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}});
 write(path.join(root,'animation/payload/appearance.json'),{composition:{assets:{blink:{file:'blink.gif',x:0,y:0,width:1,height:1,order:11,restricted:false}},poses:{standing:{bodies:{blink:{default:'blink'}}}}}});
 write(path.join(root,'animation/payload/rules.json'),{outfitNames:{blink:'双色循环'}});write(path.join(root,'animation/manifest.json'),{...manifest('animation','GIF图层动画示例','animation'),contentManifest:'payload/character-pack.json'});
 write(path.join(root,'theme/payload/theme.json'),{format:'pet-ui-theme',version:1,hostVersion:1,id:'example.theme',name:'示例界面主题',credit:'Public MIT example',scope:{characterId:'example.companion'},tokens:{accent:'#22c55e'},assets:{},components:{button:'default',card:'notice',surface:'paper'},runtime:{component:'Stack',children:[{component:'Title',binding:'role.name'},{component:'Text',text:'这是独立主题样例。'},{component:'Action',text:'启动伙伴',action:'launch'}]}});
 write(path.join(root,'theme/manifest.json'),{...manifest('theme','独立主题示例','theme'),contentManifest:'payload/theme.json'});
 writeSchema();
 return ['character','media','animation','theme'];
}
module.exports={prepare};
if (require.main === module) {
 if (process.argv.includes('--schema-only')) writeSchema();
 else console.log(JSON.stringify({prepared:prepare()}));
}
