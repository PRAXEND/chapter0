import path from 'node:path';
import {renderSoundFile,fileHash} from './media.mjs';
import {measureOutput} from './audio-meter.mjs';
import {scratch} from './media-runtime.mjs';
import {windowIdentity} from './playback-identity.mjs';
import {busKeys} from '../www/mix-routing.js';
import {endFrame} from '../www/export-model.js';

const verdicts=['clear','voice-low','voice-harsh','music-high','music-low','effect-early','effect-late','cut','other'];
function table(store){
  if(!store?.db)return;
  store.db.exec(`CREATE TABLE IF NOT EXISTS mix_feedback(
    project TEXT NOT NULL, identity TEXT NOT NULL, digest TEXT NOT NULL, frame INTEGER NOT NULL,
    a INTEGER NOT NULL,b INTEGER NOT NULL, verdict TEXT NOT NULL, created INTEGER NOT NULL,
    UNIQUE(project,identity,frame,verdict))`);
  return store.db;
}
export function listenMark(store,p,receipt,{frame,verdict}){
  if(!receipt?.identity||!receipt.digest||!verdicts.includes(verdict)||!Number.isInteger(frame)||
    frame<receipt.fromFrame||frame>=receipt.toFrame)throw Error('请标记当前试听中的有效位置。');
  table(store).prepare('INSERT OR REPLACE INTO mix_feedback VALUES(?,?,?,?,?,?,?,?)').run(p.id,
    receipt.identity,receipt.digest,frame,receipt.fromFrame,receipt.toFrame,verdict,Date.now());
  return {frame,verdict,sha256:receipt.digest};
}
export function listenFeedback(store,p,fromFrame=0,toFrame=endFrame(p)){
  const db=table(store);if(!db)return [];
  const identities=new Map();
  return db.prepare(`SELECT identity,digest,frame,a,b,verdict FROM mix_feedback
    WHERE project=? AND frame>=? AND frame<? ORDER BY created DESC LIMIT 48`).all(p.id,fromFrame,toFrame).flatMap(row=>{
    if(row.b>endFrame(p))return [];
    const key=row.a+'-'+row.b;
    if(!identities.has(key))identities.set(key,windowIdentity(p,row.a,row.b).sound);
    return identities.get(key)===row.identity?[{frame:row.frame,verdict:row.verdict,sha256:row.digest,
      fromFrame:row.a,toFrame:row.b,origin:'user'}]:[];
  });
}
function summarize(v){
  const audible=v.rms.filter(db=>db!=null&&db> -55);
  return {lufs:v.loudness,truePeakDb:v.truePeak,rangeLu:v.range,activeSeconds:Math.round(audible.length)/10,
    medianRmsDb:audible.length?audible.sort((a,b)=>a-b)[Math.floor(audible.length/2)]:null};
}
function runs(samples,test,min,kind,frame){
  const result=[];
  for(let i=0;i<samples;){
    if(!test(i)){i++;continue;}
    const first=i;
    while(i<samples&&test(i))i++;
    if(i-first>=min)result.push({kind,fromFrame:frame(first),toFrame:frame(i)});
  }
  return result;
}
export async function auditMix(p,directory,{fromFrame=0,toFrame=endFrame(p),offset=0}={},signal,store){
  const fps=p.profile.fps;
  if(![fromFrame,toFrame,offset].every(Number.isSafeInteger)||fromFrame<0||toFrame<=fromFrame||toFrame>endFrame(p)||
    toFrame-fromFrame>fps*3600||offset<0)throw Error('请选择工程内不超过一小时的混音窗口。');
  return scratch(directory,async dir=>{
    const output=path.join(dir,'mix.wav'),taps={directory:dir,keys:[]};
    const {samples}=await renderSoundFile(p,{directory,output,window:{fromFrame,toFrame},taps,signal});
    const full=await measureOutput(output,dir,samples,signal,true);
    const channels={},buses={};
    for(const id of busKeys){
      if(!taps.keys.includes(id)){buses[id]={present:false};continue;}
      const v=await measureOutput(path.join(dir,id+'.wav'),dir,samples,signal,true);
      channels[id]=v.rms;
      buses[id]={present:true,...summarize(v)};
    }
    const frame=i=>Math.min(toFrame,fromFrame+Math.round(i*fps/10));
    const intervals=(test,min,kind)=>runs(full.rms.length,test,min,kind,frame);
    const v=i=>channels.voice?.[i]??-120;
    const bg=i=>Math.max(...['music','ambience','effects'].map(k=>channels[k]?.[i]??-120));
    const issues=[
      ...intervals(i=>v(i)>-42&&v(i)-bg(i)<4,3,'voice-background-close'),
      ...intervals(i=>(full.rms[i]??-120)< -62,6,'quiet'),
      ...intervals(i=>full.readings[i]?.some(v=>v!=null&&v>-.15),1,'near-peak')
    ].sort((a,b)=>a.fromFrame-b.fromFrame);
    const real=listenFeedback(store,p,fromFrame,toFrame);
    return {revision:p.revision,fromFrame,toFrame,master:summarize(full),buses,sha256:await fileHash(output,{signal}),
      windows:issues.slice(offset,offset+32),total:issues.length,...offset+32<issues.length&&{nextOffset:offset+32},
      feedback:real,subjective:real.length?'user-marked-positions':'unverified',
      note:'原速 48 kHz 实际混音和处理后总线，每 100ms 检查。电平接近、静音、近峰值仅提示复听，不代表主观听感。'};
  });
}
