type PrefixFrame = { kind: 'object' | 'array'; path: Array<string | number>; state: 'keyOrEnd' | 'key' | 'colon' | 'value' | 'valueOrEnd' | 'commaOrEnd'; keys: Set<string>; key?: string; index: number };

class DialoguePrefix {
  maxBytes: number;
  maxDepth: number;
  raw: string;
  bytes: number;
  stack: PrefixFrame[];
  root: boolean;
  closed: boolean;
  failed: boolean;
  mode: 'normal' | 'string' | 'primitive';
  partial: string;
  target: boolean;
  escape: boolean;
  unicode: string | null;
  high: string;
  keyString: boolean;
  primitive: string;

  constructor({maxBytes=256000,maxDepth=12}: { maxBytes?: number; maxDepth?: number }={}){this.maxBytes=maxBytes;this.maxDepth=maxDepth;this.raw='';this.bytes=0;this.stack=[];this.root=false;this.closed=false;this.failed=false;this.mode='normal';this.partial='';this.target=false;this.escape=false;this.unicode=null;this.high='';this.keyString=false;this.primitive='';}
  fail(){this.failed=true;throw Object.assign(Error('模型返回的流式台词结构无效，本次回复已中断。'),{code:'invalid-stream-prefix'});}
  path(){const p=this.stack.at(-1);if(!p){if(this.root)this.fail();return [];}if(p.kind==='object'){if(p.state!=='value')this.fail();return [...p.path,p.key];}if(!['value','valueOrEnd'].includes(p.state))this.fail();return [...p.path,p.index];}
  consume(){const p=this.stack.at(-1);if(!p){this.root=true;return;}p.state='commaOrEnd';if(p.kind==='array')p.index++;}
  push(chunk: string): string {
    if(this.closed||this.failed)throw Error('stream-closed');
    if(typeof chunk!=='string')this.fail();
    this.bytes+=Buffer.byteLength(chunk);if(this.bytes>this.maxBytes)this.fail();this.raw+=chunk;
    let output='';
    const decoded=char=>{
      const n=char.charCodeAt(0);
      if(this.high){if(n<0xdc00||n>0xdfff)this.fail();char=this.high+char;this.high='';}
      else if(n>=0xd800&&n<=0xdbff){this.high=char;return;}
      else if(n>=0xdc00&&n<=0xdfff)this.fail();
      this.partial+=char;if(this.target)output+=char;
    };
    for(let i=0;i<chunk.length;i++){
      const ch=chunk[i];
      if(this.mode==='string'){
        if(this.unicode!==null){if(!/[a-fA-F0-9]/.test(ch))this.fail();this.unicode+=ch;if(this.unicode.length===4){const value=String.fromCharCode(parseInt(this.unicode,16));this.unicode=null;decoded(value);}continue;}
        if(this.escape){this.escape=false;if(ch==='u'){this.unicode='';continue;}const escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(!Object.hasOwn(escapes,ch))this.fail();decoded(escapes[ch]);continue;}
        if(ch==='\\'){this.escape=true;continue;}
        if(ch==='"'){
          if(this.high)this.fail();this.mode='normal';const p=this.stack.at(-1);
          if(this.keyString){if(p.keys.has(this.partial))this.fail();p.keys.add(this.partial);p.key=this.partial;p.state='colon';}
          else this.consume();
          this.target=false;continue;
        }
        if(ch.charCodeAt(0)<32)this.fail();decoded(ch);continue;
      }
      if(this.mode==='primitive'){
        if(!/[\s,\]}]/.test(ch)){this.primitive+=ch;continue;}
        try{const value=JSON.parse(this.primitive);if(value!==null&&typeof value==='object')this.fail();}catch{this.fail();}
        this.mode='normal';this.consume();i--;continue;
      }
      if(/\s/.test(ch))continue;
      const p=this.stack.at(-1);
      if(ch==='"'){
        this.keyString=p?.kind==='object'&&['key','keyOrEnd'].includes(p.state);
        const path=this.keyString?[]:this.path();this.target=path.length===3&&path[0]==='segments'&&Number.isInteger(path[1])&&path[2]==='text';
        this.partial='';this.mode='string';continue;
      }
      if(ch==='{'||ch==='['){const path=this.path();if(!this.root&&ch!=='{')this.fail();this.consume();this.stack.push({kind:ch==='{'?'object':'array',path,state:ch==='{'?'keyOrEnd':'valueOrEnd',keys:new Set(),index:0});if(this.stack.length>this.maxDepth)this.fail();continue;}
      if(ch==='}'||ch===']'){
        if(!p||p.kind!==(ch==='}'?'object':'array')||!['keyOrEnd','valueOrEnd','commaOrEnd'].includes(p.state))this.fail();this.stack.pop();continue;
      }
      if(ch===':'){if(p?.kind!=='object'||p.state!=='colon')this.fail();p.state='value';continue;}
      if(ch===','){if(!p||p.state!=='commaOrEnd')this.fail();p.state=p.kind==='object'?'key':'value';continue;}
      this.path();this.mode='primitive';this.primitive=ch;
    }
    return output;
  }
  finish(): unknown {
    if(this.closed||this.failed)throw Error('stream-closed');
    if(this.mode!=='normal'||this.stack.length||!this.root)this.fail();
    let value;try{value=JSON.parse(this.raw);require('./validation.cjs').assert('dialogue',value,'invalid-dialogue');if(value.segments.some(s=>!s.text.trim()))this.fail();}catch{this.fail();}
    this.closed=true;return value;
  }
}
class StreamDialogueFilter {
  options: { maxBytes?: number; maxDepth?: number };
  mode: 'detect' | 'plain' | 'json';
  lead: string;
  prefix: DialoguePrefix | null;
  emitted: boolean;
  done: boolean;

  constructor(options: { maxBytes?: number; maxDepth?: number }={}){
    this.options=options;
    this.mode='detect';
    this.lead='';
    this.prefix=null;
    this.emitted=false;
    this.done=false;
  }
  push(chunk: string): string {
    if(typeof chunk!=='string'||!chunk||this.done)return '';
    if(this.mode==='plain'){this.emitted=true;return chunk;}
    if(this.mode==='detect'){
      this.lead+=chunk;
      const trimmed=this.lead.replace(/^\s+/,'');
      if(!trimmed)return '';
      if(trimmed.startsWith('```')){
        const nl=trimmed.indexOf('\n');
        if(nl<0)return '';
        const rest=trimmed.slice(nl+1).replace(/^\s+/,'');
        if(!rest)return '';
        if(rest[0]==='{'){
          this.mode='json';
          this.prefix=new DialoguePrefix(this.options);
          return this._pushJson(rest);
        }
        this.mode='plain';this.emitted=true;return rest;
      }
      if(trimmed[0]==='`'){
        if(trimmed.length<3)return '';
      }
      if(trimmed[0]==='{'){
        this.mode='json';
        this.prefix=new DialoguePrefix(this.options);
        return this._pushJson(trimmed);
      }
      this.mode='plain';this.emitted=true;return this.lead;
    }
    return this._pushJson(chunk);
  }
  _pushJson(chunk: string): string {
    if(!this.prefix||this.done)return '';
    if(this.prefix.root&&!this.prefix.stack.length){this.done=true;return '';}
    try{
      const out=this.prefix.push(chunk);
      if(out)this.emitted=true;
      if(this.prefix.root&&!this.prefix.stack.length)this.done=true;
      return out;
    }catch{
      if(this.prefix.root&&!this.prefix.stack.length){this.done=true;return '';}
      if(!this.emitted){
        const fallback=this.prefix.raw;
        this.prefix=null;this.mode='plain';this.emitted=true;
        return fallback;
      }
      this.done=true;
      return '';
    }
  }
  finish(): null {this.done=true;return null;}
}
module.exports={DialoguePrefix,StreamDialogueFilter};
