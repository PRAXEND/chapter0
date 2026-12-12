import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {precisionPlan} from '../www/precision.js';
import {endFrame} from '../www/export-model.js';
import {activeClips} from '../www/tracks.js';
import {previewProject} from './proxies.mjs';
import {fault} from './project.mjs';
import {scratch} from './media-runtime.mjs';
import {renderProject} from './media.mjs';

// Generated on the service, never accepting a command list or an output path from
// the sheet. A proposal may borrow media handles that the old edit did not use.
export async function cutPreview(store,p,b,signal){
  const {clipId,edge='end',kind,delta,type,side='left'}=b,{fps}=p.profile;
  if(!['start','end'].includes(edge)||!['left','right'].includes(side)||typeof kind!=='string'||
    type!=null&&typeof type!=='string'||b.withAudio!=null&&typeof b.withAudio!=='boolean')throw fault('请选择有效的剪点和效果。');
  let plan;
  try{
    plan=precisionPlan(p,clipId,kind,edge).build(delta,type,b.withAudio);
    if(!plan.ops.length)throw Error('请先调整剪点。');
  }catch(e){throw fault(e.message,422);}
  return scratch(store.paths(p.id).cache,async directory=>{
    signal?.throwIfAborted();
    const candidate=store.preview(p.id,b.baseRevision,plan.ops,directory);
    const live=activeClips(candidate).filter(k=>k.enabled!==false&&!k.hidden);
    const c=live.find(k=>k.id===clipId);
    if(!c)throw fault('请先显示要试播的片段。');
    const length=live.reduce((n,k)=>Math.max(n,k.start+k.duration),0);
    const cut=kind==='slip'||kind==='slide'?(side==='left'?c.start:c.start+c.duration):plan.cut;
    const [pre,post]=plan.overlap||[0,0];
    const pad=Math.min(Math.round(fps),Math.floor((6*fps-pre-post)/2));
    const fromFrame=Math.max(0,cut-pre-pad),toFrame=Math.min(length,cut+post+pad);
    const output=path.join(directory,'audition.mp4');
    await renderProject(previewProject(candidate,'proxy'),{directory,output,preview:true,window:{fromFrame,toFrame},signal});
    const bytes=await readFile(output);
    if(store.get(p.id).revision!==p.revision)throw fault('工程已更改，请重试。',409);
    return {fromFrame,toFrame,bytes};
  });
}

// Play the same short interval of two immutable revisions. This is a local
// audition, never a draft export or an attachment to the production thread.
export async function versionPreview(store,p,{previous,revision,frame},signal){
  if(!Number.isSafeInteger(previous)||previous<1||previous>=p.revision||
    ![previous,p.revision].includes(revision)||!Number.isSafeInteger(frame)||frame<0)
    throw fault('请选择本工程的两个版本和一个对照帧。',422);
  const before=store.revision(p.id,previous);
  const {fps}=p.profile,end=Math.min(endFrame(before),endFrame(p));
  if(fps!==before.profile.fps||frame>=end)throw fault('请选择两个版本都有的时间位置和相同帧率。',422);
  const width=Math.max(1,Math.round(fps*4));
  const fromFrame=Math.max(0,Math.min(frame-Math.floor(width/2),end-width)),toFrame=Math.min(end,fromFrame+width);
  const source=revision===previous?before:p;
  return scratch(store.paths(p.id).cache,async directory=>{
    signal?.throwIfAborted();
    const output=path.join(directory,'before-after.mp4');
    await renderProject(previewProject(source,'proxy'),{directory,output,preview:true,window:{fromFrame,toFrame},signal});
    const bytes=await readFile(output);
    if(store.get(p.id).revision!==p.revision)throw fault('工程已更改，请刷新再对照。',409);
    return {fromFrame,toFrame,bytes};
  });
}
