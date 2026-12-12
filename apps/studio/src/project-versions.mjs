import {activeClips} from '../www/tracks.js';
import {sourceAt} from '../www/clip-automation.js';
import {sourceKey,urlForModel} from './source-privacy.mjs';
import {attributedMusic,privateVoiceReference} from './style-audio.mjs';

function allowed(p,a){
  return !privateVoiceReference(p,a);
}

// Keep playable generated takes. A portable edit never grants control of a
// microphone, reference recording, media account, billing or model sharing.
export function portableData(input){
  const p=structuredClone(input);
  const removed=new Set(),hashes=new Set();
  for(const a of p.assets){
    if(!allowed(p,a)){removed.add(a.id);hashes.add(a.sha256);}
  }
  p.assets=p.assets.filter(a=>!removed.has(a.id)&&!hashes.has(a.sha256));
  if(p.timeline?.clips?.some(c=>removed.has(c.assetId)||c.cameraAngles?.some(v=>removed.has(v.id))))
    throw Object.assign(Error('本片剪入了私人音色参考录音，移出时间线后才能分享可编辑工程。'),{status:422});
  const s=p.settings||={};
  if(s.voiceMode==='clone'){s.voiceMode='preset';s.presetVoice='dylan';s.voiceSelection='user';}
  for(const name of ['narrationAssetId','musicAssetId'])if(removed.has(s[name]))delete s[name];
  Object.assign(s,{shareFrames:false,shareTranscript:false,autoReview:false,cloudEnabled:false,cloudBudget:0,voiceConsent:false});
  for(const name of ['voiceId','voiceLibraryId','voiceReferenceAssetId','voiceReferenceText','referenceHash','voiceConsented','cloudKey'])
    delete s[name];
  for(const name of ['threadId','directorThreadStore','previousDirectorThreads','directorState','pendingSequence','candidateInspection',
    'visualDirection','lastDirection','sequenceApproval','musicReceipts','directorToolSignature'])delete p[name];
  if(p.styleAudio)delete p.styleAudio.voice;
  const strip=obj=>{
    if(obj&&typeof obj==='object')for(const key of ['jobId','taskId','requestId','receipt','referenceHash','referenceText','sourceVoice',
      'voiceLibraryId','voiceReferenceAssetId','voiceReferenceText','voiceConsent','consent','voiceConsented'])delete obj[key];
  };
  strip(p.styleAudio?.music);
  for(const a of p.assets){
    strip(a.source);
    if(a.source?.mode==='clone')delete a.source.voiceId;
    if(a.source?.url)a.source.sourceId=sourceKey(a.source);
  }
  for(const table of [p.transcript,p.speechAlignments]){
    if(!table)continue;
    for(const [key,row] of Object.entries(table))if(removed.has(key)||hashes.has(key)||removed.has(row?.assetId))delete table[key];
  }
  if(p.timeline?.catalog)p.timeline.catalog=p.timeline.catalog.filter(r=>!removed.has(r.id));
  for(const key of ['sourceAnchors','facts','storyboard','directorNotes'])if(Array.isArray(p[key]))p[key]=p[key].filter(r=>!removed.has(r.assetId));
  for(const row of [...(p.factSources||[]),...(p.facts||[])])if(row.url){
    row.sourceId=sourceKey(row);
    if(row.url!==urlForModel(row.url))row.savedExcerptOnly=true;
  }
  return p;
}

// No paths, creative briefs, dialogue or voice settings go to the project switcher.
export function projectCard(p){
  const {id,title,mode,profile,revision,updatedAt}=p;
  const clips=activeClips(p).filter(c=>!c.hidden&&c.enabled!==false);
  const frames=clips.reduce((n,c)=>Math.max(n,c.start+c.duration),0);
  const shot=clips.find(c=>c.track==='video');
  const a=shot&&p.assets.find(k=>k.id===shot.assetId&&allowed(p,k));
  const ms=a?.kind==='video'?Math.max(0,Math.round(1000*sourceAt(shot,Math.min(shot.duration-1,Math.floor(.25*profile.fps)))/profile.fps)):0;
  return {id,title,mode,profile,revision,updatedAt,frames,clips:clips.length,
    style:p.style?.id,...a&&{cover:{id:a.id,ms,frame:shot.start}}};
}

// A local revision fork starts a new project and director identity. Keep the
// editable production, not consent, cloud receipts, jobs or approval state.
export function forkData(p,title){
  const {schema,profile,mode,script,brief,style,timeline,luts}=p;
  const assets=p.assets.filter(a=>allowed(p,a));
  const ids=new Set(assets.map(a=>a.id));
  if(timeline.clips.some(c=>c.assetId&&!ids.has(c.assetId)))
    throw Object.assign(Error('此版本剪入了专用音色参考，不能带入新工程。'),{status:422});
  const kept=structuredClone(timeline);
  if(kept.catalog)kept.catalog=kept.catalog.filter(x=>ids.has(x.id));
  const settings={shareFrames:false,shareTranscript:false,cloudEnabled:false,cloudBudget:0,
    voiceConsent:false,autoReview:false,finalReviewMaxTurns:0,publishPackage:false,sourceScope:'project'};
  for(const key of ['videoMbps','captionDisplay','sceneSound','requireCaptions','targetDuration','durationMinSeconds','durationMaxSeconds']){
    if(Object.hasOwn(p.settings||{},key))settings[key]=p.settings[key];
  }
  if(p.settings?.voiceMode==='preset'){
    settings.voiceMode='preset';settings.presetVoice=p.settings.presetVoice;
  }
  const evidence={};
  for(const key of ['sourceAnchors','facts','storyboard']){
    if(Array.isArray(p[key]))evidence[key]=p[key].filter(row=>row&&(!row.assetId||ids.has(row.assetId)));
  }
  const music=attributedMusic({...p,assets});
  return {schema,profile,mode,script,brief,style,...p.creativeProfile&&{creativeProfile:structuredClone(p.creativeProfile)},timeline:kept,...music&&{styleAudio:{music}},...evidence,...luts&&{luts},title,settings,
    forkedFrom:{id:p.id,revision:p.revision},...p.publication&&{publication:p.publication},
    assets:assets.map(a=>{
      // Rights and timeline provenance remain local. Never duplicate a voice
      // authorization record, billing handle or a reusable provider task handle.
      const copy=structuredClone(a);
      if(copy.source)for(const k of ['jobId','taskId','requestId','receipt','referenceHash','voiceId','voiceLibraryId','voiceConsent'])delete copy.source[k];
      return copy;
    })};
}


const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
export function describeRevision(now,previous){
  const info=(label,frame)=>({label,...Number.isSafeInteger(frame)&&frame>=0&&{frame}});
  if(!previous)return info('初始版本',0);
  const old=new Map(previous.timeline.clips.map(c=>[c.id,c])),created=[],changed=[];
  for(const c of now.timeline.clips){
    const prior=old.get(c.id);
    if(!prior)created.push(c);
    else if(!equal(c,prior))changed.push([prior,c]);
    old.delete(c.id);
  }
  const first=Math.min(...created.map(c=>c.start),...[...old.values()].map(c=>c.start),
    ...changed.map(([a,b])=>Math.min(a.start,b.start)));
  const pair=changed.find(([a,b])=>!equal(a.cutPair,b.cutPair));
  if(pair)return info('调整剪点',Math.min(pair[0].start,pair[1].start));
  if(created.length&&!changed.length&&!old.size)return info('新增 '+created.length+' 段',first);
  if(old.size&&!changed.length&&!created.length)return info('移除 '+old.size+' 段',first);
  if(changed.length===1&&!created.length&&!old.size){
    const [a,b]=changed[0];
    for(const [k,label] of Object.entries({locked:b.locked?'锁定片段':'解锁片段',text:'改字',start:'调整位置',duration:'调整长度',
      sourceIn:'修改入点',assetId:'替换素材',mask:'修改蒙版',envelope:'修改关键帧',pictureAdjust:'画面调整',audioAdjust:'声音调整'}))
      if(!equal(a[k],b[k]))return info(label,b.start);
  }
  if(Number.isFinite(first))return info('剪辑调整',first);
  if(!equal(now.timeline.markers,previous.timeline.markers)){
    const prior=new Map((previous.timeline.markers||[]).map(m=>[m.id,m]));
    const marker=now.timeline.markers?.find(m=>!equal(prior.get(m.id),m));
    return info('修改标记',marker?.frame);
  }
  for(const [key,label] of Object.entries({lanes:'轨道设置',master:'总线混音',catalog:'素材整理',groups:'调整编组',presets:'修改预设'}))
    if(!equal(now.timeline[key],previous.timeline[key]))return info(label);
  if(now.assets.length!==previous.assets.length)return info('素材变更');
  if(now.title!==previous.title)return info('修改名称');
  if(!equal(now.style,previous.style))return info('切换风格');
  if(!equal(now.settings,previous.settings))return info('工程设置');
  return info('工程更新');
}
