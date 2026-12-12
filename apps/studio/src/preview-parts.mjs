import {lstat,link,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

// Immutable file links avoid a second video encode and do not copy large
// picture files. Never read the old audio stream from a video link. Check
// persistent hashes after a reopen or a change to the file generation.
export const partFile=/^(?:picture-[\da-f]{64}\.mp4|mix-[\da-f]{64}\.wav)(\.sha256)?$/;
export function previewParts(folder,picture,mix,fileHash,signal){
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
  return {picture:part('picture-'+picture+'.mp4'),mix:part('mix-'+mix+'.wav')};
}
