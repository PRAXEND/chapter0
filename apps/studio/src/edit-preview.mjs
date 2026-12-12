import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {precisionPlan} from '../www/precision.js';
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
