// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {floatingLayout,intersects}=require('../dist/runtime/ui-layout.cjs');
const body={x:135,y:64,width:300,height:480};
const anchors={frame:{width:560,height:595},head:{x:230,y:64,width:110,height:95}};
function fixture(area,edge){
  const b={x:area.x+(edge.includes('left')?-body.x:edge.includes('right')?area.width-body.x-body.width:(area.width-560)/2),y:area.y+(edge.includes('top')?-body.y:edge.includes('bottom')?area.height-body.y-body.height:120),width:560,height:595};
  return {b,figure:{...body,x:b.x+body.x,y:b.y+body.y},face:{...anchors.head,x:b.x+anchors.head.x,y:b.y+anchors.head.y}};
}
test('top and corner speech stays beside the head instead of using a distant screen corner',()=>{
  for(const area of [{x:0,y:0,width:1920,height:1040},{x:-1920,y:-200,width:1920,height:1040}])for(const edge of ['top','top-left','top-right']){
    const {b,figure,face}=fixture(area,edge);
    for(const speechHeight of [60,142,240]){
      const r=floatingLayout(b,anchors,area,{body,speechHeight,composerVisible:false});
      assert.deepEqual(r.petShift,{x:0,y:0});assert.ok(!r.crowded);
      assert.ok(Math.abs(r.speech.y-face.y)<=8);assert.ok(!intersects(r.speech,figure));
      const gap=r.speech.x>=figure.x+figure.width?r.speech.x-figure.x-figure.width:figure.x-r.speech.x-r.speech.width;
      assert.ok(gap>=8&&gap<=12,edge+' speech remains next to the figure');
      if(edge==='top-left')assert.ok(r.speech.x>figure.x+figure.width);
      if(edge==='top-right')assert.ok(r.speech.x+r.speech.width<figure.x);
      assert.ok(r.toolbar.y>=figure.y+figure.height+8,'toolbar prefers feet');
    }
  }
});
test('all visibility combinations keep visible controls in bounds and do not move an edge pet',()=>{
  const area={x:-1280,y:-180,width:1280,height:900};
  for(const edge of ['top','left','right','top-left','top-right','bottom-left','bottom-right'])for(let bits=0;bits<8;bits++){
    const {b,figure}=fixture(area,edge),visible={toolbar:!!(bits&1),composer:!!(bits&2),speech:!!(bits&4)};
    const r=floatingLayout(b,anchors,area,{body,toolbarVisible:visible.toolbar,composerVisible:visible.composer,speechVisible:visible.speech});
    assert.deepEqual(r.petShift,{x:0,y:0},edge+' '+bits);
    const occupied=[figure];
    for(const name of ['toolbar','composer','speech'])if(visible[name]){
      const p=r[name];assert.ok(p.x>=area.x+8&&p.y>=area.y+8&&p.x+p.width<=area.x+area.width-8&&p.y+p.height<=area.y+area.height-8);
      assert.ok(occupied.every(other=>!intersects(p,other)));occupied.push(p);
    }
  }
});
test('hidden controls cannot displace a pet when no visible float needs space',()=>{
  const area={x:0,y:0,width:320,height:480},b={x:-body.x,y:-body.y,width:560,height:595};
  const r=floatingLayout(b,anchors,area,{body,toolbarVisible:false,composerVisible:false,speechVisible:false});
  assert.deepEqual(r.petShift,{x:0,y:0});assert.ok(!r.crowded);
});
test('lower speech avoids a rider without moving either role or the composer',()=>{
  const area={x:0,y:0,width:1440,height:1080},b={x:400,y:490,width:560,height:595};
  const settings={body,speechHeight:70,toolbarVisible:false,composerVisible:true};
  const rider={x:520,y:200,width:330,height:350};
  const ordinary=floatingLayout(b,anchors,area,settings);
  assert.ok(intersects(ordinary.speech,rider));
  const avoided=floatingLayout(b,anchors,area,{...settings,speechObstacles:[rider]});
  assert.ok(!intersects(avoided.speech,rider));
  assert.deepEqual(avoided.petShift,{x:0,y:0});
  assert.deepEqual(avoided.composer,ordinary.composer);
});
test('when no alternate speech placement fits, peer obstacles do not move the pet',()=>{
  const area={x:0,y:0,width:1440,height:1080},{b}=fixture(area,'top');
  const settings={body,toolbarVisible:false,composerVisible:false};
  assert.deepEqual(floatingLayout(b,anchors,area,{...settings,speechObstacles:[area]}),floatingLayout(b,anchors,area,settings));
});
test('degenerate work areas return finite clamped fallback rectangles',()=>{
  const area={x:0,y:0,width:160,height:120},b={x:0,y:0,width:560,height:595};
  const r=floatingLayout(b,anchors,area,{body});assert.equal(r.crowded,true);
  for(const name of ['toolbar','composer','speech']){
    const p=r[name];assert.ok(Object.values(p).every(Number.isFinite));
    assert.ok(p.x>=area.x&&p.y>=area.y&&p.x+p.width<=area.width&&p.y+p.height<=area.height);
  }
});
