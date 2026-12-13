import {sourceTimestamp} from '../www/frame-clock.js';
import {randomUUID} from 'node:crypto';
import {mediaSlot} from './media-runtime.mjs';
import {verifyOriginal,frameAt} from './media.mjs';
import {privateVoiceReference} from './style-audio.mjs';
import {publicText} from './source-privacy.mjs';
import {filmstrip} from './filmstrip.mjs';
import {scanMotionWindows} from './motion-windows.mjs';
import {describeFrames} from './vision.mjs';

const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
function tables(store){
  if(!store.db)throw Error('当前存储不支持素材观察记录。');
  store.db.exec(`CREATE TABLE IF NOT EXISTS shot_evidence(
    project TEXT NOT NULL, token TEXT PRIMARY KEY, asset TEXT NOT NULL, digest TEXT NOT NULL,
    receipt TEXT NOT NULL, observation TEXT, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS evidence_for_asset ON shot_evidence(project,asset,created DESC)`);
  return store.db;
}
const inProject=(p,id)=>p.assets.find(a=>a.id===id&&['video','image'].includes(a.kind)&&!privateVoiceReference(p,a));
function check(ctx){
  const latest=ctx.store.get(ctx.p.id);
  ctx.signal?.throwIfAborted();
  assert(latest.revision===ctx.p.revision&&ctx.p.settings?.shareFrames&&latest.settings?.shareFrames,'工程版本或画面分享已变化。');
}
const clean=(v,n)=>publicText(String(v??'').replace(/[\u0000-\u001f]/g,' ')).slice(0,n);
function remember(ctx,asset,data){
  check(ctx);
  const {store,p}=ctx,db=tables(store);
  const token=randomUUID();
  db.prepare('INSERT INTO shot_evidence VALUES(?,?,?,?,?,NULL,?)').run(p.id,token,asset.id,asset.sha256,JSON.stringify(data),Date.now());
  db.prepare(`DELETE FROM shot_evidence WHERE project=? AND observation IS NULL AND token NOT IN
    (SELECT token FROM shot_evidence WHERE project=? AND observation IS NULL ORDER BY created DESC LIMIT 160)`).run(p.id,p.id);
  return token;
}
export function listObservations(store,p,query='',assetId){
  if(!p.settings?.shareFrames||!store.db)return [];
  const rows=tables(store).prepare(`SELECT asset, digest, token, observation FROM shot_evidence
    WHERE project=? AND observation IS NOT NULL ORDER BY created DESC LIMIT 1200`).all(p.id);
  const terms=String(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.flatMap(r=>{
    if(assetId&&r.asset!==assetId||inProject(p,r.asset)?.sha256!==r.digest)return [];
    const {subject,action,angle,note,...item}=JSON.parse(r.observation);
    const entry={assetId:r.asset,token:r.token,...item,...p.settings?.shareTranscript!==false&&{subject,action,angle,note}};
    return terms.every(k=>JSON.stringify(entry).toLowerCase().includes(k))?[entry]:[];
  });
}
export async function sourceCompare(ctx){
  check(ctx);
  const {p,a,signal,store}=ctx,{windows}=a,cache=store.paths(p.id).cache;
  assert(Array.isArray(windows)&&windows.length>=1&&windows.length<=4,'请选择 1–4 个原片窗口。');
  const images=[],candidates=[];
  for(const [j,w] of windows.entries()){
    const asset=inProject(p,w?.assetId);
    assert(asset&&/^[0-9a-f]{64}$/.test(asset.sha256),'请指定本工程中有指纹的原画面。');
    const still=asset.kind==='image',fps=asset.frameRate||p.profile.fps;
    const step=still?1:w.step??1,first=w.fromFrame??0;
    const available=still?1:asset.frames||Math.floor(asset.duration*fps+1e-5);
    const count=still?1:w.count??Math.min(9,Math.ceil((available-first)/step));
    assert(Number.isSafeInteger(first)&&first>=0&&Number.isInteger(step)&&step>=1&&step<=1200&&
      Number.isInteger(count)&&count>0&&count<=16&&first+(count-1)*step<available,'请检查原片起始帧、步长和取样数量。');
    const frames=Array.from({length:count},(_,i)=>first+i*step);
    const seconds=frames.map(f=>f/fps);
    const generation=await verifyOriginal(asset,signal);
    const {bytes,...meta}=await mediaSlot(()=>filmstrip(asset.path,{cache,signal,seconds:sourceTimestamp(asset,seconds[0]),fps,frames,step,
      width:asset.width,height:asset.height,still}),signal);
    const row={assetId:asset.id,sourceFps:fps,frames,step,seconds,continuous:step===1&&!still,...meta};
    if(a.detect&&process.platform==='darwin'){
      try{
        const {objects,people,comparison}=await describeFrames({frameAt},asset,seconds.at(-1),seconds.length>1?seconds[0]:null,
          {cache,signal,shareText:false});
        row.vision={objects,people,change:comparison?.strongestCell,
          hint:'末帧本机候选，人物框以左上为原点。须结合画面核实，不据此认定身份或动作。'};
      }catch{signal?.throwIfAborted();row.vision={available:false};}
    }
    assert(generation===await verifyOriginal(asset,signal),'检查中原片已变化，请重新对照。');
    row.token=remember(ctx,asset,row);
    candidates.push(row);
    images.push({role:'候选 '+(j+1)+' · '+asset.id+' · 左上起依次为源帧 '+frames.join('、'),frame:first,bytes,
      inspected:seconds.map((t,i)=>({source:'asset',assetId:asset.id,assetHash:asset.sha256,seconds:t,kind:asset.kind,
        sheetSha256:meta.sha256,sha256:meta.sha256,tile:i,sourceFrame:frames[i]}))});
  }
  return {data:{candidates,notice:'源帧号按原片帧率，变帧率以解码画面核实。步长大于 1 的图只证明所示时刻。用 footage.note 标出可用区间与实际动作。'},images};
}
export async function sourceNote(ctx){
  check(ctx);
  const {store,p,a}=ctx,db=tables(store);
  const row=db.prepare('SELECT * FROM shot_evidence WHERE project=? AND token=?').get(p.id,a.token||'');
  assert(row&&inProject(p,row.asset)?.sha256===row.digest,'没有本工程原片对应的观察凭据，请先对照候选。');
  const {frames,sourceFps,sha256,step}=JSON.parse(row.receipt);
  const {fromFrame=frames[0],toFrame=frames.at(-1)+1,actionFrame}=a;
  assert(frames.includes(actionFrame)&&frames.includes(fromFrame)&&frames.includes(toFrame-1)&&
    actionFrame>=fromFrame&&actionFrame<toFrame,'动作帧和区间两端必须在实际查看过的原片帧内。');
  assert(['subject','action','angle'].every(k=>typeof a[k]==='string'&&a[k].trim()),'请描述可见主体、动作和景别或机位。');
  const item={fromFrame,toFrame,actionFrame,sourceFps,seconds:actionFrame/sourceFps,sheetSha256:sha256,
    subject:clean(a.subject,90),action:clean(a.action,180),angle:clean(a.angle,60),note:clean(a.note,240),sampleStep:step,
    origin:'codex',confidence:['high','medium','low'].includes(a.confidence)?a.confidence:'medium'};
  await verifyOriginal(inProject(p,row.asset),ctx.signal);
  check(ctx);
  db.prepare('UPDATE shot_evidence SET observation=?,created=? WHERE project=? AND token=?').run(JSON.stringify(item),Date.now(),p.id,row.token);
  return {data:{recorded:true,assetId:row.asset,actionFrame,token:row.token}};
}
export async function browseObservations(ctx){
  check(ctx);
  const {store,p,a,signal}=ctx,items=listObservations(store,p,a.query,a.assetId),offset=a.offset??0;
  assert(Number.isSafeInteger(offset)&&offset>=0,'分页起点无效。');
  const data={observations:items.slice(offset,offset+30),total:items.length,...(offset+30<items.length&&{nextOffset:offset+30})};
  if(a.scan){
    const asset=inProject(p,a.assetId);
    assert(asset?.kind==='video','请指定一条视频进行运动扫描。');
    const generation=await verifyOriginal(asset,signal);
    const s=await scanMotionWindows(asset,{signal,cache:store.paths(p.id).cache});
    assert(generation===await verifyOriginal(asset,signal),'扫描中原片已变化，请重试。');
    check(ctx);
    const fps=asset.frameRate||p.profile.fps;
    data.candidates=s.candidates.slice(0,24).map(({fromSeconds,toSeconds,activeFraction,sourceStart,sourceEnd})=>({
      fromSeconds,toSeconds,sourceStart,sourceEnd,activeFraction,
      inspect:{assetId:asset.id,fromFrame:Math.floor(fromSeconds*fps),count:Math.min(12,Math.max(1,Math.floor((toSeconds-fromSeconds)*fps)+1)),
        step:Math.max(1,Math.floor((toSeconds-fromSeconds)*fps/11))}
    }));
    data.scanNotice='运动候选尚无语义，请比较真实片段后再决定用途。';
  }
  return {data};
}
