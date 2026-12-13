import {checkedPin,profileDefault,pinProfile,defaultCaption,stampOk} from './kit-style.mjs';
import {validateFollow} from '../www/motion-anchor.js';
import {route as checkRoute} from '../www/mix-routing.js';
import {validateType} from '../www/type-design.js';
import {clockRate} from '../www/frame-clock.js';
import {sequenceEditor} from './sequence-source.mjs';
import {projectCard,forkData,describeRevision,portableData} from './project-versions.mjs';
import {readRecording} from './recorded-wave.mjs';
import {verifiedAngles} from '../www/angles.js';
import {parseCube,digest,readCube} from './color-grade.mjs';
import {laneFor,isLocked,soundEffect} from '../www/tracks.js';
import {structureOps,changeLayout,linkedMoves,checkLayout,reconcileGroups,protectTracks} from './track-edit.mjs';
import {intentHash,validRequestId} from './request-key.mjs';
import {validateAdjustments} from '../www/adjustments.js';
import {selectedStyle} from './style-catalog.mjs';
import {publicationFields,portraitLayout,portraitTitleProblem} from './presentation.mjs';
import {requestedDurationRange,validateDuration} from './duration.mjs';
import {validatePictureEffects} from './news-effects.mjs';
import {timelineCommands,validateSampleWindow} from './clip-edit.mjs';
import {createEditHistory} from './edit-history.mjs';
import {isDeepStrictEqual} from 'node:util';
import {syncMotionSounds} from './motion-sound-binding.mjs';
import {validateSoundDesign} from './style-sounds.mjs';
import {privateVoiceReference,henryV8,audioSelection} from './style-audio.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import { createReadStream, mkdirSync, linkSync, readFileSync, lstatSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { copyFile, link, mkdir, readFile, realpath, stat, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {validateMask,validateTimeMap,timeKeys} from '../www/clip-automation.js';
import {validFraming} from './framing.mjs';
import {polygonPath} from './polygon.mjs';
import {contentStage} from '../www/motion-clock.js';
import {validateMotionClip,sizeMotionClip} from './motion-components.mjs';
import {viewportRect,overlapOnStage} from './viewport.mjs';

export const defaultRoot = () => process.env.STUDIO_DATA_ROOT || path.join(os.homedir(),'Library','Application Support','Video Studio','standalone');
export const tracks = ['video','narration','music','caption','graphic'];
export function fault(message, status = 422) { return Object.assign(new Error(message), {status}); }
const now = () => new Date().toISOString();
const idPattern = /^[\w.-]{1,100}$/;
const copy = value => structuredClone(value);
const text = (s, max = 10000) => String(s ?? '').slice(0,max);
const conflicts = () => fault('工程已有新版本，请查看最新时间线后重试。',409);
const spans = (a,b) => a.start < b.start+b.duration && b.start < a.start+a.duration;
function checkId(id) {
  if (typeof id !== 'string' || !idPattern.test(id) || id==='.' || id==='..') throw fault('编号无效。');
  return id;
}
function profileOf(p = {}) {
  const {width=1920,height=1080,fps=30}=p;
  if (![width,height].every(n=>Number.isInteger(n)&&n>=16&&n<=8192&&n%2===0) ) throw fault('画幅或帧率无效。');
  try{return {width,height,fps:clockRate(fps).fps};}catch{throw fault('画幅或帧率无效。');}
}
export function validateClip(clip,p) {
  if(clip?.kitStamp!=null&&(!stampOk(clip.kitStamp)||!['effect','template'].includes(clip.kitStamp.kind)))throw fault('图层的模板或效果版本无效。');
  if(clip?.parentId!=null)checkId(clip.parentId);
  if(clip?.parentMotion!=null)throw fault('父图层的输出由时间线计算。');
  if(clip?.cameraAngles!=null){
    const angles=verifiedAngles(p,clip.cameraAngles);
    if(clip.track!=='video'||!angles.some(a=>a.id===clip.assetId))throw fault('机位组与所选画面不匹配。');
  }
  const cube=clip?.pictureAdjust?.look?.lut;
  if(cube&&!p.luts?.some(a=>a.sha256===cube))throw fault('调色表不属于本工程。');
  checkId(clip.id);
  if(clip.pictureAdjust?.look?.previewMatte!=null)throw fault('黑白选区仅用于调色预览。');
  try{validateAdjustments(clip,p.assets?.find(a=>a.id===clip.assetId));}catch(e){throw fault(e.message);}
  if (!tracks.includes(clip.track)) throw fault('未知轨道。');
  for(const key of ['start','duration']) {
    const value=clip[key];
    if(!Number.isSafeInteger(value)||value < (key==='duration'?1:0)) throw fault('剪辑位置和长度必须使用有效的整数帧。');
  }
  if(!Number.isFinite(clip.sourceIn??0)||(clip.sourceIn??0)<0)throw fault('原片入点须为非负的有效帧位置。');
  validateSampleWindow(clip,p);
  if(clip.timeMap!=null)validateTimeMap(clip,p.assets.find(a=>a.id===clip.assetId),p.profile.fps);
  if(clip.portraitPlacement!=null&&(clip.track!=='caption'||clip.portraitPlacement!=='free'))throw fault('竖版独立字幕位置只适用于字幕轨。');
  if(clip.mask!=null){if(clip.track!=='video'&&!clip.adjustment)throw fault('蒙版只能用于视频轨道。');validateMask(clip.mask);}
  if(clip.start+clip.duration>p.profile.fps*86400)throw fault('时间线超出一天。');
  const speed=clip.speed??1, gain=clip.gain??1;
  if(!Number.isFinite(speed)||speed<0.125||speed>8||!Number.isFinite(gain)||gain<0||gain>16)throw fault('速率或音量无效。');
  if(['video','music','narration'].includes(clip.track)) {
    const a=p.assets.find(x=>x.id===clip.assetId);
    if(!a || (clip.track==='video' ? !['image','video'].includes(a.kind) : a.kind==='image'||a.hasAudio===false)) throw fault('轨道与所选素材不匹配。');
    if(a.kind!=='image' && (clip.sourceIn??0)+clip.duration*speed>Math.ceil(a.duration*p.profile.fps)+1) throw fault('剪辑超出原片的可用窗口。');
  } else if (!clip.motion && !clip.adjustment && (typeof clip.text!=='string'||clip.text.length>4000)) throw fault('文字图层内容无效。');
  if(clip.mixBus!=null)try{checkRoute(clip,p.assets?.find(a=>a.id===clip.assetId));}catch(e){throw fault(e.message);}
  try{validateFollow(clip);validateType(clip);}catch(e){throw fault(e.message);}
  if(clip.pictureEffects!=null){try{validatePictureEffects(clip.pictureEffects,clip);}catch(e){throw fault(e.message);}}
  if(clip.soundDesign!=null){try{validateSoundDesign(clip.soundDesign,p);}catch(e){throw fault(e.message);}}
  if(clip.motion!=null) validateMotionClip(clip,p.profile);
  if(clip.geometry)for(const key of ['x','y','width','height'])if(clip.geometry[key]!=null&&!Number.isFinite(clip.geometry[key]))throw fault('图层坐标无效。');
  if(clip.framing!=null && (clip.track!=='video' || !validFraming(clip.framing,clip.duration)))throw fault('画面取景中心须在原素材内，放大倍率须为 1–4。');
  if (clip.viewport != null) {
    if (clip.track !== 'video') throw fault('只有视频轨道使用分屏窗口。');
    try { viewportRect(clip.viewport, p.profile); } catch (error) { throw fault(error.message); }
  }
  if(clip.shape==='outline' && (clip.track!=='graphic' || clip.text || !['width','height'].every(k=>clip.geometry?.[k]>0 && clip.geometry[k]<=2)))throw fault('指示框需要空文字与有效尺寸。');
  if(clip.shape==='polygon'){
    if(clip.track!=='graphic'||clip.text||!['width','height'].every(k=>clip.geometry?.[k]>0&&clip.geometry[k]<=2))throw fault('矢量轮廓需要空文字与有效宽高。');
    const stage=contentStage(p.profile,p.style);
    try{polygonPath(clip.geometry.points,Math.round(stage.width*clip.geometry.width),Math.round(stage.height*clip.geometry.height));}catch(error){throw fault(error.message);}
  }
  if(clip.keyframes && (!Array.isArray(clip.keyframes)||clip.keyframes.some(k=>!Number.isInteger(k?.frame)||k.frame<0||k.frame>clip.duration)))throw fault('关键帧须位于图层范围内。');
  if (clip.keyframes?.some(k => 'rotation' in k && !Number.isFinite(k.rotation))) throw fault('旋转角度必须为有限度数。');
  if(clip.pairFades!=null)throw fault('交叉淡化由双片剪点生成。');
  if(clip.syncTake!=null)checkId(clip.syncTake);
  if(clip.stackOrigin){
    checkId(clip.stackOrigin.id);
    if(!Number.isSafeInteger(clip.stackOrigin.offsetFrames)||clip.stackOrigin.offsetFrames<0||clip.stackOrigin.offsetFrames>p.profile.fps*86400)throw fault('片段分割时钟无效。');
  }
}
function newSettings(mode, supplied={},style) {
  const s={voiceMode:mode==='interview'?'original':'system',shareFrames:false,shareTranscript:true,cloudEnabled:false,cloudBudget:0,publishPackage:false,...supplied};
  if(s.videoMbps!=null&&![0,4,8,12,16,24,35,50,80].includes(s.videoMbps))throw fault('请选择有效的导出码率。');
  if(s.captionDisplay!=null&&!['burned-in','sidecar'].includes(s.captionDisplay))throw fault('字幕显示方式无效。');
  if(henryV8(style))s.requireCaptions=true;
  try {validateDuration(s);} catch(error){throw fault(error.message);}
  if(s.finalReviewMaxTurns!=null && ![0,1].includes(s.finalReviewMaxTurns))throw fault('独立终审次数可选 0 或 1。');
  if(s.confirmSequence!=null&&typeof s.confirmSequence!=='boolean')throw fault('审稿方式无效。');
  if(henryV8(style) && mode!=='interview' && audioSelection({mode,settings:s},'voice')==='style'){
    s.voiceMode='preset';s.presetVoice='dylan';s.voiceSelection='style';
  }
  if(s.sceneSound!=null&&typeof s.sceneSound!=='boolean')throw fault('本期动作音效开关无效。');
  if(s.autoReview!==undefined && typeof s.autoReview!=='boolean')throw fault('自动回看设置无效。');
  if(s.sourceScope!==undefined && !['project','search'].includes(s.sourceScope))throw fault('素材范围无效。');
  if(!['system','clone','preset','original','import'].includes(s.voiceMode))throw fault('声音方式无效。');
  if(s.voiceMode==='preset'&&s.presetVoice!=null&&!/^[a-z0-9_-]{1,45}$/.test(s.presetVoice))throw fault('本地预置声音名称无效。');
  for(const key of ['voiceSelection','musicSelection'])if(s[key]!=null&&!['style','user','preview'].includes(s[key]))throw fault('声音偏好来源无效。');
  if(typeof s.shareFrames!=='boolean'||typeof s.shareTranscript!=='boolean'||typeof s.cloudEnabled!=='boolean'||!Number.isFinite(s.cloudBudget)||s.cloudBudget<0)throw fault('隐私或费用设置无效。');
  for(const field of ['voiceReferenceAssetId','narrationAssetId','musicAssetId'])if(s[field])checkId(s[field]);
  return s;
}
export const sortClips=clips=>clips.sort((a,b)=>a.start-b.start||tracks.indexOf(a.track)-tracks.indexOf(b.track)||a.id.localeCompare(b.id));
export function createStore(root=defaultRoot(),{probeMedia,onRevision}={}) {
  root=path.resolve(root);
  mkdirSync(root,{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(root,'studio.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recording_requests(
      project TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,revision INTEGER NOT NULL,
      PRIMARY KEY(project,request_id));
    CREATE TABLE IF NOT EXISTS project_requests(request_id TEXT PRIMARY KEY, project TEXT NOT NULL, fingerprint TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS history (project TEXT, revision INTEGER, body TEXT NOT NULL, PRIMARY KEY(project,revision));
    CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, project TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS project_jobs ON jobs(project);`);
  const journal=createEditHistory(db,{revision,validateClip,sortClips});
  function paths(id) {
    const directory=path.join(root,'projects',checkId(id));
    return {directory,assets:path.join(directory,'assets'),cache:path.join(directory,'cache'),outputs:path.join(directory,'outputs')};
  }
  function get(id) {
    const row=db.prepare('SELECT body FROM projects WHERE id=?').get(checkId(id));
    if(!row)throw fault('找不到该工程。',404);
    return JSON.parse(row.body);
  }
  function transaction(f,reading=false) {
    db.exec(reading?'BEGIN':'BEGIN IMMEDIATE');
    try{const v=f();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}
  }
  function persist(p,versioned) {
    const body=JSON.stringify(p);
    if(versioned)db.prepare('INSERT INTO history VALUES(?,?,?)').run(p.id,p.revision,body);
    db.prepare('INSERT OR REPLACE INTO projects VALUES(?,?)').run(p.id,body);
    return p;
  }
  function mutate(id,base,fn,versioned=true) {
    let advanced=false;
    const result=transaction(()=>{
      const p=get(id);
      if(base!==undefined && p.revision!==base)throw conflicts();
      if(fn(p)===false)return p;
      if(versioned){p.revision++;advanced=true;}
      p.updatedAt=now();
      return persist(p,versioned);
    });
    if(advanced)onRevision?.(id,result.revision);
    return result;
  }
  function create(data={}) {
    if(!['topic','script','interview'].includes(data.mode))throw fault('请选择一个制作入口。');
    const style=selectedStyle(data.style);
    const input={title:text(data.title||'未命名工程',160),mode:data.mode,brief:text(data.brief),script:text(data.script,160000),
      profile:profileOf(data.profile), settings:newSettings(data.mode,{autoReview:true,...requestedDurationRange(data.brief),...data.settings},style),style,
      };
    const requestId=data.requestId;
    if(requestId!=null&&!validRequestId(requestId))throw fault('创建请求编号无效。');
    const fingerprint=requestId?intentHash(input):null;
    return transaction(()=>{
      if(requestId){
        const receipt=db.prepare('SELECT project,fingerprint FROM project_requests WHERE request_id=?').get(requestId);
        if(receipt){
          if(receipt.fingerprint!==fingerprint)throw fault('请求编号与已登记的工程内容不符。',409);
          return get(receipt.project);
        }
      }
      const id=randomUUID(),dirs=paths(id);
      for(const dir of Object.values(dirs))mkdirSync(dir,{recursive:true,mode:0o700});
      const p={schema:1,id,...input,revision:1,assets:[],timeline:{clips:[]},createdAt:now(),updatedAt:now()};
      const pin=profileDefault(db,style);
      if(pin)pinProfile(p,pin);
      if(requestId)db.prepare('INSERT INTO project_requests VALUES(?,?,?)').run(requestId,id,fingerprint);
      return persist(p,true);
    });
  }
  function restoreRegistered(id,tmp,target,explicit){
    let info;
    try{info=lstatSync(target);}catch(e){if(e.code!=='ENOENT')throw e;}
    if(info){
      if(!explicit)throw fault('工程内的副本已经改变，请在「素材管理」中核对并重新链接原片。',422);
      if(!info.isFile())throw fault('工程内的目标不是普通文件，已停止重连。',422);
      const saved=path.join(paths(id).directory,'recovered');
      mkdirSync(saved,{recursive:true,mode:0o700});
      // A hard link preserves the previous bytes even in the event of a
      // crash between the backup and the atomic publication of the repair.
      linkSync(target,path.join(saved,randomUUID()+'-'+path.basename(target)));
    }
    renameSync(tmp,target);
  }
  function addLut(id,base,name,bytes){
    if(!Number.isInteger(base)||!Buffer.isBuffer(bytes))throw fault('请指定工程版本与 .cube 文件。');
    const {size}=parseCube(bytes),sha256=digest(bytes),file=path.join(paths(id).assets,sha256+'.cube');
    return mutate(id,base,p=>{
      const list=p.luts??=[];
      const existing=list.find(a=>a.sha256===sha256);
      if(existing)try{
        const info=lstatSync(file);
        if(info.isFile()&&info.size===bytes.length&&digest(readFileSync(file))===sha256)return false;
      }catch(e){if(e.code!=='ENOENT')throw e;}
      if(!existing&&list.length>=64)throw fault('每个工程最多保存 64 份调色表。');
      const tmp=file+'.'+randomUUID()+'.tmp';
      try{writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});restoreRegistered(id,tmp,file,true);}
      finally{rmSync(tmp,{force:true});}
      if(existing){existing.path=file;return;}
      list.push({name:text(path.basename(name||'调色表.cube'),128),sha256,path:file,size});
    });
  }
  async function addAsset(id,file,source={},guard,publicTransfer) {
    const checkSource=p=>{
      publicTransfer?.signal?.throwIfAborted();
      if(publicTransfer&&p.settings?.sourceScope==='project')throw fault('工程已切换为仅使用已有素材。');
    };
    const place=async(a,fresh)=>{
      // Prepare expensive measurements against the private copy, before any
      // publication. No await between the private link and the DB transaction.
      const plan=await guard.place({...a,path:temp});
      guard.signal?.throwIfAborted();
      if(fresh)linkSync(temp,a.path);
      try{
        return apply(id,guard.baseRevision,Array.isArray(plan)?plan:plan.commands,guard.actor,undefined,
          {asset:fresh?a:null,alignment:plan.alignment});
      }catch(error){
        if(fresh&&!get(id).assets.some(entry=>entry.id===a.id))rmSync(a.path,{force:true});
        throw error;
      }
    };
    const registered=(p,hash)=>{
      const match=p.assets.find(a=>a.sha256===hash);
      return guard?{asset:match,revision:p.revision}:match;
    };
    guard?.signal?.throwIfAborted();
    checkSource(get(id));
    const info=await stat(file);
    if(!info.isFile()||!info.size)throw fault('素材文件为空或不可读取。');
    const dirs=paths(id), temp=path.join(dirs.assets,'.incoming-'+randomUUID()+path.extname(file));
    await copyFile(file,temp,constants.COPYFILE_FICLONE);
    try {
      const hash=createHash('sha256'); for await(const block of createReadStream(temp))hash.update(block);
      const sha256=hash.digest('hex');
      const existing=get(id);
      checkSource(existing);
      if(guard&&existing.revision!==guard.baseRevision)throw conflicts();
      const match=existing.assets.find(a=>a.sha256===sha256);
      if(guard?.expectedHash&&sha256!==guard.expectedHash)throw fault('本地音频已改变，请先重新链接原始文件。',409);
      if(guard?.relink&&match?.id!==guard.relink)throw fault('所选文件与原素材指纹不同，未替换素材。',422);
      if(match){
        // Only the exact registered content can repair a missing or changed
        // original. Publish by same-directory rename so no reader sees half a file.
        if(path.dirname(path.resolve(match.path))!==path.resolve(dirs.assets)||!path.basename(match.path).startsWith(sha256))
          throw fault('该文件不属于本工程的素材目录。',422);
        let valid=false;
        try{
          const old=lstatSync(match.path);
          if(old.isFile()&&old.size===info.size){
            const digest=createHash('sha256');for await(const block of createReadStream(match.path))digest.update(block);
            valid=digest.digest('hex')===sha256;
          }
        }catch(e){if(e.code!=='ENOENT')throw e;}
        guard?.signal?.throwIfAborted();
        if(guard?.place){
          if(!valid)throw fault('相同指纹的素材已离线，请先重新链接后再试。',409);
          return await place(match,false);
        }
        if(valid)return registered(existing,sha256);
        return registered(mutate(id,guard?.baseRevision,()=>{
          checkSource(get(id));
          restoreRegistered(id,temp,match.path,guard?.relink===match.id);
        }),sha256);
      }
      const probe=await probeMedia(temp);
      const ext=path.extname(file).toLowerCase().replace(/[^a-z0-9.]/g,'').slice(0,10);
      const target=path.join(dirs.assets,sha256+(guard?.place?'-'+randomUUID():'')+ext);
      const asset={...probe,id:randomUUID(),name:text(source.name||path.basename(file),250),path:target,sha256,size:info.size,source,createdAt:now()};
      if(!['video','audio','image'].includes(asset.kind))throw fault('文件中没有可用的音视频流。');
      guard?.signal?.throwIfAborted();
      if(guard?.place)return await place(asset,true);
      try{await link(temp,target);}catch(error){if(error.code!=='EEXIST')throw error;}
      return registered(mutate(id,guard?.baseRevision,p=>{
        checkSource(p);
        if(p.assets.some(a=>a.sha256===sha256))return false;
        p.assets.push(asset);
      }),sha256);
    }finally{await unlink(temp).catch(()=>{});}
  }
  function reusable(p){
    return p.assets.filter(a=>!privateVoiceReference(p,a));
  }
  function mediaShelf(id){
    const p=get(id);
    return {id,revision:p.revision,assets:reusable(p).map(({id,sha256,name,size,kind,duration,source})=>({id,sha256,name,size,kind,duration,...soundEffect({kind,source})&&{sfx:true}}))};
  }
  // Media copies are independent of source edits. No timeline, voice consent,
  // paid-task metadata or project-wide preferences follow a clip to a new cut.
  async function reuseAssets(id,{from,baseRevision,sourceRevision,items},signal,bank){
    const src=get(from),dest=get(id);
    if(id===from||!Array.isArray(items)||!items.length||items.length>1000||
       new Set(items.map(m=>m?.id)).size!==items.length)throw fault('请从另一工程选择不重复的原片。',422);
    if(src.revision!==sourceRevision||dest.revision!==baseRevision)throw conflicts();
    const sources=new Map(reusable(src).map(a=>[a.id,a]));
    const known=new Set(dest.assets.map(a=>a.sha256)),added=[];
    const created=[],directory=paths(id).assets,origin=paths(from).assets;
    try{
      for(const item of items){
        signal?.throwIfAborted();
        const a=sources.get(item?.id);
        if(!a||a.sha256!==item.sha256||!/^[a-f0-9]{64}$/.test(a.sha256))throw fault('原片已变更或不可复用。',422);
        if(known.has(a.sha256))continue;
        if(path.dirname(path.resolve(a.path))!==path.resolve(origin)||!path.basename(a.path).startsWith(a.sha256)||
           !lstatSync(a.path,{throwIfNoEntry:false})?.isFile()||path.dirname(await realpath(a.path))!==await realpath(origin))
          throw fault('原片已离线，请在原工程检查素材。',422);
        const ext=path.extname(a.path).toLowerCase().replace(/[^a-z0-9.]/g,'').slice(0,10);
        const target=path.join(directory,a.sha256+'-'+randomUUID()+ext);
        await copyFile(a.path,target,constants.COPYFILE_FICLONE|constants.COPYFILE_EXCL);
        created.push(target);
        const hash=createHash('sha256');
        for await(const block of createReadStream(target,{signal}))hash.update(block);
        if(hash.digest('hex')!==a.sha256)throw fault('原片指纹已改变，没有复制任何素材。',422);
        const probe=await probeMedia(target,{signal});
        const source={kind:'reused',fromProject:from,fromAsset:a.id,...soundEffect(a)&&{role:'sfx'}};
        for(const key of ['title','url','credit','author','license','licenseUrl','rights','sourceUrl']){
          const value=a.source?.[key];
          if(typeof value!=='string')continue;
          if(!['url','sourceUrl','licenseUrl'].includes(key)){source[key]=value;continue;}
          try{
            const link=new URL(value);
            if(!['http:','https:'].includes(link.protocol)||link.username||link.password)continue;
            for(const key of [...link.searchParams.keys()]){
              if(/token|secret|session|signed|signature|key|credential|policy|^x-amz|^x-goog|auth|^sig$/i.test(key))link.searchParams.delete(key);
            }
            link.hash='';source[key]=link.href;
          }catch{/* Only keep public attribution links. */}

        }
        const asset={...probe,id:randomUUID(),name:text(a.name,250),path:target,source,sha256:a.sha256,size:(await stat(target)).size,createdAt:now()};
        added.push(asset);known.add(a.sha256);
      }
      signal?.throwIfAborted();
      return mutate(id,baseRevision,p=>{
        if(get(from).revision!==sourceRevision)throw conflicts();
        bank?.guard();
        if(!added.length)return false;
        p.assets.push(...added);
        if(bank){
          const items=added.map(a=>({id:a.id,...bank.catalogs.get(a.sha256)})).filter(k=>k.folder||k.tags?.length);
          if(items.length){changeLayout(p,{op:'catalog',items},'user');checkLayout(p);}
        }
      });
    }catch(error){
      const kept=new Set(get(id).assets.map(a=>a.path));
      for(const file of created)if(!kept.has(file))await unlink(file).catch(()=>{});
      throw error;
    }
  }
  async function placeRecording(id,file,{baseRevision,start,requestId}){
    if(!validRequestId(requestId)||!Number.isSafeInteger(baseRevision)||!Number.isSafeInteger(start)||start<0)
      throw fault('请指定录音位置、编号和工程版本。');
    const {sha256,duration,sampleRate,size}=await readRecording(file);
    const p=get(id),clipId='take-'+requestId;
    const old=p.timeline.clips.find(c=>c.id===clipId);
    const source=p.assets.find(a=>a.sha256===sha256);
    const fps=p.profile.fps,length=Math.ceil(duration*fps-1e-7);
    const fingerprint=intentHash({sha256,start});
    const prior=db.prepare('SELECT fingerprint,revision FROM recording_requests WHERE project=? AND request_id=?').get(id,requestId);
    if(prior){
      if(prior.fingerprint!==fingerprint)throw fault('该编号已用于其他录音或放入位置。',409);
      if(old&&source?.id===old.assetId&&old.start===start&&old.duration===length)return p;
      throw fault('本次录音已在 v'+prior.revision+' 放入，之后被编辑或撤销。没有重复插入。可从素材库重新使用。',422);
    }
    if(p.revision!==baseRevision||old)throw conflicts();
    if(start+length>fps*86400)throw fault('录音超出工程范围。');
    const laneId=randomUUID(),target=path.join(paths(id).assets,sha256+'-'+randomUUID()+'.wav');
    const asset=source??{id:randomUUID(),kind:'audio',duration,sampleRate,size,sha256,hasAudio:true,audioCodec:'pcm_s16le',
      path:target,width:0,height:0,name:'录音 '+new Date().toISOString().slice(0,19).replace('T',' ')+' UTC.wav',
      source:{kind:'recording'},createdAt:now()};
    if(source){
      if(source.kind!=='audio')throw fault('素材类型不符。');
      const digest=createHash('sha256');
      for await(const part of createReadStream(source.path))digest.update(part);
      if(digest.digest('hex')!==sha256)throw fault('相同录音的本机素材已改变，请先重新连接。');
    }
    const commands=[{op:'lane-add',lane:{id:laneId,role:'narration',name:'录音'},index:0},
      {op:'add',clip:{id:clipId,track:'narration',laneId,assetId:asset.id,start,duration:length}}];
    if(!source)linkSync(file,target);
    try{return apply(id,baseRevision,commands,'user',undefined,{requestId,fingerprint,asset:source?null:asset});}
    catch(e){
      if(!source&&!get(id).assets.some(a=>a.id===asset.id))rmSync(target,{force:true});
      throw e;
    }
  }
  // Scene audio and picture layers become visible at the same revision.
  // Keep the generated WAV out of the media bin if any track or version check fails.
  async function placeScene(id,baseRevision,compile,actor='user'){
    let staged;
    const stage=async(file,source,expected)=>{
      if(staged||!/^[a-f0-9]{64}$/.test(expected))throw fault('模板音效信息不完整。');
      const probe=await probeMedia(file);
      if(probe.kind!=='audio'||!probe.hasAudio)throw fault('动作音效不可读。');
      const sha256=createHash('sha256').update(await readFile(file)).digest('hex');
      if(sha256!==expected)throw fault('模板音效内容已改变。');
      const info=await stat(file),target=path.join(paths(id).assets,sha256+'-'+randomUUID()+'.wav');
      const next={...probe,id:randomUUID(),path:target,name:text(source.name||path.basename(file),250),
        sha256,size:info.size,source,createdAt:now()};
      linkSync(file,target);
      staged=next;return next;
    };
    try{
      const {clips}=await compile(stage);
      return apply(id,baseRevision,clips.map(clip=>({op:'add',clip})),actor,undefined,{asset:staged});
    }catch(e){
      if(staged&&!get(id).assets.some(a=>a.id===staged.id))rmSync(staged.path,{force:true});
      throw e;
    }
  }
  function apply(id,baseRevision,commands,actor='user',sceneMeta,imported) {
    return mutate(id,baseRevision,editor(baseRevision,commands,actor,sceneMeta,imported));
  }
  // Only called with server-generated plans and a private media scratch directory.
  // A proposal shares the entire edit validator but never enters undo, jobs or history.
  function preview(id,base,commands,directory,actor='user',imported){
    const p=get(id);
    if(p.revision!==base)throw conflicts();
    if(path.dirname(directory)!==paths(id).cache||!/^\.media-[A-Za-z0-9]+$/.test(path.basename(directory)))
      throw fault('预览需要独立的缓存目录。');
    editor(base,commands,actor,null,imported,directory)(p);
    return p;
  }
  function editor(baseRevision,commands,actor,sceneMeta,imported,previewDirectory) {
    if(!Number.isInteger(baseRevision)||!Array.isArray(commands)||!commands.length||commands.length>10000)throw fault('请提供起始版本和剪辑指令。');
    return p=>{
      if(imported?.asset)p.assets.push(imported.asset);
      if(imported?.alignment){
        const timing=imported.alignment;
        p.speechAlignments={...p.speechAlignments,[timing.audioHash||timing.assetId]:timing};
      }
      if(imported?.requestId)
        db.prepare('INSERT INTO recording_requests VALUES(?,?,?,?)').run(p.id,imported.requestId,imported.fingerprint,p.revision+1);
      commands=linkedMoves(p,commands,actor);
      const timelineBefore=copy(p.timeline),clips=p.timeline.clips,before=timelineBefore.clips,expanded=[],direct=new Set(commands);
      for(const cmd of timelineCommands(commands,p)){
        if(!cmd||typeof cmd!=='object')throw fault('剪辑指令无效。');
        if(structureOps.has(cmd.op)){changeLayout(p,cmd,actor);continue;}
        expanded.push(cmd);
        const found=clips.findIndex(c=>c.id===(cmd.id??cmd.clip?.id));
        const before=clips[found];
        if(before&&laneFor(p,before)?.locked)throw fault('来源轨道已锁定。',409);
        if(cmd.op==='lock'){
          if(actor!=='user'||!before||typeof cmd.locked!=='boolean')throw fault('只有用户可以锁定或解锁已有片段。',409);
          before.locked=cmd.locked;continue;
        }
        if(cmd.op==='add'&&before)throw fault('片段编号已存在。',409);
        if(cmd.op!=='add'&&!before)throw fault('片段已改变，请重新读取工程。',409);
        if(before?.locked)throw fault('该片段已锁定。',409);
        if(cmd.op==='remove'){clips.splice(found,1);continue;}
        if(!['add','update'].includes(cmd.op))throw fault('未知剪辑指令。');
        if(cmd.op==='update'&&(!cmd.changes||typeof cmd.changes!=='object'||Array.isArray(cmd.changes)))throw fault('请提供要修改的片段属性。');
        if(cmd.op==='update'&&(cmd.changes?.id!==undefined||cmd.changes?.locked!==undefined))throw fault('编号和锁定状态须单独修改。');
        const candidate=cmd.op==='add'?{...copy(cmd.clip),locked:false}:{...before,...copy(cmd.changes)};
        if(cmd.op==='add')defaultCaption(p,candidate);
        if(before?.mask&&!candidate.mask&&candidate.envelope&&!Object.hasOwn(cmd.changes||{},'envelope')){
          const {maskX,maskY,...env}=candidate.envelope;
          if(Object.keys(env).some(k=>k!=='offset'))candidate.envelope=env;
          else delete candidate.envelope;
        }
        if(before&&candidate.track!==before.track&&!Object.hasOwn(cmd.changes||{},'laneId'))delete candidate.laneId;
        const lane=laneFor(p,candidate);
        if(!lane||lane.role!==candidate.track)throw fault('片段和目标轨道的用途不匹配。');
        if(lane.locked)throw fault('目标轨道已锁定。',409);
        // Source-only state cannot survive a switch to a still or silent recording.
        // Keep normalization inside the edit transaction so Undo restores the old ramp and mix.
        if(before&&candidate.assetId!==before.assetId&&candidate.track==='video'){
          if(candidate.cameraAngles&&!candidate.cameraAngles.some(a=>a.id===candidate.assetId))delete candidate.cameraAngles;
          const asset=p.assets.find(a=>a.id===candidate.assetId);
          if(asset&&!asset.hasAudio){
            delete candidate.audioAdjust;
            if(candidate.envelope?.volume){
              const {volume,...picture}=candidate.envelope;
              if(Object.keys(picture).length)candidate.envelope=picture;else delete candidate.envelope;
            }
          }
          if(asset?.kind==='image'){
            delete candidate.sampleWindow;delete candidate.timeMap;candidate.sourceIn=0;candidate.speed=1;
          }
        }
        // A slip or replacement can start at source zero even if the previous
        // asset had trimmed handles. Keep the visible ramp, discard its hidden clock.
        if(before?.timeMap&&candidate.timeMap&&cmd.op==='update'&&!Object.hasOwn(cmd.changes,'timeMap')&&
          (candidate.assetId!==before.assetId||candidate.sourceIn!==before.sourceIn)){
          candidate.timeMap={points:timeKeys(before)};
        }
        if(before?.sampleWindow && cmd.op==='update' && !Object.hasOwn(cmd.changes,'sampleWindow') &&
          (['assetId','sourceIn','speed'].some(k=>before[k]!==candidate[k]) || before.sampleWindow.offsetFrames+candidate.duration>before.sampleWindow.durationFrames))
          delete candidate.sampleWindow;
        if(candidate.muted!==before?.muted&&candidate.muted!==undefined&&typeof candidate.muted!=='boolean')throw fault('静音状态须为开或关。');
        if(candidate.fit!=null&&candidate.fit!==before?.fit&&!['cover','contain'].includes(candidate.fit))throw fault('画面适配方式无效。');
        validateClip(candidate,p);
        if(candidate.motion){
          const heightOnly=before?.geometry && candidate.geometry?.width===before.geometry.width && candidate.geometry?.height!==before.geometry.height;
          sizeMotionClip(candidate,contentStage(p.profile,p.style),heightOnly?'height':'width');
        }
        if(direct.has(cmd)){
          const a=p.assets.find(a=>a.id===candidate.assetId);
          const out=c=>(c.sourceIn??0)+c.duration*(c.speed??1);
          // Older edits allowed a one-frame rounding margin. They remain movable and repairable,
          // but fresh trims and inserts cannot run beyond the end of a real source.
          if(a&&a.kind!=='image'&&(!before||before.assetId!==a.id||out(candidate)>out(before)+1e-7) &&
            out(candidate)>Math.ceil(a.duration*p.profile.fps-1e-8)+1e-7)throw fault('剪辑超出原片的可用窗口。');
        }
        if(actor!=='user' && candidate.assetId!==before?.assetId && privateVoiceReference(p,p.assets.find(a=>a.id===candidate.assetId)))throw fault('专用音色参考不能被自动加入本片剪辑。',409);
        if(actor!=='user'&&clips.some(c=>isLocked(p,c)&&c.track===candidate.track&&spans(c,candidate)&&overlapOnStage(c,candidate,p.profile)))throw fault('本次修改会覆盖已锁定的轨道区间。',409);
        if(cmd.op==='add')clips.push(candidate);else clips[found]=candidate;
      }
      if(sceneMeta)Object.assign(p,copy(sceneMeta));
      syncMotionSounds(p,before,expanded,previewDirectory||paths(p.id).assets,actor);
      reconcileGroups(p,commands);
      sortClips(clips);checkLayout(p);protectTracks(timelineBefore,p,actor);
      if(actor==='user'&&!previewDirectory){
        if(!isDeepStrictEqual(timelineBefore,p.timeline))journal.record(p,commands);
        else if(!sceneMeta)return false;
      }
    };
  }
  function playHistory(id,base,forward){
    if(!Number.isSafeInteger(base))throw conflicts();
    return mutate(id,base,p=>{journal.apply(p,forward);});
  }
  // Each live Codex turn owns a private stack of successful timeline writes.
  // The caller cannot pass a revision to restore. Any intervening version, even
  // a manual edit to a different track, invalidates the stack for the next call.
  function directorHistory(id){
    const back=[],ahead=[];
    let head;
    function state(base){
      const live=base===head;
      return {canUndo:live&&!!back.length,canRedo:live&&!!ahead.length};
    }
    function capture(before,after){
      if(before.id!==id||after.id!==id||before.revision+1!==after.revision||isDeepStrictEqual(before.timeline,after.timeline))return;
      if(head!==before.revision)back.length=0;
      ahead.length=0;
      back.push(after.revision);head=after.revision;
    }
    function step(base,direction){
      if(!['undo','redo'].includes(direction))throw fault('请选择 undo 或 redo。');
      const forward=direction==='redo',from=forward?ahead:back,to=forward?back:ahead;
      if(head!==base||!from.length)throw fault('当前版本没有本次创作可回退或重做的操作。',409);
      const result=mutate(id,base,p=>{
        p.timeline=journal.replay(p,{revision:from.at(-1)},forward);
      });
      to.push(from.pop());head=result.revision;
      return result;
    }
    return {state,capture,step};
  }
  function applySceneEdit(id,baseRevision,commands,metadata,actor='codex'){
    if(!metadata||Object.keys(metadata).some(k=>!['storyboard','facts','directorNotes','styleAudio','pendingSequence','sequenceApproval'].includes(k)))throw fault('分镜事务元数据无效。');
    return apply(id,baseRevision,commands,actor,metadata);
  }
  const immutable=new Set(['id','schema','profile','title','mode','settings','timeline','assets','style','creativeProfile','script','brief','revision','createdAt','updatedAt','__proto__','constructor','prototype']);
  function setMeta(id,patch){
    if(!patch||Object.keys(patch).some(k=>immutable.has(k)))throw fault('工程内容必须使用版本编辑接口。');
    return mutate(id,undefined,p=>Object.assign(p,patch),false);
  }
  function configure(id,base,changes){
    if(!Number.isInteger(base))throw conflicts();
    return mutate(id,base,p=>{
      for(const k of ['title','brief','script'])if(k in changes)p[k]=text(changes[k],k==='script'?160000:10000);
      if('style' in changes){
        p.style=selectedStyle(changes.style);
        if(p.creativeProfile?.spec.base.id!==p.style.id)delete p.creativeProfile;
      }
      if('creativeProfile' in changes)pinProfile(p,changes.creativeProfile);
      if(changes.publication){
        const {title,body,tags}=changes.publication;
        if(typeof title!=='string'||typeof body!=='string'||!Array.isArray(tags)||tags.some(t=>typeof t!=='string'))throw fault('请输入有效的发布标题、正文与话题。');
        const titleError=title.trim()&&portraitLayout(p)&&portraitTitleProblem(title);
        if(titleError)throw fault(titleError);
        let layout;try{layout=publicationFields({...p.publication,...changes.publication});}catch(e){throw fault(e.message);}
        p.publication={...layout,title:text(title,180).trim(),body:text(body,4000).trim(),tags:[...new Set(tags.map(tag=>text(tag,48).trim().replace(/^#+/,'')))].filter(Boolean).slice(0,12)};
      }
      if(changes.sourceAnchors){
        if(!Array.isArray(changes.sourceAnchors)||changes.sourceAnchors.some(a=>!p.assets.some(asset=>asset.id===a.assetId&&a.sourceFrame<=Math.ceil(asset.duration*p.profile.fps))||!Number.isSafeInteger(a.sourceFrame)||a.sourceFrame<0||!String(a.label||'').trim()))throw fault('动作标记必须绑定可用原片内的帧。');
        p.sourceAnchors=copy(changes.sourceAnchors);
      }
      if(changes.settings||changes.style){
        const previous=p.settings;p.settings=newSettings(p.mode,{...previous,...changes.settings},p.style);
        if(changes.settings?.sceneSound!==undefined && p.settings.sceneSound!==previous.sceneSound){
          const before=copy(p.timeline);
          syncMotionSounds(p,p.timeline.clips.map(c=>({...c})),[],paths(id).assets,'user',true);
          checkLayout(p);protectTracks(before,p);
          sortClips(p.timeline.clips);
        }
        if(p.settings.voiceReferenceAssetId!==previous.voiceReferenceAssetId){
          if(changes.settings?.voiceConsent!==true)p.settings.voiceConsent=false;
          if(!Object.hasOwn(changes.settings||{},'voiceReferenceText'))p.settings.voiceReferenceText='';
          const a=p.assets.find(a=>a.id===p.settings.voiceReferenceAssetId);
          p.settings.referenceHash=a?.sha256||null;
          if(!changes.settings?.voiceLibraryId)p.settings.voiceLibraryId=null;
          p.settings.voiceId=undefined;
        }
      }
      if(changes.profile){if(p.timeline.clips.length)throw fault('已有片段的工程须沿用原时间基准。');p.profile=profileOf(changes.profile);}
    });
  }
  function list(){
    const rows=[];
    for(const r of db.prepare('SELECT body FROM projects ORDER BY rowid DESC').iterate())rows.push(projectCard(JSON.parse(r.body)));
    return rows.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  }
  function versions(id,before=Number.MAX_SAFE_INTEGER){
    if(!Number.isSafeInteger(before)||before<1)throw fault('请选择有效的历史版本。');
    const q=db.prepare('SELECT body FROM history WHERE project=? AND revision<? ORDER BY revision DESC LIMIT 25');
    const rows=[];let prior;
    for(const r of q.iterate(checkId(id),before)){
      const now=JSON.parse(r.body);
      if(prior)rows.at(-1).change=describeRevision(prior,now);
      if(rows.length===24)return {rows,before:rows.at(-1).revision};
      rows.push(projectCard(now));prior=now;
    }
    if(prior)rows.at(-1).change=describeRevision(prior,null);
    return {rows,before:null};
  }
  async function fork(id,{revision:rev,title,requestId},styles,signal){
    if(!Number.isSafeInteger(rev)||rev<1||typeof title!=='string'||!title.trim()||title.trim().length>160||
      !validRequestId(requestId))throw fault('请指定工程版本、副本名称和请求编号。');
    const fingerprint=intentHash({fork:id,revision:rev,title:title.trim()});
    function accepted(){
      const r=db.prepare('SELECT project,fingerprint FROM project_requests WHERE request_id=?').get(requestId);
      if(!r)return;
      if(r.fingerprint!==fingerprint)throw fault('该请求已用于另一份工程。',409);
      return get(r.project);
    }
    const prior=accepted();if(prior)return prior;
    signal?.throwIfAborted();
    const data=forkData(revision(id,rev),title.trim());
    const directory=await realpath(paths(id).directory);
    return loadProject(data,directory,styles,{signal,accepted,requestId,fingerprint});
  }
  function revision(id,rev){const row=db.prepare('SELECT body FROM history WHERE project=? AND revision=?').get(checkId(id),rev);if(!row)throw fault('工程版本不存在。',404);return JSON.parse(row.body);}
  function snapshot(p,destination=path.join(paths(p.id).directory,'project.vstudio.json')){
    const out=copy(p), dir=path.dirname(destination);
    if(out.luts)out.luts=out.luts.map(a=>({...a,path:path.relative(dir,a.path)}));
    out.assets=out.assets.map(a=>({...a,path:path.relative(dir,a.path)}));
    delete out.threadId;delete out.directorThreadStore;delete out.previousDirectorThreads;delete out.directorState;
    const tmp=destination+'.'+randomUUID()+'.tmp';
    try{writeFileSync(tmp,JSON.stringify(out,null,2),{mode:0o600});renameSync(tmp,destination);}finally{rmSync(tmp,{force:true});}
    return destination;
  }
  function saveJob(j){db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?)').run(checkId(j.id),checkId(j.projectId),JSON.stringify(j));return j;}
  function saveCutPair(first,review){return transaction(()=>{saveJob(first);saveJob(review);});}
  function listJobs(id){const rows=id?db.prepare('SELECT body FROM jobs WHERE project=? ORDER BY rowid DESC').all(checkId(id)):db.prepare('SELECT body FROM jobs ORDER BY rowid DESC').all();return rows.map(r=>JSON.parse(r.body));}
  function getJob(id){const row=db.prepare('SELECT body FROM jobs WHERE id=?').get(checkId(id));if(!row)throw fault('找不到该任务。',404);return JSON.parse(row.body);}
  async function importSnapshot(file,styles) {
    const {readFile}=await import('node:fs/promises');const data=JSON.parse(await readFile(file,'utf8'));
    return loadProject(data,await realpath(path.dirname(file)),styles);
  }
  async function loadProject(data,directory,styles,request){
    if(data.schema!==1||!Array.isArray(data.assets)||!Array.isArray(data.timeline?.clips))throw fault('工程文件格式无效。');
    // An external manifest must not be able to reinstate another user's grants.
    if(!request)data=portableData(data);
    const validated=[],signal=request?.signal;
    if(!['topic','script','interview'].includes(data.mode))throw fault('导入工程的类型无效。');
    for(const group of [data.assets,data.timeline.clips]){const ids=group.map(v=>checkId(v.id));if(new Set(ids).size!==ids.length)throw fault('工程含重复编号。');}
    for(const asset of data.assets){
      const name=path.resolve(directory,asset.path);const actual=await realpath(name);
      if(!actual.startsWith(directory+path.sep))throw fault('请从包含 assets 子目录的工程根目录打开。');
      signal?.throwIfAborted();
      if(!/^[a-f0-9]{64}$/.test(asset.sha256))throw fault('工程素材指纹无效。');
      validated.push({...asset,path:actual});
    }
    // Publish the imported copy only after the media and all relationships validate.
    const id=randomUUID(), dirs=paths(id);
    try{
      for(const dir of Object.values(dirs))await mkdir(dir,{recursive:true,mode:0o700});
      const assets=[];
      for(const a of validated){
        signal?.throwIfAborted();checkId(a.id);
        const dest=path.join(dirs.assets,a.sha256+path.extname(a.path));
        await copyFile(a.path,dest,constants.COPYFILE_FICLONE);
        const hash=createHash('sha256');for await(const block of createReadStream(dest,{signal}))hash.update(block);
        if(hash.digest('hex')!==a.sha256)throw fault('工程素材内容已改变。');
        assets.push({...a,...await probeMedia(dest,{signal}),path:dest});
      }
      if(Object.hasOwn(data,'luts')){
        if(!Array.isArray(data.luts)||data.luts.length>64)throw fault('工程调色表目录无效。');
        const list=[];
        for(const ref of data.luts){
          if(typeof ref?.path!=='string'||!(/^[a-f0-9]{64}$/.test(ref?.sha256))||list.some(a=>a.sha256===ref.sha256))throw fault('工程调色表索引无效。');
          const bytes=await readCube(path.resolve(directory,ref.path),ref.sha256,directory),{size}=parseCube(bytes);
          const file=path.join(dirs.assets,ref.sha256+'.cube');
          writeFileSync(file,bytes,{mode:0o600,flag:'wx'});
          list.push({name:text(ref.name,128),sha256:ref.sha256,size,path:file});
        }
        data.luts=list;
      }
      const p={...data,id,assets,revision:1,profile:profileOf(data.profile),settings:newSettings(data.mode,data.settings),createdAt:now(),updatedAt:now()};
      if(p.creativeProfile)checkedPin(p.creativeProfile,p.style);
      checkLayout(p);
      for(const clip of p.timeline.clips)validateClip(clip,p);
      delete p.threadId;delete p.directorThreadStore;delete p.previousDirectorThreads;delete p.directorState;
      if(p.style?.manifest){
        if(!styles)throw fault('打开此工程需要核对随工程保存的风格资料。');
        await styles.restorePortable(p.style,directory,{projectDirectory:dirs.directory});
      }
      signal?.throwIfAborted();
      const result=transaction(()=>{
        if(request){
          const prior=request.accepted();if(prior)return prior;
          db.prepare('INSERT INTO project_requests VALUES(?,?,?)').run(request.requestId,id,request.fingerprint);
        }
        return persist(p,true);
      });
      if(result.id!==id)rmSync(dirs.directory,{recursive:true,force:true});
      return result;
    }catch(e){rmSync(dirs.directory,{recursive:true,force:true});throw e;}
  }
  const placeSequence=sequenceEditor({get,revision,paths,apply});
  return {root,db,paths,get,list,versions,placeSequence,fork,create,addAsset,addLut,placeRecording,placeScene,mediaShelf,reuseAssets,preview,directorHistory,history:id=>transaction(()=>journal.state(get(id)),true),undo:(id,base)=>playHistory(id,base,false),redo:(id,base)=>playHistory(id,base,true),apply:(id,base,commands,actor)=>apply(id,base,commands,actor),applySceneEdit,setMeta,configure,revision,snapshot,importSnapshot,saveJob,saveCutPair,getJob,listJobs,close:()=>db.close()};
}
