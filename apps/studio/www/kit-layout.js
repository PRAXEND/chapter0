import {contentStage,defaultMotionGeometry} from './motion-clock.js';
import {graphicAnimation} from './clip-automation.js';

export function slotsFor(spec,catalog){
  const slots=[];
  for(const [i,k] of spec.layers.entries()){
    const slot=(key,label,type,value)=>slots.push({name:i+'.'+key,label,type,value,layer:i});
    if(k.motion){
      for(const field of catalog.find(c=>c.id===k.motion.componentId)?.fields||[])slot('props.'+field.key,field.label,field.type,
        k.motion.props?.[field.key]??field.defaultValue);
    }else{
      if(k.text)slot('text','文案','text',k.text);
      slot('color','颜色','color',k.style?.color||'#ffffff');
    }
  }
  return slots;
}

export function newTemplate(p){
  const stage=contentStage(p.profile,p.style),duration=Math.max(6,Math.round(2.4*stage.fps));
  const spec={stage:{...stage},duration,cue:Math.round(.28*stage.fps),layers:[]};
  appendLayer(spec,'title');
  return spec;
}
export function appendLayer(spec,type,component){
  if(spec.layers.length>=24)throw Error('模板最多容纳 24 个图层。');
  const {stage,duration}=spec;
  const row={track:'graphic',text:'',at:0,duration,geometry:{x:.5,y:.46}};
  if(component){
    row.geometry=defaultMotionGeometry(component,stage);
    row.motion={componentId:component.id,props:{},version:component.version};
  }else if(type==='outline'){
    row.shape='outline';
    Object.assign(row.geometry,{width:.34,height:.3});
    row.style={color:'#ffce77',strokeWidth:Math.max(1,Math.round(stage.height/190))};
  }else{
    row.text='关键动作';
    row.style={color:'#fff7e5',fontFamily:'PingFang SC',fontSize:Math.max(8,Math.round(stage.height*.1)),bold:true,
      typeMode:'reveal',typeFrames:Math.max(1,spec.cue||Math.round(stage.fps*.25))};
    if(duration>=6)row.keyframes=graphicAnimation(row,'pulse',stage.fps);
  }
  spec.layers.push(row);
}
export function removeLayer(spec,i){
  if(spec.layers.length<=1)throw Error('请至少保留一个图层。');
  spec.layers.splice(i,1);
  for(const layer of spec.layers){
    if(layer.parent===i)delete layer.parent;
    else if(layer.parent>i)layer.parent--;
  }
}
export function setSlot(spec,slot,value){
  const row=spec.layers[slot.layer],key=slot.name.split('.')[1];
  if(key==='props')(row.motion.props??={})[slot.name.slice(slot.name.indexOf('props.')+6)]=value;
  if(key==='text')row.text=value;
  if(key==='color')(row.style??={}).color=value;
}
export function pointOf(row){
  return {x:row.geometry?.x??.5,y:row.geometry?.y??(row.track==='caption'?.86:.28)};
}
export function placeLayer(row,position){
  const old=pointOf(row);
  row.geometry={...row.geometry,...position};
  // Keys are absolute coordinates. Preserve the shape of an existing move.
  for(const k of row.keyframes||[])for(const key of ['x','y'])
    if(k[key]!=null)k[key]+=(position[key]-old[key]);
}
export function previewBox(profile,stage,layer){
  const full=layer.track==='caption';
  const height=full?1:stage.height/profile.height;
  return {top:full?0:Math.round((profile.height-stage.height)/2)/profile.height,height};
}
export function resizeLayer(layer,length){
  if(!Number.isInteger(length)||length<=0)throw Error('请指定有效的层时长。');
  const ratio=length/layer.duration;
  const frame=f=>Math.round(f*ratio);
  const cues=layer.motion?.cueFrames?.map(f=>Math.min(length-1,frame(f)));
  if(cues&&new Set(cues).size!==cues.length)throw Error('长度太短，无法保留独立的动作落点。');
  if(cues)layer.motion.cueFrames=cues;
  for(const key of ['followPath','keyframes'])if(layer[key]){
    const points=new Map();
    for(const k of layer[key])points.set(frame(k.frame),{...k,frame:frame(k.frame)});
    layer[key]=[...points.values()];
  }
  const s=layer.style;
  if(s?.typeCues)s.typeCues=s.typeCues.map(frame);
  for(const key of ['typeFrames','typeSpan','typeOffset'])if(s?.[key]!=null)s[key]=Math.max(key==='typeOffset'?0:1,frame(s[key]));
  layer.duration=length;
}
