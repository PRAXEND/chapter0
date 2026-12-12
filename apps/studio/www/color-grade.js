export const bands={red:['红',0],orange:['橙',30],yellow:['黄',60],green:['绿',120],cyan:['青',180],blue:['蓝',240],violet:['紫',285],pink:['洋红',320]};
export const wheels={shadow:'阴影',mid:'中间调',high:'高光'};
export const channels={rgb:'亮度',r:'红',g:'绿',b:'蓝'};
export const identity=[0,.25,.5,.75,1];
export const looks={
  clean:['原色',{}],
  film:['暖调胶片',{curves:{rgb:[.055,.237,.515,.802,.97]},wheels:{shadow:[-5,2,7],high:[8,3,-4]},bands:{blue:[-8,-18,0],green:[-12,-14,0]}}],
  dusk:['蓝调时刻',{curves:{rgb:[.015,.208,.49,.78,1]},wheels:{mid:[-6,0,10],shadow:[-4,2,10]},bands:{blue:[-10,17,-6],cyan:[4,14,0]}}],
  coast:['海岸',{wheels:{high:[9,4,-4],shadow:[-11,5,6]},bands:{blue:[-15,18,-8],green:[8,-25,5],orange:[-4,12,4]}}],
  silver:['银盐黑白',{mono:true,curves:{rgb:[.018,.18,.49,.817,.993]}}],
  soft:['柔光',{curves:{rgb:[.07,.31,.55,.765,.954]},wheels:{mid:[5,2,3]}}],
};
const isObject=x=>x&&typeof x==='object'&&!Array.isArray(x);
const range=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
export function validLook(look){
  if(!isObject(look)||Object.keys(look).some(key=>!['lut','strength','curves','wheels','bands','mono'].includes(key)))return false;
  if(look.lut!==undefined&&(typeof look.lut!=='string'||!/^[0-9a-f]{64}$/.test(look.lut)))return false;
  if(look.mono!==undefined&&typeof look.mono!=='boolean'||!range(look.strength??100,0,100))return false;
  for(const [field,values] of [['wheels',wheels],['bands',bands],['curves',channels]]){
    if(look[field]===undefined)continue;
    if(!isObject(look[field]))return false;
    for(const [key,v] of Object.entries(look[field])){
      if(!Object.hasOwn(values,key)||!Array.isArray(v)||v.length!==(field==='curves'?5:3))return false;
      if(field==='curves'?!v.every(n=>range(n,0,1)):!v.every(n=>range(n,-100,100)))return false;
    }
  }
  return true;
}
export const sat=x=>Math.min(1,Math.max(0,x));
export function curve(points,x){
  if(!points)return x;
  const f=sat(x)*4,i=Math.min(3,Math.floor(f));
  return points[i]+(points[i+1]-points[i])*(f-i);
}
function tune(rgb,controls){
  const [r,g,b]=rgb,min=Math.min(r,g,b),max=Math.max(r,g,b),d=max-min;
  if(d<1e-7)return rgb;
  let l=(min+max)/2,s=d/(1-Math.abs(2*l-1));
  const hue=(max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)*60;
  let h=hue,light=0,satShift=0;
  for(const [center,v] of controls){
    const gap=Math.abs((hue-center+540)%360-180),weight=Math.max(0,1-gap/40);
    h+=v[0]*weight;satShift+=v[1]*weight/100;light+=v[2]*weight/200;
  }
  s=sat(s*(1+satShift));l=sat(l+light);
  const a=s*Math.min(l,1-l);
  return [0,8,4].map(n=>{const k=(n+h/30+24)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));});
}
export function grading(look,lut){
  if(!validLook(look))throw Error('调色选择或曲线值无效。');
  const controls=Object.entries(look.bands||{}).map(([key,v])=>[bands[key][1],v]);
  const mix=(look.strength??100)/100,curves=look.curves;
  return input=>{
    let rgb=lut?lut(input).map(sat):input;
    if(controls.length)rgb=tune(rgb,controls);
    const lum=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
    if(look.mono)rgb=[lum,lum,lum];
    if(look.wheels){
      const {shadow,mid,high}=look.wheels;
      rgb=rgb.map((v,i)=>sat(v+((shadow?.[i]||0)*(1-lum)**2+(mid?.[i]||0)*4*lum*(1-lum)+(high?.[i]||0)*lum**2)/200));
    }
    if(curves)rgb=rgb.map((v,i)=>curve(curves['rgb'[i]],curve(curves.rgb,v)));
    return rgb.map((v,i)=>sat(input[i]+(v-input[i])*mix));
  };
}
