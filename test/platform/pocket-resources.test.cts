const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const factory = require('../../dist/runtime/platform/pocket-resources.cjs').createPocketResources;
function createPocketResources(options) {
  const resource = factory(options);
  return {...resource, handle:(route, input, enabled) => resource.handle(route, {categories:enabled, ...input}, enabled)};
}

test('resource inventory is scoped and plugins cannot be uploaded', async () => {
  const registry = {state:{records:[
    {manifest:{packageType:'character',packageId:'test.role',version:'1.0.0'},contentHash:'a'.repeat(64)},
    {manifest:{packageType:'function-plugin',packageId:'test.plugin',version:'1.0.0'},contentHash:'b'.repeat(64)},
  ]},load(){}};
  const resource = createPocketResources({packageService:{registry}});
  try {
    assert.equal((await resource.handle('resources',{op:'list',offset:0},['characters'])).item.id, 'test.role');
    const {revision}=await resource.handle('resources',{op:'list',offset:0},['characters']);
    const check={op:'list',offset:0,knownRevision:revision};
    assert.deepEqual(await resource.handle('resources',check,['characters']),{categories:['characters'],revision,unchanged:true});
    registry.state.records[0].contentHash='c'.repeat(64);
    assert.notEqual((await resource.handle('resources',check,['characters'])).revision,revision);
    assert.equal((await resource.handle('resources',{op:'list',offset:1},['characters'])).item, null);
    assert.equal((await resource.handle('resources',{op:'list',offset:0},['collections'])).item, null);
    assert.equal((await resource.handle('resources',{op:'list',offset:0,categories:['collections']},['characters','collections'])).item, null);
    await assert.rejects(resource.handle('resources',{op:'begin',type:'function-plugin',size:1},['characters','collections']));
    await assert.rejects(resource.handle('resources',{op:'begin',type:'character',size:513*1024*1024},['characters']));
    await assert.rejects(resource.handle('resources',{op:'begin',type:'character',size:1},['collections']));
  } finally { resource.stop(); }
});

test('a real installed character exports and imports through bounded chunks', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-resource-test-'));
  const {createApplicationData} = require('../../dist/runtime/platform/application-data.cjs');
  const create = name => {
    const data = path.join(root, name);
    return createApplicationData({root:data, hostVersion:'0.3.0-preview.8', empty:true,
      settings:{root:data,core:()=>({data:{groups:[],assets:[]},revision:'test'})}});
  };
  const first = create('first'), second = create('second');
  const sender = createPocketResources({packageService:first.packageService}), receiver = createPocketResources({packageService:second.packageService});
  t.after(async () => { sender.stop(); receiver.stop(); await first.packageService.close(); await second.packageService.close(); first.close(); second.close(); fs.rmSync(root,{recursive:true,force:true}); });
  const image = path.join(root,'image.png');
  fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64'));
  const source = path.join(root,'role');
  require('../../tools/create-character-pack.cts').createStaticPack({root:source,image,characterId:'test.companion',name:'测试伙伴'});
  await first.packageService.install((await first.packageService.preview([{folder:source}])).token);
  const enabled = ['characters'];
  const item = (await sender.handle('resources',{op:'list',offset:0},enabled)).item;
  const download = await sender.handle('resources',{op:'download',hash:item.hash},enabled);
  const upload = await receiver.handle('resources',{op:'begin',type:'character',size:download.size},enabled);
  for (let offset=0; offset<download.size; offset+=512*1024) {
    const {data} = await sender.handle('resources',{op:'read',id:download.id,offset},enabled);
    await receiver.handle('resources',{op:'write',id:upload.id,offset,data},enabled);
  }
  await sender.handle('resources',{op:'release',id:download.id},enabled);
  await receiver.handle('resources',{op:'finish',id:upload.id},enabled);
  assert.equal((await receiver.handle('resources',{op:'commit'},enabled)).added,1);
  assert.equal(second.packageService.registry.state.records[0].contentHash,item.hash);
  assert.equal(second.packageService.library.view().items[0].characterId,'test.companion');
});

test('uploads enforce sequential bounded blocks and enabled categories', async () => {
  const resource = createPocketResources({packageService:{registry:{state:{records:[]},load(){}}}});
  try {
    const {id} = await resource.handle('resources',{op:'begin',type:'character',size:2},['characters']);
    await assert.rejects(resource.handle('resources',{op:'write',id,offset:1,data:'YQ=='},['characters']));
    await assert.rejects(resource.handle('resources',{op:'write',id,offset:0,data:'YQ=='},['collections']));
    assert.equal((await resource.handle('resources',{op:'write',id,offset:0,data:'YQ=='},['characters'])).written,1);
    await assert.rejects(resource.handle('resources',{op:'finish',id},['characters']));
  } finally { resource.stop(); }
});
