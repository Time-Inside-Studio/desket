// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Compile portable MDX and generate an offline reader from the same source.
// Authoring dependencies may live in an isolated --runtime directory.
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'docs/guide');
const runtime=path.resolve(process.argv.find(a=>a.startsWith('--runtime='))?.slice(10)||root);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function dependency(name){return import(pathToFileURL(require.resolve(name,{paths:[runtime,root]})).href);}
async function main(){
  const [{compile},{unified},{default:parse},{default:gfm},{default:frontmatter},{default:rehype},{default:stringify}]=await Promise.all(['@mdx-js/mdx','unified','remark-parse','remark-gfm','remark-frontmatter','remark-rehype','rehype-stringify'].map(dependency));
  const nav=JSON.parse(fs.readFileSync(path.join(folder,'navigation.json'),'utf8'));
  const pages=new Map(nav.pages.map(p=>[p.file,p.id]));let links=0,images=0;const sections=[];
  for(const page of nav.pages){
    const source=fs.readFileSync(path.join(folder,page.file),'utf8');
    if(!/^---\r?\n/.test(source)||!source.includes('sidebar_position:'))throw Error('Missing MDX metadata: '+page.file);
    await compile(source,{remarkPlugins:[gfm,frontmatter]});
    const processor=unified().use(parse).use(gfm).use(frontmatter).use(()=>tree=>{
      tree.children=tree.children.filter(n=>n.type!=='yaml');
      function walk(n){
        if(n.type==='link'||n.type==='image'){
          const url=n.url;
          if(!/^(?:https?:|mailto:|#)/.test(url)){
            const target=path.resolve(folder,decodeURIComponent(url.split('#')[0]));
            if(!target.startsWith(path.join(root,'docs')+path.sep)||!fs.existsSync(target))throw Error('Broken local reference: '+page.file+' -> '+url);
            if(n.type==='image'){images++;if(!n.alt)throw Error('Missing image description: '+url);}
            else{links++;const id=pages.get(path.basename(target));if(id)n.url='#'+id;}
          }
        }
        if(n.children)for(const child of n.children)walk(child);
      }
      walk(tree);
    }).use(rehype).use(stringify);
    const rendered=String(await processor.process(source));
    if(rendered.includes('**'))throw Error('Unrendered emphasis in '+page.file);
    sections.push(`<article id="${escape(page.id)}">${rendered}<p class="back"><a href="#index">返回阅读导航 ↑</a></p></article>`);
  }
  const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; style-src 'unsafe-inline';"><title>示例角色桌宠 · 使用指南</title><style>
  :root{color-scheme:light;--ink:#26392d;--green:#245b3c;--gold:#dfba63}*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}body{margin:0;background:#f5f3ea;color:var(--ink);font:16px/1.85 'Segoe UI','Microsoft YaHei',sans-serif}aside{position:fixed;width:265px;height:100vh;overflow:auto;background:#193828;color:#f3eedc;padding:30px 22px}aside strong{font-size:23px}aside small{display:block;color:#c3cfbc;font-size:12px;margin:8px 0 22px}aside a{display:block;color:#ecebdb;text-decoration:none;padding:6px 10px;border-left:2px solid transparent}aside a:hover,aside a:focus{background:#2a4b38;border-color:var(--gold)}main{margin-left:265px;padding:28px 5vw 80px;max-width:1380px}article{background:#fffef9;border:1px solid #e2dfcf;border-radius:12px;padding:34px 42px;margin:0 0 32px;overflow-wrap:anywhere;box-shadow:0 3px 14px #1e392408}h1{font-size:30px;line-height:1.35;color:#173f29;margin:4px 0 26px;padding-bottom:18px;border-bottom:3px solid var(--gold)}h2{font-size:22px;line-height:1.5;margin:36px 0 14px}h3{font-size:18px}a{color:var(--green);text-underline-offset:3px}img{display:block;max-width:100%;height:auto;border:1px solid #d9dccf;border-radius:8px;margin:20px auto}table{width:100%;border-collapse:collapse;font-size:15px;margin:18px 0}th{text-align:left;background:#edf2e9}th,td{padding:11px 13px;border:1px solid #dce1d5;vertical-align:top}code{font-size:.9em;background:#eef0e6;padding:2px 5px;border-radius:4px}pre{overflow:auto;white-space:pre-wrap;background:#eef0e6;padding:20px;border-radius:8px}pre code{padding:0}li{margin:7px 0}blockquote{margin:20px 0;padding:8px 20px;border-left:4px solid var(--gold);background:#f8f4e6}.back{font-size:14px;margin-top:34px}.reader-tip{font-size:14px;color:#5b6b5e;margin:0 0 20px}
  @media(max-width:800px){aside{position:static;width:auto;height:auto;padding:20px}aside nav{display:flex;flex-wrap:wrap;gap:3px}aside a{font-size:14px;padding:3px 7px}main{margin:0;padding:20px 12px}article{padding:22px 18px}h1{font-size:26px}table{font-size:13px}th,td{padding:8px}}@media print{aside,.reader-tip,.back{display:none}main{margin:0;padding:0;max-width:none}article{border:0;box-shadow:none;padding:0;break-before:page}img{max-height:70vh;object-fit:contain}h1,h2{break-after:avoid}table,img{break-inside:avoid}}
  </style></head><body><aside><strong>示例角色桌宠</strong><small>使用指南 · ${escape(nav.version)}<br>Windows 10 / 11 · 完整便携版</small><nav aria-label="文档目录">${nav.pages.map(p=>`<a href="#${escape(p.id)}">${escape(p.title)}</a>`).join('')}</nav></aside><main><p class="reader-tip">离线阅读 · 点击左侧目录跳转 · Ctrl + F 查找 · 截图可右键在新标签页放大查看</p>${sections.join('\n')}</main></body></html>`;
  fs.writeFileSync(path.join(folder,'index.html'),html);
  const report={ok:true,pages:nav.pages.length,localLinks:links,imageReferences:images,mdxCompiler:'@mdx-js/mdx',output:'docs/guide/index.html'};
  const qa=path.join(root,'qa/docs-mdx-capture');fs.mkdirSync(qa,{recursive:true});fs.writeFileSync(path.join(qa,'mdx-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
