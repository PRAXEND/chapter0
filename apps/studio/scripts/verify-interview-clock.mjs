// macOS integration. Uses only the installed local speech voice, Whisper
// model and Studio media tools. No network, microphone or account access.
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as media from '../src/media.mjs';
import * as audio from '../src/audio.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {createStore} from '../src/project.mjs';
import {createDirector} from '../src/production.mjs';

const temp=await mkdtemp(path.join(os.tmpdir(),'studio-sync-interview-'));
const store=createStore(path.join(temp,'data'),media),profile={width:320,height:180,fps:24};
const director=createDirector({store,media,audio,client:{async close(){}}});
try{
  assert.ok((await audio.audioCapabilities()).transcription,'First install the local Whisper model and runtime.');
  const ff=await requiredTool('ffmpeg'),speech=path.join(temp,'test.aiff');
  execFileSync('/usr/bin/say',['-v',process.argv[2]||'Tingting','-o',speech,'今天我们做一个小实验。请注意观察画面里的变化，听到提示音以后，记下屏幕上的数字。']);
  const duration=Math.ceil((await media.probeMedia(speech)).duration)+2;
  for(const shift of [-.5,.5]){
    const name=shift<0?'lead':'lag',source=path.join(temp,name+'.mov');
    execFileSync(ff,[...ffBase,'-itsoffset',String(Math.max(0,-shift)),'-f','lavfi','-i','testsrc2=s=320x180:r=24:d='+duration,
      '-itsoffset',String(Math.max(0,shift)),'-i',speech,'-map','0:v:0','-map','1:a:0','-c:v','libx264','-c:a','pcm_s16le','-ar','48000',source]);
    const {id}=store.create({mode:'interview',profile,settings:{voiceMode:'original'}});
    const a=await store.addAsset(id,source);
    assert.equal(a.audioStart,shift);
    const raw=await audio.transcribe(a.path,{directory:temp});
    const rows=await director.transcribe(id,{assetId:a.id});
    const spoken=raw.filter(r=>r.end+shift>0&&r.start+shift<a.duration);
    assert.ok(spoken.length);
    assert.deepEqual(rows.map(({start,end})=>[start,end]),spoken.map(r=>[Math.max(0,r.start+shift),Math.min(a.duration,r.end+shift)]));
    const sentence=rows[0],request={assetId:a.id,utteranceId:sentence.id};
    const p=await director.restoreUtterance(id,{...request,baseRevision:store.get(id).revision});
    const video=p.timeline.clips.find(c=>c.track==='video'),caption=p.timeline.clips.find(c=>c.track==='caption');
    assert.equal(video.sourceIn,Math.round(sentence.start*profile.fps));
    assert.deepEqual([video.start,video.duration],[caption.start,caption.duration]);
    assert.equal(caption.text,sentence.text);
    assert.equal((await director.restoreUtterance(id,{...request,baseRevision:p.revision})).revision,p.revision);
    const output=path.join(temp,name+'.mp4');
    const exportInfo=await media.renderProject(p,{directory:temp,output});
    assert.equal(exportInfo.frames,video.duration);
    assert.ok((await readFile(exportInfo.srtPath,'utf8')).includes(sentence.text));
    const decoded=execFileSync(ff,[...ffBase,'-xerror','-i',output,'-map','0:a:0','-ar','16000','-ac','1','-f','s16le','pipe:1']);
    let peak=0;
    for(let i=0;i<decoded.length;i+=2)peak=Math.max(peak,Math.abs(decoded.readInt16LE(i)));
    assert.ok(peak>250,'restored line is silent');
    console.log(JSON.stringify({audioStart:a.audioStart,videoStart:a.videoStart||0,rows:rows.length,
      textChars:caption.text.length,sourceIn:video.sourceIn,frames:exportInfo.frames,peak}));
  }
}finally{
  await director.close();store.close();await rm(temp,{recursive:true,force:true});
}
