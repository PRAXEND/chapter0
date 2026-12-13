import {urlForModel,publicText} from './source-privacy.mjs';
import {privateVoiceReference} from './style-audio.mjs';
import {fields,requireKit as check,isString} from './kit-style.mjs';

const bylines=['title','credit','author','license','rights'];
const links=['url','sourceUrl','licenseUrl'];
const cleanName=(s,n)=>isString(s,n)&&!!s.trim()&&!/[\x00-\x1f]/.test(s);
const allowed=(p,a)=>a&&!privateVoiceReference(p,a)&&!p.assets.some(other=>other.sha256===a.sha256&&privateVoiceReference(p,other));
const usable=(p,hash)=>p.assets.find(a=>a.sha256===hash&&allowed(p,a));
export function captureMedia(p,ids){
  check(Array.isArray(ids)&&ids.length&&ids.length<=250&&new Set(ids).size===ids.length,'请选择 1–250 份不重复的素材。');
  const entries=new Map();
  for(const id of ids){
    const a=p.assets.find(a=>a.id===id);
    check(allowed(p,a),'不能保存专用音色参考或无效素材。');
    const {folder='',tags=[]}=p.timeline.catalog?.find(v=>v.id===id)||{};
    const item={sha256:a.sha256,name:publicText(a.name).slice(0,250),kind:a.kind,folder,tags};
    for(const key of bylines)if(typeof a.source?.[key]==='string')item[key]=publicText(a.source[key]).slice(0,500);
    for(const key of links){
      const url=urlForModel(a.source?.[key]);
      if(url&&url.length<=2048)item[key]=url;
    }
    entries.set(a.sha256,item);
  }
  return {items:[...entries.values()]};
}
export function validateMedia(spec){
  check(fields(spec,['items'])&&Array.isArray(spec.items)&&spec.items.length&&spec.items.length<=250&&
    new Set(spec.items.map(item=>item?.sha256)).size===spec.items.length,'请检查素材集数量或重复条目。');
  for(const m of spec.items){
    check(fields(m,['sha256','name','kind','tags','folder',...bylines,...links])&&
      typeof m.sha256==='string'&&/^[a-f0-9]{64}$/.test(m.sha256)&&cleanName(m.name,250)&&
      ['video','image','audio'].includes(m.kind)&&(m.folder===''||cleanName(m.folder,48))&&
      Array.isArray(m.tags)&&m.tags.length<=16&&m.tags.every(s=>cleanName(s,30))&&new Set(m.tags).size===m.tags.length&&
      bylines.every(k=>m[k]===undefined||isString(m[k],500))&&
      links.every(k=>m[k]===undefined||isString(m[k],2048)&&urlForModel(m[k])===m[k]),
      '素材索引、指纹或署名链接无效。');
  }
}

// This link is never serialized into a portable kit. Importing a manifest
// cannot discover files in other projects, even with a known SHA.
export function bindMedia(db,p,pin){
  const local=pin.spec.items.map(m=>{
    const a=usable(p,m.sha256);
    check(a&&a.kind===m.kind,'当前工程缺少对应原件。请先导入相同内容，再按指纹关联。');
    return {id:a.id,sha256:a.sha256};
  });
  db.prepare('INSERT OR REPLACE INTO creative_sources VALUES(?,?,?,?)')
    .run(pin.id,pin.version,p.id,JSON.stringify(local));
}
export function mediaSource(db,pin){
  return db.prepare('SELECT project,items FROM creative_sources WHERE id=? AND version=?').get(pin.id,pin.version);
}
export async function reuseMedia(store,p,pin,hashes,signal,guard){
  const row=mediaSource(store.db,pin);
  check(row,'素材集尚未关联本地原件。');
  const from=row.project,src=store.get(from),refs=JSON.parse(row.items);
  const request=hashes??pin.spec.items.map(m=>m.sha256);
  check(Array.isArray(request)&&request.length&&request.length<=250&&new Set(request).size===request.length,
    '请选择素材集中不重复的文件。');
  const items=request.map(hash=>{
    const entry=pin.spec.items.find(m=>m.sha256===hash),ref=refs.find(m=>m.sha256===hash);
    const asset=src.assets.find(a=>a.id===ref?.id);
    check(entry&&ref&&allowed(src,asset)&&asset.sha256===hash&&asset.kind===entry.kind&&
      !p.assets.some(a=>a.sha256===hash&&privateVoiceReference(p,a)),'该原件不在素材集内、已失效或已设为专用参考。');
    return ref;
  });
  if(from===p.id)return p;
  const catalogs=new Map(pin.spec.items.map(m=>[m.sha256,{folder:m.folder,tags:m.tags,favorite:false}]));
  return store.reuseAssets(p.id,{from,baseRevision:p.revision,sourceRevision:src.revision,items},signal,{catalogs,guard});
}
