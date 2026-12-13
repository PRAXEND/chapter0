import {availableParallelism} from 'node:os';
import path from 'node:path';
import {link,symlink,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {portraitScript,portraitSheets} from './presentation.mjs';
import {ffBase,run} from './media-runtime.mjs';
import {baseText,rateText} from '../www/frame-clock.js';

export async function writePaper(work,project,layout,from,to,total){
  await symlink(fileURLToPath(new URL('./fonts',import.meta.url)),path.join(work,'fonts'));
  await writeFile(path.join(work,'portrait.ass'),portraitScript(project,layout,from,to,total));
}

// libass rasterises all six animated path groups on one thread. A single
// busy filter can take longer than the window itself. Divide only this
// deterministic layer, under the existing media slot, while picture, sound
// and JSX are being prepared. Keep the text out of the texture cache.
export async function withPortraitPaper({work,project,layout,from,to,total,ffmpeg,signal,parts},compose){
  const {width,height,fps}=project.profile,length=to-from;
  const count=Math.min(3,availableParallelism()-1,Math.floor(length/12));
  if(!layout||count<2||width*height>1080*1920||length>3600||
    process.env.VIDEO_STUDIO_SERIAL_PAPER==='1')return compose();
  const {header,pattern,copy}=portraitSheets(project,layout,from,to,total);
  await symlink(fileURLToPath(new URL('./fonts',import.meta.url)),path.join(work,'fonts'));
  await Promise.all([
    writeFile(path.join(work,'portrait.ass'),header+pattern+copy),
    writeFile(path.join(work,'paper-animation.ass'),header+pattern),
    writeFile(path.join(work,'paper-type.ass'),header+copy)
  ]);
  const controller=new AbortController();
  const cancel=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const files=Array.from({length:count},(_,i)=>'paper-'+i+'.mp4');
  const jobs=files.map(async (file,i)=>{
    const begin=from+Math.floor(i*length/count);
    const end=from+Math.floor((i+1)*length/count);
    const receipt=parts?.paper?.(JSON.stringify([width,height,fps,begin,end,header,pattern]));
    const output=path.join(work,file);
    if(receipt){
      const cached=await receipt.get();
      if(cached){
        try{await link(cached,output);return;}
        catch{cancel.throwIfAborted();}
      }
    }
    const timing='settb='+baseText(fps)+',setpts=N+'+begin+',ass=paper-animation.ass,setpts=N';
    await run(ffmpeg,[...ffBase,'-f','lavfi','-i','color=c=0x030405:s='+width+'x'+height+':r='+rateText(fps),
      '-vf',timing,'-frames:v',String(end-begin),'-an','-threads','1','-c:v','libx264',
      '-preset','ultrafast','-qp','0','-pix_fmt','yuv420p',file],{cwd:work,signal:cancel});
    if(!cancel.aborted)await receipt?.publish(output);
  });
  const ready=Promise.allSettled(jobs).then(async results=>{
    // Failed or unavailable optimizations use the original, unsplit ASS
    // graph. The caller checks cancellation before starting the final mux.
    if(cancel.aborted||results.some(r=>r.status==='rejected'))return [];
    try{
      const list=['ffconcat version 1.0',...files.map(name=>'file '+name),''].join('\n');
      await writeFile(path.join(work,'paper.ffconcat'),list);
      return ['-protocol_whitelist','file','-f','concat','-safe','1','-threads','1','-i','paper.ffconcat'];
    }catch{return [];}
  });
  try{return await compose(ready);}
  finally{
    controller.abort();
    await ready;
  }
}
