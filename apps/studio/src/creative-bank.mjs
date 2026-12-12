// All durable definitions are data. A stamp on an expanded clip is provenance,
// never a live reference. Moving, updating or hiding a kit can't change a film.
import {randomUUID} from 'node:crypto';
import {publicText} from './source-privacy.mjs';
import {validateArtwork,captureArt,compileArtwork,templateSlots} from './kit-compile.mjs';
import {checkedPin,checkProfile,digest,dimensions,exampleChanges,fields,isRecord,isString,keyOk,kitKinds,
  requireKit as ok,stampOk,styleCapture,styleSeed} from './kit-style.mjs';
import {bindMedia,captureMedia,mediaSource,reuseMedia,validateMedia} from './kit-media.mjs';

const format='video-studio/creative-1';
const types=Object.keys(kitKinds);
const match=(r,a)=>r.id===a.id&&r.version===a.version&&r.sha256===a.sha256;
const stamp=({spec,...ref})=>ref;
const full=x=>JSON.parse(x.payload);
const safeValue=(v,level=0)=>{
  ok(level<16,'模板数据嵌套过深。');
  if(typeof v==='string'){
    ok(isString(v,8192)&&!/(?:file|javascript|data|vbscript):(?:\/\/|[^ \n])|(?:^|\s)\/(?:Users|private|var|tmp|Volumes|home)\/|\b(?:Authorization|cookie|access_token|api_key|password)\s*[:=]/i.test(v)&&
      publicText(v)===v,'请移除本地路径、临时链接或凭据。');
  }else if(v&&typeof v==='object'){
    for(const [k,value] of Object.entries(v)){
      ok(!['__proto__','constructor','prototype','script','code','jsx','html','src','file'].includes(k),'库文件不支持脚本或外部文件。');
      safeValue(value,level+1);
    }
  }else ok(v===null||typeof v==='boolean'||Number.isFinite(v),'库文件含无效数据。');
};
export function validateKit(pin){
  ok(isRecord(pin)&&stampOk(stamp(pin))&&isRecord(pin.spec)&&Buffer.byteLength(JSON.stringify(pin))<=262144,
    '请选择有效的类型和名称，单条定义不能超过 256 KB。');
  safeValue(pin);
  ok(digest(pin.spec)===pin.sha256,'库文件的内容指纹不符。');
  try{
    if(pin.kind==='style')checkProfile(pin.spec);
    else if(pin.kind==='media')validateMedia(pin.spec);
    else validateArtwork(pin.kind,pin.spec);
  }catch(error){throw Object.assign(error,{status:422});}
  return pin;
}
function makePin(kind,name,spec,id=randomUUID(),version=1){
  ok(isRecord(spec)&&typeof name==='string','请提供名称和完整的库定义。');
  return validateKit({id,version,kind,name:name.trim(),sha256:digest(spec),spec});
}
export function draftPin(kind,spec){return makePin(kind,'试用',spec,'preview');}

function tables(store){
  const {db}=store;
  db.exec(`CREATE TABLE IF NOT EXISTS creative_versions(
    id TEXT,version INTEGER,kind TEXT,name TEXT,digest TEXT,payload TEXT,owner TEXT,archived INTEGER,created INTEGER,
    PRIMARY KEY(id,version));
    CREATE INDEX IF NOT EXISTS creative_catalog ON creative_versions(owner,kind,archived,created);
    CREATE TABLE IF NOT EXISTS creative_defaults(style TEXT PRIMARY KEY,id TEXT,version INTEGER);
    CREATE TABLE IF NOT EXISTS creative_sources(id TEXT,version INTEGER,project TEXT,items TEXT,PRIMARY KEY(id,version));`);
  return db;
}
function transaction(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result;}
  catch(e){db.exec('ROLLBACK');throw e;}
}
const conflict=()=>{throw Object.assign(Error('工程或库已有新版本，请刷新后重试。'),{status:409});};
function current(store,p){
  if(store.get(p.id).revision!==p.revision)conflict();
}
const visible=(p,row,agent)=>!!row&&(!row.owner||row.owner===p.id)&&
  (!agent||!row.archived&&p.settings?.shareTranscript!==false&&
    !(row.kind==='media'&&p.settings?.sourceScope==='project')&&
    // A subsequent personal revision must not leak through discovery, even
    // when an agent requests history or knows another revision's handle.
    (row.kind!=='style'||row.id===p.creativeProfile?.id&&row.version===p.creativeProfile.version&&
      row.digest===p.creativeProfile.sha256));
function read(db,p,ref,agent=false,history=false){
  ok(keyOk(ref?.id)&&Number.isSafeInteger(ref.version)&&ref.version>0,'请选择一个明确的库版本。');
  const row=db.prepare('SELECT * FROM creative_versions WHERE id=? AND version=?').get(ref.id,ref.version);
  ok(visible(p,row,agent)&&(history||!row.archived),'本工程没有这个可用的库版本。');
  const pin=validateKit(full(row));
  if(!match(pin,ref))conflict();
  return {row,pin};
}
function insert(db,pin,owner){
  const {id,version,kind,name,sha256}=pin;
  db.prepare('INSERT INTO creative_versions VALUES(?,?,?,?,?,?,?,0,?)')
    .run(id,version,kind,name,sha256,JSON.stringify(pin),owner,Date.now());
}
function changes(store,p,a){
  const rev=a.fromRevision??p.revision-1;
  ok(Number.isSafeInteger(rev)&&rev>0&&rev<p.revision,'请选择改动前的工程版本。');
  return exampleChanges(store.revision(p.id,rev),p);
}

function capture(store,p,a){
  if(a.kind==='media')return captureMedia(p,a.ids);
  if(a.kind==='style')return styleCapture(store,p,a);
  return captureArt(p,a);
}
function save(store,p,a,agent=false){
  const db=tables(store);
  return transaction(db,()=>{
    current(store,p);
    ok(types.includes(a.kind)&&(!agent||['template','effect'].includes(a.kind)&&p.settings?.shareTranscript!==false),
      '后台只能在当前工程内保存图文模板或效果草稿。');
    const spec=agent||!a.spec||a.kind==='media'?capture(store,p,a):a.spec;
    let last,owner=agent?p.id:'';
    if(a.previous){
      const prev=read(db,p,a.previous,agent);
      last=prev.pin;owner=prev.row.owner;
      ok(last.kind===a.kind&&(!agent||owner===p.id),'请从同类草稿或库条目另存。');
      if(db.prepare('SELECT max(version) AS v FROM creative_versions WHERE id=?').get(last.id).v!==last.version)conflict();
    }
    const pin=makePin(a.kind,a.name,spec,last?.id,(last?.version??0)+1);
    if(pin.kind==='style'){
      checkedPin(pin,p.style);
      for(const ref of pin.spec.preferred||[]){
        const link=read(db,p,ref);
        ok(!link.row.owner&&link.pin.kind===ref.kind,'关联的预设须先存入个人库。');
      }
    }
    if(last&&pin.sha256===last.sha256&&pin.name===last.name)return last;
    if(!last){
      const prior=db.prepare(`SELECT payload FROM creative_versions WHERE owner=? AND kind=? AND name=? AND digest=?
        AND archived=0 ORDER BY created DESC LIMIT 1`).get(owner,pin.kind,pin.name,pin.sha256);
      if(prior){
        const known=full(prior);
        if(pin.kind==='media')bindMedia(db,p,known);
        return known;
      }
    }
    insert(db,pin,owner);
    if(pin.kind==='media')bindMedia(db,p,pin);
    return pin;
  });
}
function importFile(store,p,pack){
  ok(fields(pack,['format','item'])&&pack.format===format,'请选择 Video Studio 库文件。');
  const db=tables(store),pin=validateKit(pack.item);
  return transaction(db,()=>{
    current(store,p);
    const prior=db.prepare('SELECT * FROM creative_versions WHERE id=? ORDER BY version DESC').all(pin.id);
    const same=prior.find(r=>r.version===pin.version);
    if(same&&!same.owner&&same.digest===pin.sha256&&same.name===pin.name&&same.kind===pin.kind)return full(same);
    // Imported data cannot move an existing family's head, including drafts.
    const local=prior.length?makePin(pin.kind,pin.name,pin.spec):pin;
    insert(db,local,'');
    return local;
  });
}

function brief(db,pin,row,detail,defaults){
  const {kind,spec}=pin;
  const item={...stamp(pin),created:row.created,draft:!!row.owner,archived:!!row.archived};
  if(kind==='media'){
    item.count=spec.items.length;
    item.linked=!!mediaSource(db,pin);
    if(detail)item.items=spec.items;
  }else if(kind==='template'){
    Object.assign(item,{duration:spec.duration,cue:spec.cue,fps:spec.stage.fps,count:spec.layers.length});
    if(detail)item.slots=templateSlots(spec);
  }else if(kind==='effect')item.channel=spec.channel;
  else {
    item.base=spec.base.id;
    item.default=defaults.some(d=>d.id===pin.id&&d.version===pin.version);
    if(detail)item.rules=spec.rules;
  }
  return item;
}
function browse(store,p,a,agent){
  const db=tables(store);
  if(a.kind!=null)ok(types.includes(a.kind),'库分类无效。');
  const terms=String(a.query??'').slice(0,120).toLowerCase().split(/\s+/).filter(Boolean);
  const offset=a.offset??0,count=a.count??(agent?15:60);
  ok(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(count)&&count>=1&&count<=(agent?25:100),'分页范围无效。');
  const seen=new Set(),items=[];
  const defaults=db.prepare('SELECT * FROM creative_defaults').all();
  let total=0;
  for(const row of db.prepare(`SELECT * FROM creative_versions WHERE (owner='' OR owner=?)
      AND (? IS NULL OR kind=?) ORDER BY created DESC,rowid DESC`).iterate(p.id,a.kind??null,a.kind??null)){
    if(!visible(p,row,agent)||row.archived&&!a.history||seen.has(row.id)&&!a.history)continue;
    seen.add(row.id);
    if(a.id&&row.id!==a.id)continue;
    const pin=full(row);
    if(!terms.every(q=>(pin.name+' '+row.payload).toLowerCase().includes(q)))continue;
    if(total++<offset||items.length>=count)continue;
    items.push(brief(db,pin,row,false,defaults));
  }
  return {items,offset,total,...offset+items.length<total&&{nextOffset:offset+items.length}};
}
export function librarySearch(store,p,a={},agent=true){
  if(agent&&p.settings?.shareTranscript===false)return {items:[],total:0,private:true};
  if(a.ref){
    const db=tables(store),{pin,row}=read(db,p,a.ref,agent,!agent);
    const card=brief(db,pin,row,true,db.prepare('SELECT * FROM creative_defaults').all());
    if(!agent)return {card,spec:pin.spec};
    if(pin.kind==='media'){
      const start=a.offset??0;
      ok(Number.isSafeInteger(start)&&start>=0,'素材集页码无效。');
      const all=card.items;card.items=all.slice(start,start+20);
      if(start+20<all.length)card.nextOffset=start+20;
    }
    return {card};
  }
  return browse(store,p,a,agent);
}
export function libraryPlan(store,p,a,agent=true){
  const {pin}=read(tables(store),p,a.ref,agent);
  ok(['template','effect'].includes(pin.kind),'请选择可直接剪入时间线的模板或效果。');
  return compileArtwork(p,pin,a);
}
export async function libraryReuse(store,p,a,signal,agent=true){
  const db=tables(store),{pin}=read(db,p,a.ref,agent);
  ok(pin.kind==='media','请选择素材集。');
  const prior=mediaSource(db,pin);
  return reuseMedia(store,p,pin,a.hashes,signal,()=>{
    read(db,p,a.ref,agent);
    if(mediaSource(db,pin)?.project!==prior?.project)conflict();
  });
}
export function libraryDraft(store,p,a){return stamp(save(store,p,a,true));}
export function libraryUser(store,p,a){
  const db=tables(store);
  current(store,p);
  if(a.part==='list')return {...librarySearch(store,p,a,false),seed:styleSeed(p.style),dimensions};
  if(a.part==='changes')return changes(store,p,a);
  if(a.part==='capture'){
    const spec=capture(store,p,a);
    draftPin(a.kind,spec);
    return {spec,slots:a.kind==='template'?templateSlots(spec):[]};
  }
  if(a.part==='save')return {item:stamp(save(store,p,a))};
  if(a.part==='import')return {item:stamp(importFile(store,p,a.pack))};
  if(a.part==='clear-default'){
    db.prepare('DELETE FROM creative_defaults WHERE style=?').run(p.style.id);
    return {ok:true};
  }
  if(a.part==='style'&&!a.ref)return store.configure(p.id,p.revision,{creativeProfile:null});
  const {pin,row}=read(db,p,a.ref,false,['archive','export'].includes(a.part));
  if(a.part==='export')return {format,item:pin};
  if(a.part==='style')return store.configure(p.id,p.revision,{creativeProfile:checkedPin(pin,p.style)});
  if(a.part==='bind'){
    ok(pin.kind==='media','请选择素材集。');
    bindMedia(db,p,pin);return {ok:true};
  }
  if(a.part==='default'){
    ok(!row.owner,'请先保存到个人库。');
    checkedPin(pin,p.style);
    db.prepare('INSERT OR REPLACE INTO creative_defaults VALUES(?,?,?)').run(p.style.id,pin.id,pin.version);
    return {ok:true};
  }
  if(a.part==='publish'){
    ok(row.owner===p.id,'仅可将本工程的草稿存入个人库。');
    db.prepare("UPDATE creative_versions SET owner='' WHERE id=? AND version=?").run(pin.id,pin.version);
    return {ok:true};
  }
  if(a.part==='archive'){
    return transaction(db,()=>{
      const status=a.restore===true?0:1;
      db.prepare('UPDATE creative_versions SET archived=? WHERE id=? AND version=?').run(status,pin.id,pin.version);
      if(status)db.prepare('DELETE FROM creative_defaults WHERE id=? AND version=?').run(pin.id,pin.version);
      return {ok:true};
    });
  }
  throw Object.assign(Error('未知资源库操作。'),{status:422});
}
