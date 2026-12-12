import {youtubeId} from './robot-sources.mjs';

// Parse a bounded static document only. No page scripts, external entities, cookies or
// arbitrary iframe requests. Each result still goes through the public downloader.
const entities={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
const decode=s=>String(s??'').replace(/&(#(?:x[\da-f]+|\d+)|amp|quot|apos|lt|gt|nbsp);/gi,(_,v)=>{
  if(!v.startsWith('#'))return entities[v.toLowerCase()];
  const code=/^#x/i.test(v)?parseInt(v.slice(2),16):Number(v.slice(1));
  return code>0&&code<=0x10ffff?String.fromCodePoint(code):' ';
});
const text=s=>typeof s==='string'?decode(s.slice(0,5000).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim().slice(0,600):'';
const list=v=>Array.isArray(v)?v:[v];
const fileKind=file=>{
  const ext=new URL(file).pathname.split('.').pop().toLowerCase();
  if(/^(mp4|m4v|ogv|mov|webm|mpeg|mpg)$/.test(ext))return 'video';
  if(/^(jpg|jpeg|gif|png|webp|avif)$/.test(ext))return 'image';
  if(/^(mp3|wav|m4a|ogg|flac|aac)$/.test(ext))return 'audio';
};
export function webUrl(raw,base) {
  if(typeof raw!=='string'||raw.length>4096||!raw.trim()||/^[#?]/.test(raw.trim()))return;
  try{
    const u=new URL(raw.trim(),base);
    if(u.protocol!=='https:'||u.password||u.username||u.port)return;
    u.hash='';
    return u.href;
  }catch{}
}
function attrs(tag){
  const result=Object.create(null);
  for(const m of tag.matchAll(/([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g))result[m[1].toLowerCase()]=decode(m[2]??m[3]??m[4]);
  return result;
}
function srcSet(raw) {
  return String(raw||'').slice(0,16384).split(',').map(x=>x.trim().split(/\s+/)).filter(a=>a[0])
    .sort((a,b)=>(parseFloat(b[1])||1)-(parseFloat(a[1])||1))[0]?.[0];
}

export function pageCandidates(input,html,{kind='any',limit=24,baseUrl}={}){
  const page=webUrl(input);
  if(!page||typeof html!=='string')return [];
  const host=new URL(page).hostname,base=webUrl(baseUrl)||page;
  const records=[],meta=new Map(),json=[],urls=new Set();
  let medium='',root=base;
  function add(raw,type,details={},score=0){
    if(records.length>=256)return;
    let file=webUrl(raw,root);
    if(!file||file===page)return;
    const id=youtubeId(file);
    const suffix=fileKind(file);
    const inferred=id?'video':suffix||type;
    if(!inferred||kind!=='any'&&kind!==inferred||type&&type!==inferred)return;
    if(!id&&/\.(?:html?|php|aspx?|js|css|svg|m3u8|mpd|pdf|zip|xml)$/i.test(new URL(file).pathname))return;
    if(id)file='https://www.youtube.com/watch?v='+id;
    records.push({file,type:inferred,details,score,id});
  }
  const doc=html.slice(0,3*1024*1024).replace(/<!--[\s\S]*?-->/g,' ')
    .replace(/<(script|style)\b([^>]{0,8192})>([\s\S]*?)<\/\1\s*>/gi,(_,type,props,body)=>{
      if(body.length<512000&&json.length<32&&/application\/ld\+json/i.test(props)){
        try{json.push(JSON.parse(body));}catch{}
      }
      return ' ';
    });
  const title=text(doc.match(/<title[^>]*>([^<]{0,2000})/i)?.[1]);
  for(const m of doc.matchAll(/<(\/?video|\/?audio|source|img|iframe|a|meta|base|link)\b([^<>]{0,16384})>/gi)){
    const name=m[1].toLowerCase(),a=attrs(m[2]);
    if(name==='base'){root=webUrl(a.href,base)||root;continue;}
    if(name==='meta'){
      const key=(a.property||a.name||a.itemprop||'').toLowerCase();
      if(!a.content||!key)continue;
      if(!meta.has(key)&&meta.size<300)meta.set(key,text(a.content));
      const media=key.match(/^og:(image|video|audio)(?::(?:url|secure_url))?$/);
      if(media)add(a.content,media[1],{},6);
      if(key==='twitter:player:stream')add(a.content,'video',{},6);
      if(key==='twitter:image')add(a.content,'image',{},4);
      if(key==='contenturl')add(a.content,null,{},6);
    }else if(name==='video'||name==='audio'){
      medium=name;
      add(a.src||a['data-src'],medium,{name:a.title||a['aria-label']},9);
      if(name==='video')add(a.poster,'image',{name:'封面静帧'},1);
    }else if(name.startsWith('/'))medium='';
    else if(name==='source'){
      const type=medium||/^(video|image|audio)\//i.exec(a.type)?.[1]?.toLowerCase();
      add(a.src||a['data-src']||srcSet(a.srcset),type,{},8);
    }else if(name==='iframe'){
      const frame=webUrl(a.src||a['data-src'],root);
      if(frame&&youtubeId(frame))add(frame,'video',{name:a.title},5);
    }else if(name==='a'){
      const file=webUrl(a.href,root);
      if(file&&(fileKind(file)||youtubeId(file)))add(file,null,{name:a.title},3);
    }else if(name==='img'){
      if([a.width,a.height].some(x=>Number(x)>0&&Number(x)<120))continue;
      add(srcSet(a.srcset||a['data-srcset'])||a['data-src']||a.src,'image',{name:a.alt||a.title},2);
    }else if(name==='link'&&a.rel==='preload'&&['image','video','audio'].includes(a.as))add(a.href,a.as,{},4);
  }
  let nodes=0;
  function walk(o,depth=0){
    if(!o||typeof o!=='object'||depth>12||++nodes>1800)return;
    for(const key of list(o['@type'])){
      const type=String(key||'').match(/(?:^|\/)(Image|Video|Audio)Object$/i)?.[1]?.toLowerCase();
      if(!type)continue;
      for(const raw of list(o.contentUrl||o.url))add(raw,type,o,10);
      const embed=webUrl(o.embedUrl,root);
      if(embed&&youtubeId(embed))add(embed,'video',o,7);
    }
    for(const value of Object.values(o))walk(value,depth+1);
  }
  walk(json);
  return records.sort((a,b)=>b.score-a.score).filter(r=>!urls.has(r.file)&&urls.add(r.file)).slice(0,limit)
    .map(({file,type,details:d,id})=>{
      const licenseUrl=webUrl(d.license,root);
      return {provider:id?'YouTube':host,kind:type,url:id?file:page,downloadUrl:file,
        ...(id&&{youtubeId:id,discoveredAt:page}),
        title:text(d.name)||meta.get('og:title')||title||host,
        statement:text(d.description)||meta.get('og:description')||meta.get('description')||'',
        date:text(d.uploadDate)||text(d.datePublished)||meta.get('article:published_time')||'',
        credit:text(d.creditText)||text(d.creator?.name)||text(d.author?.name)||meta.get('og:site_name')||host,
        license:licenseUrl?'见媒体许可链接':'使用范围待核',licenseUrl:licenseUrl||'',evidenceLevel:'page-media'};
    });
}

export async function webCandidates(urls,{kind='any',readHtml,channelSearch,signal,onDiagnostic}){
  if(!Array.isArray(urls)||urls.length<1||urls.length>4)throw Error('每次可查找 1–4 个公开来源。');
  const inputs=[...new Set(urls.map(v=>webUrl(v)))];
  if(inputs.some(v=>!v))throw Error('请输入公开 HTTPS 网页或媒体地址。');
  const groups=await Promise.allSettled(inputs.map(async url=>{
    signal?.throwIfAborted();
    if(youtubeId(url))return ['any','video'].includes(kind)?channelSearch(url,{signal}):[];
    const type=fileKind(url),u=new URL(url);
    if(type)return kind!=='any'&&type!==kind?[]:[{kind:type,provider:u.hostname,url,downloadUrl:url,
      title:text(u.pathname.split('/').at(-1))||u.hostname,credit:u.hostname,license:'使用范围待核',statement:'',evidenceLevel:'direct-media'}];
    const page=await readHtml(url,signal);
    if(typeof page==='object'&&page.kind)return kind!=='any'&&page.kind!==kind?[]:[{kind:page.kind,provider:u.hostname,url,downloadUrl:url,
      title:u.hostname,credit:u.hostname,license:'使用范围待核',statement:'',evidenceLevel:'direct-media'}];
    return pageCandidates(url,typeof page==='string'?page:page.html,{kind,baseUrl:page?.url});
  }));
  signal?.throwIfAborted();
  const matches=[],seen=new Set();
  for(const [i,result] of groups.entries())if(result.status==='rejected')onDiagnostic?.({provider:new URL(inputs[i]).hostname,kind,message:result.reason?.message});
  if(groups.every(g=>g.status==='rejected'))throw groups[0].reason;
  for(let index=0;index<24&&matches.length<24;index++)for(const group of groups){
    const row=group.value?.[index];
    if(row&&!seen.has(row.downloadUrl)){seen.add(row.downloadUrl);matches.push(row);}
  }
  return matches.slice(0,24);
}

// Index metadata alone is not enough to select a file. Prefer an actual derivative
// with a size and a public download, and never register a private item or a poster.
export async function archiveVideos(term,{readJson,signal}){
  const query=term.replace(/[^\p{L}\p{N} -]+/gu,' ').trim();
  if(!query)return [];
  const timeout=AbortSignal.timeout(6500),deadline=signal?AbortSignal.any([signal,timeout]):timeout;
  const index=new URL('https://archive.org/advancedsearch.php');
  index.search=new URLSearchParams({q:`(title:("${query}") OR subject:("${query}")) AND mediatype:movies AND format:("MPEG4" OR "h.264" OR "WebM")`,
    'fl[]':'identifier',rows:'3',output:'json'});
  const result=await readJson(index,deadline);
  const docs=(result?.response?.docs||[]).slice(0,3);
  const rows=await Promise.allSettled(docs.map(async({identifier:id})=>{
    if(!/^[a-z0-9][a-z0-9_.-]{0,149}$/i.test(id))return;
    const entry=await readJson('https://archive.org/metadata/'+id,deadline);
    const m=entry.metadata;
    if(!m||m.identifier!==id||m.mediatype!=='movies'||m['access-restricted-item']==='true'||m['access-restricted-item']===true||m.is_dark||entry.is_dark)return;
    const files=(entry.files||[]).filter(f=>!f.private&&f.size>0&&f.size<=256*1024*1024&&
      typeof f.name==='string'&&!/[/\\\u0000-\u001f]/.test(f.name)&&/\.(mp4|webm|mov|ogv)$/i.test(f.name))
      .sort((a,b)=>Math.abs(1080-(Number(a.height)||0))-Math.abs(1080-(Number(b.height)||0)));
    if(!files.length)return;
    const key=f=>String(f.original||f.name).replace(/\.[a-z0-9]+$/i,'');
    const [downloadUrl,...alternateUrls]=files.filter(f=>key(f)===key(files[0])).slice(0,3).map(f=>'https://archive.org/download/'+id+'/'+encodeURIComponent(f.name));
    const licenseUrl=webUrl(list(m.licenseurl)[0]);
    return {kind:'video',provider:'Internet Archive',title:text(list(m.title)[0])||id,
      downloadUrl,alternateUrls,url:'https://archive.org/details/'+id,
      license:licenseUrl?'见条目许可链接':text(list(m.rights)[0])||'使用范围待核',
      licenseUrl:licenseUrl||'',statement:text(list(m.description)[0]),date:text(m.date),
      credit:text(list(m.creator)[0])||'Internet Archive',evidenceLevel:'catalog-description'};
  }));
  signal?.throwIfAborted();
  if(rows.length&&rows.every(r=>r.status==='rejected'))throw rows[0].reason;
  return rows.flatMap(r=>r.value?[r.value]:[]);
}
