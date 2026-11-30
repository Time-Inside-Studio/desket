const MIN_TOKENS=1,MAX_TOKENS=Number.MAX_SAFE_INTEGER,DEFAULT_CHAT_TOKENS=20000,DEFAULT_PLAN_TOKENS=10000,DEFAULT_PLAN_TIMEOUT=12000;
function outputLimit(value=DEFAULT_CHAT_TOKENS){
  if(!Number.isSafeInteger(value)||value<MIN_TOKENS)throw new Error('最高输出额度须为可精确保存的正整数 token。');
  return value;
}
function planningLimit(value=DEFAULT_PLAN_TOKENS){return outputLimit(value);}
function planningTimeout(value=DEFAULT_PLAN_TIMEOUT){
  if(!Number.isInteger(value)||value<1000||value>600000)throw new Error('规划等待时间须为 1000–600000 之间的整数毫秒。');
  return value;
}
module.exports={MIN_TOKENS,MAX_TOKENS,DEFAULT_CHAT_TOKENS,DEFAULT_PLAN_TOKENS,DEFAULT_PLAN_TIMEOUT,outputLimit,planningLimit,planningTimeout};
