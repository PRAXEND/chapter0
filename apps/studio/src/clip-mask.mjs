import {baseText,rateText} from '../www/frame-clock.js';
import {createHash} from 'node:crypto';
import {stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathInput} from './path-matte.mjs';
import {hasPath,polygonAt} from '../www/mask-path.js';
import {expression} from './envelopes.mjs';
import {inputArgs} from './media-runtime.mjs';
import {sample as interpolate,localKeys} from '../www/envelopes.js';
import {validateMask,maskLayers} from '../www/clip-automation.js';

// Express the feather in pixels relative to the shorter dimension of the current pane.
function singleMask(mask,width,height,frame){
  const cx=mask.x*width,cy=mask.y*height,rx=mask.width*width/2,ry=mask.height*height/2;
  const feather=Math.max(1,(mask.feather??0)*Math.min(width,height));
  const rad=(mask.angle||0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
  const points=polygonAt(mask,frame)?.map(([x,y])=>[(x*2-1)*rx,(y*2-1)*ry]);
  const segments=points?.map(([ax,ay],i)=>{
    const [bx,by]=points[(i+1)%points.length],dx=bx-ax,dy=by-ay;
    return {ax,ay,dx,dy,by,den:Math.max(1e-12,dx*dx+dy*dy)};
  });
  return (x,y)=>{
    const dx=(x-cx)*cos+(y-cy)*sin,dy=(y-cy)*cos-(x-cx)*sin;
    let edge;
    if(segments){
      if(Math.abs(dx)>rx+feather||Math.abs(dy)>ry+feather)return mask.invert?1:0;
      let dist=Infinity,inside=false;
      for(const s of segments){
        if((s.ay>dy)!==(s.by>dy)&&dx<s.ax+(dy-s.ay)*s.dx/s.dy)inside=!inside;
        const vx=dx-s.ax,vy=dy-s.ay,t=Math.max(0,Math.min(1,(vx*s.dx+vy*s.dy)/s.den));
        const ax=vx-t*s.dx,ay=vy-t*s.dy;dist=Math.min(dist,ax*ax+ay*ay);
      }
      edge=(inside?1:-1)*Math.sqrt(dist);
    }else edge=mask.shape==='ellipse'?(1-Math.sqrt((dx/rx)**2+(dy/ry)**2))*Math.min(rx,ry):Math.min(rx-Math.abs(dx),ry-Math.abs(dy));
    const alpha=Math.max(0,Math.min(1,.5+edge/feather));
    return mask.invert?1-alpha:alpha;
  };
}
export function maskSampler(mask,width,height,frame=0){
  const [first,...rest]=maskLayers(mask).map(m=>({op:m.op,at:singleMask(m,width,height,frame)}));
  if(!rest.length)return first.at;
  return (x,y)=>{
    let a=first.at(x,y);
    for(const layer of rest){
      const b=layer.at(x,y);
      if(layer.op==='intersect')a*=b;
      else if(layer.op==='subtract')a*=1-b;
      else if(layer.op==='exclude')a=a*(1-b)+(1-a)*b;
      else a=a+b*(1-a);
    }
    return a;
  };
}
export async function writeMask(mask,width,height,work,signal,plane={}){
  validateMask(mask);
  const {w=width,h=height,left=0,top=0}=plane;
  const hash=createHash('sha256').update(JSON.stringify([mask,width,height,w,h,left,top])).digest('hex');
  const file=path.join(work,'mask-'+hash+'.pgm');
  if(await stat(file).catch(()=>false))return file;
  const header=Buffer.from('P5\n'+w+' '+h+'\n255\n'),pixels=Buffer.allocUnsafe(header.length+w*h);
  header.copy(pixels);
  const sample=maskSampler(mask,width,height);
  for(let y=0;y<h;y++){
    if((y&63)===0){signal?.throwIfAborted();await new Promise(resolve=>setImmediate(resolve));}
    let i=header.length+y*w;
    for(let x=0;x<w;x++)pixels[i++]=Math.round(255*sample(x+.5-left,y+.5-top));
  }
  await writeFile(file,pixels,{signal});return file;
}

// QA uses rectangular sample regions. Only credit a cell if all its probes can see
// that source through the higher mattes. Rendered alpha itself remains pixel-accurate.
export function exposedMaskRegions(shots,profile,normalized,at){
  const n=24,stack=shots.map(shot=>{
    const r=normalized(shot.clip.viewport,profile);
    const w=(profile?.width||1080)*r.width,h=(profile?.height||1080)*r.height;
    const value=(k,def=0)=>interpolate(localKeys(shot.clip,k),(at??shot.clip.start)-shot.clip.start,def);
    const gain=((shot.clip.pictureAdjust?.opacity??100)/100)*(value('opacity',100)/100);
    const tx=value('offsetX')/100,ty=value('offsetY')/100,rad=-value('rotation')*Math.PI/180;
    const cos=Math.cos(rad),sin=Math.sin(rad),scale=value('scale',100)/100;
    const sample=shot.clip.mask&&maskSampler(shot.clip.mask,w,h,(at??shot.clip.start)-shot.clip.start);
    const mx=value('maskX')*w/100,my=value('maskY')*h/100;
    return {shot,regions:[],at(x,y){
      const dx=((x-r.x-tx)/r.width-.5)/scale+.5,dy=((y-r.y-ty)/r.height-.5)/scale+.5;
      if(dx<0||dy<0||dx>1||dy>1)return 0;
      const u=(dx-.5)*w,v=(dy-.5)*h,px=u*cos-v*sin+w/2,py=u*sin+v*cos+h/2;
      return px<0||py<0||px>w||py>h?0:gain*(sample?sample(px-mx,py-my):1);
    }};
  });
  for(let y=0;y<n;y++){
    const runs=stack.map(()=>null);
    for(let x=0;x<=n;x++){
      const points=[[.05,.05],[.95,.05],[.5,.5],[.05,.95],[.95,.95]],transmission=points.map(()=>1);
      for(let i=stack.length-1;i>=0;i--){
        const layer=stack[i],visible=x<n&&points.map(([a,b],j)=>{
          const opacity=layer.at((x+a)/n,(y+b)/n),weight=transmission[j]*opacity;
          // Keyed pixels are unknown until composition. Do not credit an unverified foreground
          // or the area beneath it as proof of an action.
          transmission[j]*=1-opacity;
          const adj=layer.shot.clip.pictureAdjust;
          return !adj?.keyColor&&(!adj?.blend||adj.blend==='normal')&&weight>=.1;
        }).every(Boolean);
        if(visible&&runs[i]===null)runs[i]=x;
        if(!visible&&runs[i]!==null){
          const start=runs[i],previous=layer.regions.findLast(r=>r.x===start&&r.width===x-start&&r.y+r.height===y);
          if(previous)previous.height++;else layer.regions.push({x:start,y,width:x-start,height:1});
          runs[i]=null;
        }
      }
    }
  }
  return stack.filter(s=>s.regions.length).map(({shot,regions})=>({shot,regions:regions.map(r=>({x:r.x/n,y:r.y/n,width:r.width/n,height:r.height/n}))}));
}

// A static matte remains one PGM. A moving matte also needs just one
// image, extended only by its excursion. FFmpeg moves a crop across that
// plane. Drawing outside the original window matters for inverted masks
// and feathered edges as well as shapes that start off-screen.
export async function matteInput(chains,inputs,c,i,index,rect,span,fps,work,signal,master10=false){
  if(!c.mask)return;
  const {width,height}=rect;
  if(maskLayers(c.mask).some(hasPath)){
    await pathInput(inputs,c,rect,span,fps,work,signal);
    return;
  }
  if(!c.envelope?.maskX&&!c.envelope?.maskY){
    if(master10)inputs.push('-loop','1','-framerate',rateText(fps));
    inputs.push(...inputArgs(await writeMask(c.mask,width,height,work,signal)));
    return;
  }
  const axis=(key,size)=>{
    const keys=localKeys(c,key);
    if(!keys.length)return {start:0,size,origin:0};
    const first=span.start-c.start,last=first+span.duration-1;
    const at=f=>Math.round(interpolate(keys,f)*size/100);
    const a=at(first),b=at(last);
    if(first===last)return {start:a,size,origin:0};
    // For non-monotone eases include both bracketing values. The handles
    // are inside [0,1], so the cubic cannot leave this convex interval.
    const left=Math.max(0,keys.findLastIndex(p=>p.frame<=first));
    const right=keys.findIndex(p=>p.frame>=last);
    const all=keys.slice(left,right<0?undefined:right+1).map(p=>p.value*size/100);
    const start=Math.ceil(Math.max(...all,a,b));
    const finish=Math.floor(Math.min(...all,a,b));
    if(start===finish)return {start,size,origin:0};
    return {start,size:size+start-finish,origin:start+'-round(('+expression(c,key,'n',span.start)+')*'+size+'/100)'};
  };
  const x=axis('maskX',width),y=axis('maskY',height);
  const file=await writeMask(c.mask,width,height,work,signal,{w:x.size,h:y.size,left:x.start,top:y.start});
  inputs.push(...(master10&&x.size===width&&y.size===height?['-loop','1']:[]),'-framerate',rateText(fps),...inputArgs(file));
  if(x.size===width&&y.size===height)return;
  const label='movingMatte'+i;
  chains.push(`[${index}:v]format=gray,loop=loop=-1:size=1:start=0,settb=${baseText(fps)},setpts=N,`+
    `crop=w=${width}:h=${height}:x='${x.origin}':y='${y.origin}':exact=1[${label}]`);
  return label;
}
