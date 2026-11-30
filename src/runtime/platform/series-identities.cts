// Reviewed legacy identities, pinned to exact profile digests. Display names
// and relation ID substrings never infer an identity.
const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validEntity=value=>typeof value==='string'&&value.length<=160&&/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/.test(value);
const people=Object.freeze({bunji:'示例角色',tojiro:'示例角色B',kumade:'示例角色C',sasakichi:'笹吉',president:'狮子堂（社长）',buchi:'斑',tanumaru:'狸丸',player:'桌宠使用者',protagonist:'原作主角',mother:'主角母亲',anamori:'穴守',yukinojo:'雪之丞',kumaoki:'熊毅',kitano:'北野门','former-partner':'过去的配偶'});
const legacyEntities=Object.freeze({'example-work.shishido':'example-work.president','example-work.speaker-31e267066ca9':'example-work.mother'});
const canonical=id=>legacyEntities[id]||id;
const aliases=id=>({'example-work.president':['狮子堂','社长','シシドウ'],'example-work.buchi':['斑','ブチ'],'example-work.protagonist':['主人公','主角'],'example-work.mother':['母親','母亲'],'example-work.player':['玩家','当前桌宠使用者']})[canonical(id)]||[];
const reviewed=Object.freeze({
 'example-work.bunji':{hash:'a5595f20475f8b2978d70f4ac068d920c2f84b9d7a2574cf4e9b427854a1579a',subjectIds:['bunji'],relations:{tojiro:'tojiro',kumade:'kumade',sasakichi:'sasakichi',president:'president',tanumaru:'tanumaru',player:'player'}},
 'example-work.tojiro':{hash:'dc67040fd818e6f345fe5298961d55a59e2369d96c027e9c98f77e9d572ca1f2',subjectIds:['tojiro'],relations:{'tojiro-relation-kumade':'kumade','tojiro-relation-bunji':'bunji','tojiro-relation-yukinojo':'yukinojo','tojiro-relation-sasakichi':'sasakichi','tojiro-relation-president':'president','tojiro-relation-user':'player'}},
 'example-work.kumade':{hash:'79d19aee98d9d11df5f407986e02ca73de2424fae6bbe421988d97d4aeb47225',subjectIds:['kumade'],relations:{'kumade-relation-bunji':'bunji','kumade-relation-tojiro':'tojiro','kumade-relation-kumaoki':'kumaoki','kumade-relation-sasakichi':'sasakichi','kumade-relation-kitano':'kitano','kumade-relation-former-partner':'former-partner','kumade-relation-user':'player'}}
});
function review(characterId,profile){const row=reviewed[characterId];return row?{...row,valid:hash(profile)===row.hash}:null;}
function name(entityId){entityId=canonical(entityId);return entityId.startsWith('example-work.')?people[entityId.slice('example-work.'.length)]||null:null;}
function validateProfile(profile){
 const identity=profile.identity||{};
 if(identity.entityId!==undefined&&!validEntity(identity.entityId))throw Error('人物统一身份无效');
 if(identity.subjectIds!==undefined&&(!Array.isArray(identity.subjectIds)||identity.subjectIds.length>100||identity.subjectIds.some(id=>typeof id!=='string'||!id||id.length>160)||new Set(identity.subjectIds).size!==identity.subjectIds.length))throw Error('人物事实主体编号无效');
 for(const r of profile.relationships||[]){if(r.entityId!==undefined&&!validEntity(r.entityId)||r.characterId!==undefined&&!validEntity(r.characterId))throw Error('关系人物统一身份无效');}
 return profile;
}
module.exports={hash,validEntity,review,name,validateProfile,canonical,aliases,legacyEntities};
