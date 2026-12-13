import {listenMark} from './audio-audit.mjs';
import {windowIdentity} from './playback-identity.mjs';
import {fileHash} from './media.mjs';
import {analyzeRhythm} from './clip-rhythm.mjs';
import {musicFit} from '../www/music-fit.js';
import {mkdtemp,mkdir,rm,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {endFrame} from '../www/export-model.js';
import {validateBuses} from '../www/mix-routing.js';
import {renderSoundFile} from './media.mjs';
import {scratch} from './media-runtime.mjs';
import {fault} from './project.mjs';

// Only handles scoped to this service instance, project and revision can be
// streamed. The UI never supplies a file name. Full mixes stay on disk.
export function listeningDeck(store){
  const sessions=new Map(),files=new Map(),prepared=new Map();
  async function discard(key,id){
    const entry=sessions.get(key);
    if(!entry||entry.id!==id)return;
    sessions.delete(key);clearTimeout(entry.timer);
    for(const token of entry.tokens)files.delete(token);
    await rm(entry.dir,{recursive:true,force:true});
  }
  async function generate(p,b,signal){
    if(b.baseRevision!==p.revision)throw fault('工程已经更新，请重新试听。',409);
    const {id,revision}=p,{fromFrame=0,mode='mix'}=b;
    const {cache}=store.paths(id);
    if(b.fit!=null){
      const c=p.timeline.clips.find(c=>c.id===b.fit?.clipId);
      if(!c||mode!=='mix'||b.buses!=null)throw fault('请指定可用的配乐。',422);
      const analysis=await analyzeRhythm(p,cache,{baseRevision:revision,clipId:c.id},signal);
      const {ops}=musicFit(p,c,analysis,b.fit);
      p=await scratch(cache,d=>store.preview(id,revision,ops,d));
    }
    const toFrame=b.toFrame??endFrame(p);
    if(!['mix','live'].includes(mode)||!Number.isSafeInteger(fromFrame)||!Number.isSafeInteger(toFrame)||
      fromFrame<0||toFrame<=fromFrame||toFrame>endFrame(p)||mode==='live'&&toFrame-fromFrame>p.profile.fps*24)
      throw fault('请选择有效的试听范围。推子监听每次最多 24 秒。',422);
    const buses=structuredClone(b.buses??p.timeline.master?.buses??{});
    try{validateBuses(buses);}catch(e){throw fault(e.message,422);}
    let preview=b.buses!=null?await scratch(cache,d=>store.preview(id,revision,[{op:'master',changes:{buses}}],d)):structuredClone(p);
    if(mode==='live'){
      // Keep voice-following, EQ, dynamics and authored automation baked in.
      // Run gain, pan and solo on the Web Audio clock. Exact A/B uses the
      // complete graph (including the master compressor and limiter).
      preview.timeline.master={...preview.timeline.master,buses:Object.fromEntries(
        Object.entries(buses).map(([k,v])=>[k,{...v,muted:false,solo:false,pan:0,gainDb:0}]))};
    }
    if(!prepared.has(cache))prepared.set(cache,(async()=>{
      await mkdir(cache,{recursive:true});
      const old=await readdir(cache);
      await Promise.all(old.filter(k=>/^\.listen-[a-z0-9]{6}$/i.test(k)).map(k=>rm(path.join(cache,k),{recursive:true,force:true})));
    })().catch(e=>{prepared.delete(cache);throw e;}));
    await prepared.get(cache);
    const dir=await mkdtemp(path.join(cache,'.listen-')),key=randomUUID(),tokens=[];
    try{
      const taps=mode==='live'?{keys:[],directory:dir}:null;
      const output=path.join(dir,'mix.wav');
      const {samples}=await renderSoundFile(preview,{directory:cache,output,taps,window:{fromFrame,toFrame},signal});
      const feedback=mode==='mix'?{digest:await fileHash(output,{signal}),fromFrame,toFrame,
        identity:windowIdentity(preview,fromFrame,toFrame).sound}:null;
      if(store.get(id).revision!==revision)throw fault('工程已经更新，请重新试听。',409);
      signal?.throwIfAborted();
      const streams={};
      for(const name of taps?.keys??['mix']){
        const token=randomUUID();files.set(token,{file:path.join(dir,name+'.wav'),id,revision,key});tokens.push(token);
        streams[name]=token;
      }
      const timer=setTimeout(()=>discard(key,id).catch(()=>{}),Math.max(20*60*1000,samples/48+300000));timer.unref();
      sessions.set(key,{id,dir,tokens,timer,feedback,revision});
      for(const [old,value] of [...sessions].slice(0,-14))await discard(old,value.id).catch(()=>{});
      return {revision,key,streams,fromFrame,toFrame,samples};
    }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
  }
  function file(p,token){
    const got=files.get(token);
    if(!got||got.id!==p.id||got.revision!==p.revision)throw fault('试听已经过期。',404);
    return got.file;
  }
  function mark(p,key,data){
    const current=sessions.get(key);
    if(!current?.feedback||current.id!==p.id||current.revision!==p.revision||store.get(p.id).revision!==p.revision)throw fault('试听已过期。',409);
    try{return listenMark(store,p,current.feedback,data);}catch(e){throw fault(e.message,422);}
  }
  return {generate,discard,file,mark,async close(){await Promise.all([...sessions].map(([key,v])=>discard(key,v.id)));}};
}
