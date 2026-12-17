// Retrieval/display only. Storage identity and forgetting continue to use memory-concepts.cjs.
const concepts={coffee:/咖啡|拿铁|美式|卡布奇诺|浓缩|摩卡|\bcoffee\b|\blatte\b/,peanut:/花生|\bpeanuts?\b/,milk:/牛奶|牛乳|奶制品|乳制品|乳糖|\bmilk\b|\bdairy\b/,seafood:/海鲜|海产品|虾|蟹|贝类|\bseafood\b/,sleep:/睡觉|睡眠|失眠|睡不着|难以入睡|入睡困难|\binsomnia\b/,drink:/饮料|饮品|喝点|喝什么|喝些什么|喝点什么|一杯/,food:/夜宵|吃点|吃什么|餐|食物|点心|零食/};
function describe(value: string){
  const text=String(value).normalize('NFKC').toLowerCase();
  const topics=Object.entries(concepts).filter(([,re])=>re.test(text)).map(([id])=>id);
  const other=/他|她|示例角色|朋友|同事|妈妈|爸爸|家人|同学|室友|哥哥|姐姐|弟弟|妹妹/.test(text);
  const qualified=/如果|假如|要是|只在|只有|以前|曾经|过去|现在改|晚上|早上|偶尔|但是|不过(?!敏)|的话/.test(text);
  // Ambiguous negation is retained as original text; it must not become a blanket restriction.
  const negated=/不讨厌|不反感|不排斥|不是不|并非不|并不讨厌|并不反感|并不排斥|不过敏|没有.{0,8}过敏|并非.{0,8}过敏|没有戒|没戒/.test(text);
  const allergy=!negated&&/过敏/.test(text);
  const avoid=!negated&&/不(?:能|要|想|喜欢)?(?:再)?(?:喝|吃)|不喜欢|讨厌|不能碰|忌口|戒(?:了|掉)?/.test(text);
  const category: 'allergy' | 'avoid' | 'preference' | 'fact'=allergy?'allergy':avoid?'avoid':!negated&&/喜欢|爱喝|爱吃/.test(text)?'preference':'fact';
  const scope=other?'other':qualified?'qualified':'self';
  const specific=topics.filter(t=>!['drink','food','sleep'].includes(t));
  const constraint=scope==='self'&&(allergy||avoid);
  return {topics,category,scope,negated,constraint,conflictTopics:scope==='self'&&!negated&&specific.length===1&&category!=='fact'?specific:[]};
}
function association(memory: string,query: string){
  const m=describe(memory),q=describe(query),common=m.topics.filter(t=>q.topics.includes(t));
  const constraint=m.constraint&&((q.topics.includes('drink')&&m.topics.some(t=>['coffee','milk'].includes(t)))||(q.topics.includes('food')&&m.topics.some(t=>['peanut','milk','seafood'].includes(t))));
  return {common,constraint,score:common.length*3+(constraint?4:0)};
}
function items<Entry extends {text: string}>(memories: Entry[]){
  const rows=memories.map(memory=>({memory,facts:describe(memory.text)}));
  const categories=new Map<string,Set<string>>();
  for(const {facts} of rows)for(const topic of facts.conflictTopics){
    const group=categories.get(topic)??new Set<string>();
    group.add(facts.category);
    categories.set(topic,group);
  }
  const names={allergy:'过敏',avoid:'限制',preference:'偏好',fact:'事实'};
  return rows.map(({memory,facts})=>({
    ...memory,
    constraint:facts.constraint,
    categoryName:facts.scope==='other'?'他人原文':facts.scope==='qualified'?'条件／历史原文':facts.negated?'否定／待核对':names[facts.category],
    conflict:facts.conflictTopics.some(topic=>{
      const group=categories.get(topic);
      return group?.has('preference')&&(group.has('allergy')||group.has('avoid'));
    }),
  }));
}
export type RecallFacts = {describe: typeof describe; association: typeof association; items: typeof items};
module.exports={describe,association,items};
