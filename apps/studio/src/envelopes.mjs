import {rateText} from '../www/frame-clock.js';
import {mergeAlpha} from './adjustments.mjs';
import {handles,localKeys,sample} from '../www/envelopes.js';

// FFmpeg has no cubic-bezier helper. Solve x(t) with bounded bisection.
// Registers are private to this expression and reset for every evaluation.
const n=x=>String(Number(x.toFixed(8)));
export function bezierExpression(x,[x1,y1,x2,y2]){
  const cubic=(a,b)=>'(ld(4)*('+n(3*a)+'+ld(4)*('+n(3*b-6*a)+'+ld(4)*'+n(1-3*b+3*a)+')))';
  return '(st(0,'+x+');st(1,0);st(2,1);st(3,0);while(lt(ld(3),19),st(4,(ld(1)+ld(2))/2);'+
    'if(lt('+cubic(x1,x2)+',ld(0)),st(1,ld(4)),st(2,ld(4)));st(3,ld(3)+1));'+
    'if(lte(ld(0),0),0,if(gte(ld(0),1),1,'+cubic(y1,y2)+')))';
}
export function expression(c,key,clock,start){
  const keys=localKeys(c,key);
  if(keys.length===1)return n(keys[0].value);
  const f='('+clock+'+'+(start-c.start)+')';
  let out=n(keys.at(-1).value);
  for(let i=keys.length-2;i>=0;i--){
    const a=keys[i],b=keys[i+1];
    const t='(('+f+'-('+a.frame+'))/'+(b.frame-a.frame)+')';
    let piece=n(a.value);
    if(a.ease!=='hold'&&a.value!==b.value){
      const [u,v]=handles(a),delta=b.value-a.value;
      const poly=a.ease==='custom'&&a.handles.length===4?bezierExpression(t,a.handles):a.ease==='linear'||!a.ease?t:
        '('+t+'*('+n(3*u)+'+'+t+'*('+n(3*v-6*u)+'+'+t+'*'+n(1-3*v+3*u)+')))';
      piece+='+'+n(delta)+'*'+poly;
    }
    out='if(lt('+f+','+b.frame+'),'+piece+','+out+')';
  }
  return 'if(lt('+f+','+keys[0].frame+'),'+n(keys[0].value)+','+out+')';
}
export function animatedLayer(chains,c,i,source,rect,span,fps,master10=false){
  const env=c.envelope;
  let x=rect.x,y=rect.y;
  if(!env)return {source,x,y};
  const prop=(key,t)=>span.duration===1?n(sample(localKeys(c,key),span.start-c.start)):expression(c,key,t,span.start);
  if(env.opacity){
    // Compute only four samples per frame and scale the resulting plane. This
    // avoids evaluating a curve for every full-resolution pixel.
    chains.push(`[${source}]format=${master10?'yuva422p10le':'yuva420p'},split[color${i}][existing${i}]`,
      `[existing${i}]alphaextract[original${i}]`,
      `nullsrc=s=2x2:r=${rateText(fps)},format=gray,geq=lum='round(2.55*(${prop('opacity','N')}))',scale=${rect.width}:${rect.height}:flags=neighbor,format=gray[amount${i}]`,
      `[original${i}][amount${i}]blend=all_mode=multiply:shortest=1[matte${i}]`);
    mergeAlpha(chains,'color'+i,'matte'+i,'alpha'+i,master10,true);
    source='alpha'+i;
  }
  if(env.rotation){
    chains.push(`[${source}]format=${master10?'yuva422p10le':'yuva420p'},rotate=angle='(${prop('rotation','n')})*PI/180':fillcolor=black@0:bilinear=1[rotated${i}]`);
    source='rotated'+i;
  }
  if(env.scale){
    const scale=prop('scale','n');
    const a="max(2,round(iw*("+scale+")/200)*2)";
    const b="max(2,round(ih*("+scale+")/200)*2)";
    chains.push(`[${source}]scale=w='${a}':h='${b}':eval=frame:flags=bicubic,setsar=1[scaled${i}]`);
    source='scaled'+i;
    x+='+'+rect.width+'/2-overlay_w/2';
    y+='+'+rect.height+'/2-overlay_h/2';
  }
  if(env.offsetX)x="'"+x+"+main_w*("+prop('offsetX','n-1')+")/100'";
  if(env.offsetY)y="'"+y+"+main_h*("+prop('offsetY','n-1')+")/100'";
  return {source,x,y};
}
export function volumeFilter(c,fps,first){
  const db=expression(c,'volume','t*'+fps,first);
  return "asetnsamples=n=240:p=0,volume='pow(10,("+db+")/20)':eval=frame";
}
