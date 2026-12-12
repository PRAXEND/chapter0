import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {addToBus,reserveMix} from '../src/mix-bus.mjs';

test('one minute of 160 cuts uses one bounded bus, retains stereo sample offsets and sums overlaps',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'mix-bus-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const bus=path.join(dir,'bus.f32'),chunk=path.join(dir,'part.f32');
  const samples=60*48000,step=samples/160;
  const tone=Buffer.alloc(step*8);
  for(let i=0;i<step;i++){tone.writeFloatLE(.75,i*8);tone.writeFloatLE(-.5,i*8+4);}
  await writeFile(chunk,tone);
  await reserveMix(dir,samples,1,samples);
  for(let i=0;i<160;i++)await addToBus(bus,chunk,samples,step*i,step,!i);
  assert.equal((await readdir(dir)).length,2);
  assert.equal((await stat(bus)).size,8*samples);
  await writeFile(chunk,Buffer.concat([tone,tone,tone]));
  await addToBus(bus,chunk,samples,97,step*3,false);
  const output=await readFile(bus);
  for(const i of [0,96,97,32800,step*3+96,step*3+97,samples-1]){
    const factor=i>=97&&i<step*3+97?2:1;
    assert.equal(output.readFloatLE(i*8),factor*.75);
    assert.equal(output.readFloatLE(i*8+4),-factor*.5);
  }
  await assert.rejects(addToBus(bus,chunk,samples,5,step,false,AbortSignal.abort()),{name:'AbortError'});
  await assert.rejects(reserveMix(dir,Number.MAX_SAFE_INTEGER,3,1),/磁盘空间/);
});
