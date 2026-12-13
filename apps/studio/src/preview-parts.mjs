import {lstat,link,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';

// Immutable file links avoid a second video encode and do not copy large
// picture files. Never read the old audio stream from a video link. Check
// stored hashes before reuse, including on a reopen.
export const partFile=/^(?:(?:picture|paper)-[\da-f]{64}\.mp4|mix-[\da-f]{64}\.wav)(\.sha256)?$/;
export function previewParts(folder,picture,mix,fileHash,signal,renderer=''){
  function part(name){
    const file=path.join(folder,name),label=file+'.sha256';
    async function get(){
      try{
        const info=await lstat(file);
        if(!info.isFile()||!info.size||!(await lstat(label)).isFile())return;
        const hash=await readFile(label,'utf8');
        if(hash===await fileHash(file,{signal}))return file;
      }catch{signal?.throwIfAborted();}
    }
    async function publish(source,proof){
      const tmp=path.join(folder,'.part-'+randomUUID());
      signal?.throwIfAborted();
      try{
        const sha=proof||await fileHash(source,{signal});
        await link(source,tmp);
        await writeFile(tmp+'.sha256',sha,{flag:'wx',mode:0o600});
        signal?.throwIfAborted();
        await rename(tmp,file);
        await rename(tmp+'.sha256',label);
      }catch{
        // ENOSPC, unsupported links or a purge must not lose the live preview.
        signal?.throwIfAborted();
      }finally{
        for(const item of [tmp,tmp+'.sha256'])await unlink(item).catch(()=>{});
      }
    }
    return {get,publish};
  }
  // Only the generated texture can survive a change in copy. Its key
  // includes the renderer and exact drawing instructions, never a user ID.
  const paper=input=>part('paper-'+createHash('sha256').update(renderer).update(input).digest('hex')+'.mp4');
  return {picture:part('picture-'+picture+'.mp4'),mix:part('mix-'+mix+'.wav'),paper};
}

// Names are derived from the edit, not from the bytes written to disk. Keep
// the proof beside the playable MP4, JPEG or fragment. A matching file stat
// avoids hashing it on every WebKit range request. Always recheck on reopen.
export function previewProofs(hashFile){
  const known=new Map();
  async function generation(file){
    const s=await lstat(file,{bigint:true});
    return s.isFile()&&s.size>0n?[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/'):null;
  }
  function remember(file,stamp){
    known.set(file,stamp);
    if(known.size>1024)known.delete(known.keys().next().value);
  }
  async function seal(file,proof,signal){
    const stamp=await generation(file);
    if(!stamp)throw Error('预览文件未生成。');
    const digest=proof||await hashFile(file,{signal});
    signal?.throwIfAborted();
    const tmp=file+'.'+randomUUID();
    try{
      await writeFile(tmp,digest,{flag:'wx',mode:0o600});
      await rename(tmp,file+'.sha256');
    }catch{
      // The current process can still play a complete render on a full disk.
      // On reopen, a missing or stale receipt forces a new render.
      await unlink(tmp).catch(()=>{});
    }
    if(await generation(file)!==stamp)throw Error('预览已更改，请重新定位。');
    remember(file,stamp);
  }
  async function valid(file,signal){
    signal?.throwIfAborted();
    try{
      const stamp=await generation(file);
      if(!stamp)return false;
      if(known.get(file)===stamp)return true;
      const label=file+'.sha256',info=await lstat(label);
      if(!info.isFile()||info.size!==64)return false;
      const expected=await readFile(label,'utf8');
      if(expected!==await hashFile(file,{signal})||stamp!==await generation(file))return false;
      remember(file,stamp);
      return true;
    }catch{signal?.throwIfAborted();return false;}
  }
  return {seal,valid};
}
