import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createAss,assClock} from './text-tracks.mjs';
import {sample,localKeys} from '../www/envelopes.js';
import {polygonAt,hasPath} from '../www/mask-path.js';
import {maskLayers} from '../www/clip-automation.js';
import {rateText} from '../www/frame-clock.js';

// Vector commands at subpixel coordinates. libass rasterizes each pose
// directly in the matte stream. A 4K mask never creates a 4K file per frame.
export function outline(m,frame,w,h,dx=0,dy=0){
  const rad=(m.angle||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
  const points=m.shape==='polygon'?polygonAt(m,frame):m.shape==='rectangle'?[[0,0],[1,0],[1,1],[0,1]]:
    Array.from({length:96},(_,i)=>[.5+.5*Math.cos(i*Math.PI/48),.5+.5*Math.sin(i*Math.PI/48)]);
  return points.map(([px,py])=>{
    const x=(px-.5)*m.width*w,y=(py-.5)*m.height*h;
    return [w*(m.x+dx)+x*cos-y*sin,h*(m.y+dy)+x*sin+y*cos];
  });
}

export async function pathInput(inputs,c,rect,span,fps,work,signal){
  const {width:w,height:h}=rect,fx=localKeys(c,'maskX'),fy=localKeys(c,'maskY');
  const layers=maskLayers(c.mask),prefix='m'+randomUUID().replaceAll('-','');
  const graph=[];
  for(const [i,m] of layers.entries()){
    const name=prefix+i+'.ass',script=[createAss([],{width:w,height:h,fps})];
    const animated=hasPath(m)||fx.length||fy.length;
    const blur=Math.min(100,(m.feather||0)*Math.min(w,h)*.34);
    const style='{\\an7\\pos(0,0)\\bord0\\shad0\\1c&HFFFFFF&\\blur'+blur.toFixed(2)+'\\p4}';
    let last='',since=0;
    const flush=to=>{
      if(last)script.push('Dialogue: 0,'+assClock(since,fps)+','+assClock(to,fps)+',Caption,,0,0,0,,'+style+last);
      since=to;
    };
    for(let n=0;n<(animated?span.duration:1);n++){
      if(!(n%120)){signal?.throwIfAborted();await new Promise(resolve=>setImmediate(resolve));}
      const f=span.start+n-c.start;
      const points=outline(m,f,w,h,sample(fx,f)/100,sample(fy,f)/100);
      const pairs=points.map(([x,y])=>Math.round(x*8)+' '+Math.round(y*8));
      const shape='m 0 0 l 0 0 m '+pairs[0]+' l '+pairs.slice(1).join(' ')+' '+pairs[0];
      if(shape!==last){flush(n);last=shape;}
    }
    flush(span.duration);
    await writeFile(path.join(work,name),script.join('\n')+'\n',{signal});
    const invert=!!m.invert!==(m.op==='subtract');
    graph.push('color=c=black:s='+w+'x'+h+':r='+rateText(fps)+',trim=end_frame='+span.duration+
      ',ass='+name+',format=gray'+(invert?',negate':'')+'[mask'+i+']');
    if(i){
      const mode=({intersect:'multiply',subtract:'multiply',add:'screen',exclude:'exclusion'})[m.op];
      graph.push('[mask0][mask'+i+']blend=all_mode='+mode+':shortest=1[mask0]');
    }
  }
  graph.push('[mask0]null[out0]');
  inputs.push('-f','lavfi','-i',graph.join(';'));
}
