export const lensEffects={
  bloom:'高光柔辉','light-sweep':'光带扫过','lens-blur':'景深散焦','motion-blur':'运动拖影',
  dust:'漂浮微粒',scan:'扫描纹理','color-fringe':'色散'
};
const controls=['strength','radius','x','y','seed','speed'];
export const lensDefaults={strength:.52,radius:.33,x:.5,y:.5,seed:23,speed:1};
export function validateLens(e,c){
  if(!e||!Object.hasOwn(lensEffects,e.type))return false;
  const v={offsetFrames:0,phaseFrames:0,...lensDefaults,...e};
  const range=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
  if(!Object.keys(e).every(k=>[...controls,'type','duration','offsetFrames','phaseFrames'].includes(k))||
     ![v.offsetFrames,v.duration,v.phaseFrames,v.seed].every(Number.isSafeInteger)||
     v.offsetFrames<0||v.duration<1||v.offsetFrames+v.duration>c.duration||!range(v.phaseFrames,0,86400*120)||
     !range(v.seed,0,65535)||!range(v.speed,.05,8)||!['x','y','radius','strength'].every(k=>range(v[k],0,1)))
    throw Error('镜头特效的范围或参数无效，请检查强度、中心和持续时间。');
  return true;
}
export function lensPlan(c,{key,start,duration,params={},index}){
  const pictureEffects=[...c.pictureEffects||[]];
  if(c.track!=='video')throw Error('镜头特效需要画面片段。');
  if(index!=null&&(!Number.isInteger(index)||!pictureEffects[index]||!Object.hasOwn(lensEffects,pictureEffects[index].type)))
    throw Error('请指定可编辑的特效序号。');
  if(key===null&&index!=null)pictureEffects.splice(index,1);
  else{
    if(!params||typeof params!=='object'||Array.isArray(params)||Object.keys(params).some(k=>!controls.includes(k)))
      throw Error('请使用镜头特效支持的参数。');
    const old=pictureEffects[index],offsetFrames=start==null?(old?.offsetFrames||0):start-c.start;
    const fx={...lensDefaults,...old,...params,type:key??old?.type,offsetFrames,duration:duration??old?.duration??c.duration-offsetFrames};
    if(!validateLens(fx,c))throw Error('未知的镜头特效。');
    if(index==null)pictureEffects.push(fx);else pictureEffects[index]=fx;
  }
  return [{op:'update',id:c.id,changes:{pictureEffects}}];
}
