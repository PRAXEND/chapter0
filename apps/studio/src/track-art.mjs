import {sourceTimestamp} from '../www/frame-clock.js';
import path from 'node:path';
import {mkdir, rename, rm, stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {ffBase, inputArgs, requiredTool, run} from './media-runtime.mjs';
import {fault} from './project.mjs';

// Immutable source media can share thumbnails between trims and project revisions.
export function trackArtwork() {
  const pending = new Map();
  let tail = Promise.resolve();
  const controller=new AbortController(),{signal}=controller;
  artwork.close=()=>{controller.abort();return tail;};
  return artwork;
  async function artwork(cache, asset, type, milliseconds) {
    signal.throwIfAborted();
    const wave = type === 'waveform',poster=type==='poster';
    if (wave ? !asset.hasAudio : !['video','image'].includes(asset.kind)) throw fault('素材没有此轨道的预览。',404);
    if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) throw fault('无效的原片时间。');
    const at = wave || asset.kind === 'image' ? 0 : Math.min(Math.round(milliseconds/100)*100, Math.max(0,Math.floor((asset.duration-.12)*1000)));
    const seek=sourceTimestamp(asset,at/1000);
    const directory=path.join(cache,'track-art-v1');
    const file=path.join(directory,asset.sha256+'-'+(wave?'peak-v2':type)+'-'+(wave?0:Math.round(seek*1000))+(wave?'.png':'.jpg'));
    if ((await stat(file).catch(()=>null))?.size) return file;
    signal.throwIfAborted();
    if (pending.has(file)) return pending.get(file);
    if (pending.size >= 160) throw fault('轨道缩略图正在载入。',503);
    const build = async () => {
      signal.throwIfAborted();
      await mkdir(directory,{recursive:true});
      const temp=path.join(directory,randomUUID()+path.extname(file));
      try {
        const ffmpeg=await requiredTool('ffmpeg');
        const rate=Math.max(32, Math.min(3000, Math.floor(3000000/Math.max(1,asset.duration))));
        // Rectify each channel before downsampling so high-frequency or
        // opposite-phase sounds do not appear as silence in the editor.
        const lag=Math.round((asset.audioStart||0)*rate),samples=Math.ceil(asset.duration*rate);
        const envelope=['aformat=channel_layouts=stereo',"aeval='max(abs(val(0)),abs(val(1)))':c=mono",'aresample='+rate,
          ...(lag>0?['adelay='+lag+'S:all=1']:lag<0?['atrim=start_sample='+(-lag)]:[]),
          'apad=whole_len='+samples,'atrim=end_sample='+samples,
          'showwavespic=s=1600x64:colors=white:draw=full:scale=sqrt:filter=peak'];
        const args=wave ? [...inputArgs(asset.path),'-filter_complex','[0:a:0]'+envelope.join(',')+'[v]','-map','[v]'] :
          [...(seek?['-ss',String(seek)]:[]),...inputArgs(asset.path),'-map','0:v:0','-vf',poster?'scale=480:306:force_original_aspect_ratio=decrease':'scale=112:56:force_original_aspect_ratio=increase,crop=112:56','-q:v',poster?'3':'5'];
        await run(ffmpeg,[...ffBase,...args,'-frames:v','1','-threads','1',temp],{signal});
        signal.throwIfAborted();
        await rename(temp,file);return file;
      } finally {await rm(temp,{force:true});}
    };
    const work=tail.then(build);
    tail=work.catch(()=>{});
    pending.set(file,work);
    try{return await work;}finally{pending.delete(file);}
  };
}
