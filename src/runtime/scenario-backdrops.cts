'use strict';

const fs=require('node:fs');
const path=require('node:path');

const DEFAULT='break';
const shared='共用 · ';
const nearby='角色住处周边';
const entries=[
 ['break',shared+'工地与公司','工地休息室 · 雨天','雨天的休息室，桌上有刚泡好的茶'],
 ['work',shared+'工地与公司','工地材料堆放区','工地暂时收工，大家在材料堆放区碰面'],
 ['office',shared+'工地与公司','公司办公室','大家回到办公室，聊聊明天的安排'],
 ['shop',shared+'日常与出行','便利店','大家在便利店碰面，挑点饮料和零食'],
 ['ramen',shared+'日常与出行','拉面店','在拉面店找张桌子，边等上菜边聊天'],
 ['station',shared+'日常与出行','车站前广场','在车站前碰头，商量接下来去哪儿'],
 ['park',shared+'日常与出行','公园 · 夜晚','夜幕降下，在公园休息一会儿'],
 ['hospital',shared+'日常与出行','医院大厅','在医院大厅等候，压低声音说话'],
 ['arcade',shared+'出游与休闲','游戏厅','游戏厅里传来音乐，商量先玩哪台'],
 ['festival',shared+'出游与休闲','祭典夜场','夜里的祭典亮起灯笼，在鼓台旁碰面'],
 ['camp',shared+'出游与休闲','露营篝火 · 夜晚','天黑后，围着营地篝火坐下'],
 ['inn',shared+'出游与休闲','旅馆大堂','抵达旅馆，在大堂等着办理入住'],
 ['aquarium',shared+'出游与休闲','水族馆大水槽','在大水槽前看着鱼群游过'],
 ['beach',shared+'出游与休闲','海滩 · 白天','海滩上起了风，沿着水边散步'],
 ['home','角色私有 · 示例角色','示例角色的房间','在示例角色的房间里坐下，和他聊几句','bunji'],
 ['bath','角色私有 · 示例角色','示例角色家浴室','示例角色在浴室收拾东西，隔着门说话','bunji'],
 ['tojiro-room','角色私有 · 示例角色B','示例角色B的房间','示例角色B邀请你来家里坐坐','tojiro'],
 ['living','角色私有 · 示例角色C','示例角色C家客厅','在示例角色C家客厅和他商量周末去哪儿','kumade'],
 ['kumade-bath','角色私有 · 示例角色C','示例角色C家浴室','示例角色C在亮着灯的浴室里收拾东西','kumade'],
 ['bunji-outside',nearby,'示例角色公寓楼外 · 白天','在示例角色公寓楼外等他'],
 ['tojiro-entry',nearby,'示例角色B家门外 · 夜晚','晚上，在示例角色B家门外碰面'],
 ['kumade-outside',nearby,'示例角色C家大门外 · 白天','在示例角色C家门前等他出来开门'],
].map(([id,group,name,opening,owner])=>Object.freeze({id,group,name,opening,owner:owner&&`example-work.${owner}`}));
const byId=new Map(entries.map(entry=>[entry.id,entry]));
const allowed=(entry,ids)=>!!entry&&(!entry.owner||ids.length===1&&entry.owner===ids[0]);
const publicEntry=({id,group,name,opening})=>({id,group,name,opening});

function list(ids){return entries.filter(entry=>allowed(entry,ids)).map(publicEntry);}
function get(id,ids){
 const entry=byId.get(id);
 if(!allowed(entry,ids))throw Error('当前角色或聊天方式无法使用此背景');
 return publicEntry(entry);
}
function image(id,ids){
 const entry=get(id,ids);
 try{return 'data:image/jpeg;base64,'+fs.readFileSync(path.join(__dirname,'../../src/scenario-art',`${entry.id}.jpg`)).toString('base64');}
 catch{return null;}
}

module.exports={DEFAULT,list,get,image};
