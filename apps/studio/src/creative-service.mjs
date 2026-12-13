import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {libraryUser,libraryPlan,libraryReuse,draftPin} from './creative-bank.mjs';
import {compileArtwork} from './kit-compile.mjs';
import {mediaSlot,scratch} from './media-runtime.mjs';
import {renderProjectFrame} from './media.mjs';

export async function creativeOperation(store,p,b,signal){
  const verify=()=>{
    signal?.throwIfAborted();
    if(b.baseRevision!==p.revision||store.get(p.id).revision!==p.revision)
      throw Object.assign(Error('工程版本已有变化，请刷新资源库。'),{status:409});
  };
  verify();
  if(b.part==='reuse')return {project:await libraryReuse(store,p,b,signal,false)};
  if(b.part==='apply'){
    const {ops,info}=libraryPlan(store,p,b,false);
    return {project:store.apply(p.id,p.revision,ops,'user'),info};
  }
  if(b.part==='preview'){
    const plan=b.ref?libraryPlan(store,p,b,false):
      compileArtwork(p,draftPin(b.kind,b.spec),b);
    if(!Number.isSafeInteger(b.frame)||b.frame<0||b.frame>=p.profile.fps*86400)
      throw Object.assign(Error('请指定要预览的工程帧。'),{status:422});
    const jpeg=await scratch(store.paths(p.id).cache,async directory=>{
      const draft=store.preview(p.id,p.revision,plan.ops,directory);
      // Suppress the reference layers only for a trial of their editable copy.
      const hide=new Set(Array.isArray(b.omit)?b.omit:[]);
      for(const c of draft.timeline.clips)if(hide.has(c.id)&&['graphic','caption'].includes(c.track))c.hidden=true;
      const output=path.join(directory,'sample.jpg');
      await mediaSlot(()=>renderProjectFrame(draft,{directory,output,frame:b.frame,signal,maxWidth:960}),signal);
      return readFile(output,{signal});
    });
    verify();return {jpeg};
  }
  const data=libraryUser(store,p,b);
  return b.part==='style'?{project:data}:{data};
}
