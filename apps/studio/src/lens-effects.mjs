import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createAss,assClock} from './text-tracks.mjs';
import {lensDefaults,lensEffects} from '../www/lens-effects.js';
import {rateText} from '../www/frame-clock.js';
import {viewportRect} from '../www/canvas-tools.js';

const num=n=>Number(n.toFixed(7));
const history=fx=>Math.max(1,Math.round((fx.strength??lensDefaults.strength)*7));
export function extraFrames(c){
  return (c.pictureEffects||[]).reduce((n,e)=>e.type==='motion-blur'?n+history(e):n,0);
}
const name=(i,j)=>'dust-'+i+'-'+j+'.ass';

export async function particleFiles(span,profile,work,signal){
  const layers=span.layers||[span.top,span.under];
  for(const [i,c] of layers.entries()){
    if(!c?.pictureEffects?.some(e=>e.type==='dust'))continue;
    const {width,height}=viewportRect(c.viewport,profile),fps=profile.fps;
    for(const [j,raw] of c.pictureEffects.entries()){
      if(raw.type!=='dust')continue;
      const e={...lensDefaults,offsetFrames:0,phaseFrames:0,...raw};
      const rows=[createAss([],{width,height,fps})],count=Math.round(10+e.strength*64);
      const hash=n=>{const x=Math.sin((e.seed+31)*617+n*78.233)*14528.523;return x-Math.floor(x);};
      const period=Math.max(3,Math.round(3*fps/e.speed));
      const start=c.start+e.offsetFrames-e.phaseFrames;
      const lo=Math.max(span.start-extraFrames(c),start+e.phaseFrames);
      const hi=Math.min(span.start+span.duration,start+e.phaseFrames+e.duration);
      for(let n=0;n<count;n++){
        const offset=Math.floor(hash(n+29)*period);
        for(let tick=start+offset+period*Math.floor((lo-start-offset)/period);tick<hi;tick+=period){
          // Keep the original endpoints of the particle trajectory across split/seek.
          const first=tick,last=tick+period,origin=start-period;
          const frac=f=>(f-tick)/period;
          const x=f=>Math.round(width*(hash(n)+.07*frac(f)));
          const y=f=>Math.round(height*(1.05-frac(f)*1.1));
          const r=Math.max(1,Math.round((.001+hash(n+4)*.008*e.radius)*width));
          const alpha=Math.round(255-190*e.strength*(.4+.6*hash(n+3))).toString(16).padStart(2,'0');
          const shape=Array.from({length:12},(_,k)=>Math.round(r*Math.cos(k*Math.PI/6))+' '+Math.round(r*Math.sin(k*Math.PI/6)));
          rows.push('Dialogue: 0,'+assClock(first-origin,fps)+','+assClock(last-origin,fps)+',Caption,,0,0,0,,{\\an5\\move('+
            [x(first),y(first),x(last),y(last)].join(',')+')\\1c&HBAEEFF&\\bord0\\shad0\\1a&H'+alpha+'&\\blur'+num(.55*r)+'\\p1}m '+
            shape[0]+' l '+shape.slice(1).join(' ')+' '+shape[0]);
        }
      }
      await writeFile(path.join(work,name(i,j)),rows.join('\n')+'\n',{signal});
    }
  }
}

// Only numeric, validated parameters and local compiler-generated labels
// reach the graph. Effect phase always uses the position before a split.
export function lensChain(c,first,profile,i){
  const effects=c.pictureEffects||[],depth=profile.master10?1023:255,fmt=profile.master10?'yuv422p10le':'yuv420p';
  const parts=[];
  for(const [j,fx] of effects.entries()){
    if(!Object.hasOwn(lensEffects,fx.type)||fx.strength===0)continue;
    const e={...lensDefaults,offsetFrames:0,phaseFrames:0,...fx},at=first-c.start-e.offsetFrames;
    const id='fx'+i+'_'+j,enabled=":enable='between(n+"+at+",0,"+(e.duration-1)+")'";
    const phase='((round(T*'+profile.fps+')+'+(at+e.phaseFrames)+')*'+num(e.speed/profile.fps)+')',strength=e.strength;
    const px=Math.max(1,Math.round(profile.width/100*strength));
    switch(e.type){
    case 'motion-blur':
      // tmix needs a complete window. Disable only the join, otherwise it
      // skips input frames while disabled and shortens the clip at the cut.
      parts.push(`split[${id}a][${id}b];[${id}b]tmix=frames=${1+history(e)},setpts=N[${id}m];[${id}a][${id}m]blend=all_opacity=0:shortest=1${enabled}`);break;
    case 'color-fringe':
      parts.push('chromashift=cbh='+px+':crh=-'+px+':edge=smear'+enabled);break;
    case 'bloom':{
      const sigma=num(Math.max(1,(.003+.025*e.radius)*Math.min(profile.width,profile.height)));
      parts.push(`split[${id}a][${id}b];[${id}b]gblur=sigma=${sigma}:steps=2[${id}b];[${id}a][${id}b]blend=c0_mode=screen:c0_opacity=${strength}:c1_opacity=1:c2_opacity=1:shortest=1${enabled}`);break;
    }
    case 'lens-blur':{
      const radius=Math.max(1,Math.min(64,Math.round(px*1.4))),w=profile.width,h=profile.height;
      const edge=`${depth}*clip((hypot(X/W-${e.x},Y/H-${e.y})-${e.radius*.65})*5,0,1)`;
      parts.push(`null[${id}a];nullsrc=s=${w}x${h}:r=${rateText(profile.fps)},format=${fmt},trim=end_frame=1,geq=lum='${edge}':cb='${edge}':cr='${edge}'[${id}map];[${id}a][${id}map]varblur=min_r=0:max_r=${radius}${enabled}`);
      break;
    }
    case 'scan':
    case 'light-sweep':{
      const expression=e.type==='scan'?`lum(X,Y)*(1-${num(.35*strength)}*(1+cos(Y*1.570796-${phase}*8)))`:
        `lum(X,Y)+${num(depth*.6*strength)}*exp(-pow((X/W+Y/H*.3+0.25-mod(${phase},2))/${num(.025+e.radius*.26)},2))`;
      parts.push(`geq=lum='clip(${expression},0,${depth})':cb='cb(X,Y)':cr='cr(X,Y)'${enabled}`);break;
    }
    case 'dust':{
      const period=Math.max(3,Math.round(3*profile.fps/e.speed));
      const shift=at+e.phaseFrames+period;
      // libass does not implement enable. Use a timed join so pre-roll is unaffected.
      parts.push(`split[${id}a][${id}b];[${id}b]setpts=N+${shift},ass=${name(i,j)},setpts=N[${id}m];[${id}a][${id}m]blend=all_opacity=0:shortest=1${enabled}`);break;
    }
    }
  }
  return parts.length?','+parts.join(','):'';
}
