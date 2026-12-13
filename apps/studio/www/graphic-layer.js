import {typeKeys,validateType} from './type-design.js';
// A title or a shape always becomes an ordinary graphic clip. Preview and
// commit build the same object. A browser cannot supply a path or animation code.
import {animationNames,graphicAnimation,graphicKeys} from './clip-automation.js';
import {activeClips,isLocked,laneOf,lanesOf} from './tracks.js';
import {contentStage} from './motion-clock.js';

export const faces=['PingFang SC','Songti SC','Kaiti SC','Heiti SC','Helvetica Neue'];
export const titleLooks={
  bold:['标题',{size:.137,bold:true,outlineWidth:0,letterSpacing:1}],
  serif:['序章',{size:.124,fontFamily:'Songti SC',bold:false,letterSpacing:5,color:'#fff1cd',outlineWidth:0}],
  tag:['注解',{size:.07,y:.73,bold:false,backgroundColor:'#111a22de',letterSpacing:2}],
  news:['速报',{size:.091,color:'#231f17',backgroundColor:'#fdd065',italic:true}],
  number:['01',{size:.226,fontFamily:'Helvetica Neue',color:'#aef5dc',italic:true,outlineWidth:0}],
  brush:['题记',{size:.128,fontFamily:'Kaiti SC',color:'#fffbf5',bold:false,outlineWidth:1,letterSpacing:6}],
};
function radial(count,inner=1){
  return Array.from({length:count},(_,i)=>{
    const a=i*2*Math.PI/count,r=(i%2?inner:1)*.5;
    return [.5+r*Math.sin(a),.5-r*Math.cos(a)];
  });
}
export const shapeLooks={
  arrow:['箭头',.25,.13,[[0,.35],[.66,.35],[.66,0],[1,.5],[.66,1],[.66,.65],[0,.65]]],
  outline:['指示框',.35,.33],
  circle:['圆形',.16,.16,radial(48)],
  rect:['色块',.36,.12],
  diamond:['菱形',.14,.14,radial(4)],
  star:['星形',.17,.17,radial(10,.47)],
  tick:['对勾',.14,.14,[[0,.54],[.12,.39],[.391,.66],[.87,.04],[1,.18],[.405,.97]]],
  flag:['书签',.1,.21,[[0,0],[1,0],[1,1],[.5,.74],[0,1]]],
  marker:['标线',.32,.048,[[0,.32],[1,0],[.975,.72],[.046,1]]],
  triangle:['三角形',.16,.16,[[.5,0],[1,1],[0,1]]],
};
export const graphicStage=p=>{
  const {width,height}=contentStage(p.profile,p.style);
  return {width,height,top:Math.round((p.profile.height-height)/2)};
};
export function graphicDefaults(p,look='bold'){
  const {width,height}=graphicStage(p),size=Math.min(height,width),weight=Math.max(1,Math.round(size/200));
  if(Object.hasOwn(titleLooks,look)){
    const {y=.5,size:factor,...styles}=titleLooks[look][1];
    return {look,text:look==='number'?'01':'输入标题',x:.5,y,style:{fontSize:Math.round(size*factor),fontFamily:faces[0],color:'#ffffff',...styles}};
  }
  const [,w,h,points]=shapeLooks[look];
  const regular=['circle','diamond','star','tick','triangle'].includes(look);
  return {look,text:'',x:.5,y:.5,width:w*(regular?size:width)/width,height:h*size/height,
    ...(points&&{points:structuredClone(points)}),style:{color:look==='tick'?'#85ebbc':'#ffd46f',strokeWidth:weight}};
}
export function layerValues(p,c){
  const g=c.geometry||{},style=c.style||{};
  const look=c.text?'bold':c.shape==='outline'?'outline':c.shape==='polygon'?'custom':'rect';
  return {look,x:g.x??.5,y:g.y??.28,text:c.text||'',width:g.width,height:g.height,points:structuredClone(g.points),
    style:{fontFamily:faces[0],color:'#ffffff',fontSize:Math.round(graphicStage(p).height*.065),...style}};
}
const require=(ok,message)=>{if(!ok)throw Error(message);};
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const pigment=c=>/^#[a-f\d]{6}([a-f\d]{2})?$/i.test(c)&&typeof c==='string';
export function compileGraphic(p,{id,edit=false,start,duration,laneId,values:v,animation='none',waypoints,angle=0,scale=1,opacity=1}){
  const clips=p.timeline.clips,prior=clips.find(k=>k.id===id),fps=p.profile.fps;
  const {width,height}=graphicStage(p);
  require(v&&typeof v.look==='string'&&typeof animation==='string'&&typeof id==='string'&&/^[\w.-]{1,100}$/.test(id)&&typeof edit==='boolean','请选择图文图层。');
  if(edit){
    require(prior?.track==='graphic'&&!prior.motion&&!prior.adjustment&&!isLocked(p,prior),'请先选择未锁定的普通图文。');
    require(start===prior.start&&duration===prior.duration&&laneId===laneOf(prior),'请在时间线上调整原图层的时间或轨道。');
    const shown=activeClips(p).find(c=>c.id===id);
    require(shown&&!shown.hidden&&shown.enabled!==false,'请先显示该图层和所在编组。');
  }else{
    require(!prior,'图层编号无效或已被使用。');
    require(clips.filter(c=>c.track==='graphic').length<4096,'图层过多，请先精简时间线。');
  }
  const lane=lanesOf(p).find(l=>l.id===laneId&&l.role==='graphic');
  require(lane&&!lane.locked&&!lane.hidden,'请先选中可见且未锁定的动效轨。');
  require(Number.isInteger(start)&&start>=0&&Number.isInteger(duration)&&duration>=1&&start+duration<=86400*fps,'请设置可用的图层时长。');
  const {x,y,look,points,style:s}=v;
  require(valid(x,-2,3)&&valid(y,-2,3)&&valid(angle,-3600,3600)&&valid(scale,.01,10)&&valid(opacity,0,1),'图层位置、角度、大小或透明度超出范围。');
  require(s&&pigment(s.color),'颜色无效。');
  const geometry={x,y},style={color:s.color};
  let text='',shape=null;
  if(Object.hasOwn(titleLooks,look)){
    require(typeof v.text==='string'&&v.text.trim()&&v.text.length<=4000,'请输入 1–4000 字的标题。');
    require(faces.includes(s.fontFamily)&&valid(s.fontSize,1,height)&&valid(s.letterSpacing??0,-5,30)&&valid(s.outlineWidth??0,0,20),'请检查字体、大小、字距与描边。');
    for(const k of ['backgroundColor','outlineColor'])if(s[k]){
      require(pigment(s[k]),'底色或描边颜色无效。');style[k]=s[k];
    }
    text=v.text;
    Object.assign(style,{fontFamily:s.fontFamily,fontSize:s.fontSize,bold:s.bold!==false,italic:s.italic===true});
    for(const k of ['letterSpacing','outlineWidth',...typeKeys])if(s[k]!=null)style[k]=s[k];
    validateType({track:'graphic',text,style});
  }else{
    require(Object.hasOwn(shapeLooks,look)||look==='custom','图形种类无效。');
    const w=v.width,h=v.height;
    require(valid(w,1/width,2)&&valid(h,1/height,2),'图形尺寸需在一像素到两倍画幅之间。');
    Object.assign(geometry,{width:w,height:h});
    shape=look==='outline'?'outline':look==='rect'?null:'polygon';
    if(shape==='outline'){
      require(valid(s.strokeWidth??1,1,4096),'线条宽度无效。');style.strokeWidth=s.strokeWidth??Math.max(1,height/240);
    }
    if(shape==='polygon'){
      require(Array.isArray(points)&&valid(points.length,3,128)&&points.every(r=>Array.isArray(r)&&r.length===2&&r.every(n=>valid(n,0,1))),'请在框内绘制 3–128 个顶点。');
      geometry.points=points.map(([u,v])=>[u,v]);
    }
  }
  const base={id,track:'graphic',laneId,start,duration,text,style,geometry,shape};
  const keep=animation==='keep',still=animation==='none',hand=animation==='hand';
  require(keep&&edit||still||hand||Object.hasOwn(animationNames,animation),'请选择可用的动画。');
  if(hand){
    require(Array.isArray(waypoints)&&valid(waypoints.length,1,8192),'请至少留一个关键帧。');
    require(waypoints.every((k,i)=>k&&Number.isInteger(k.frame)&&valid(k.frame,0,duration)&&
      (!i||waypoints[i-1].frame<k.frame)&&valid(k.scale,.01,10)&&valid(k.rotation,-36000,36000)&&
      valid(k.x,-4,5)&&valid(k.y,-4,5)&&valid(k.opacity,0,1)),'请检查各关键帧的时间和位置。');
  }
  const dx=keep?x-(prior.geometry?.x??.5):0,dy=keep?y-(prior.geometry?.y??.28):0;
  const keys=hand?waypoints:keep?graphicKeys(prior):still?graphicKeys(base):graphicAnimation(base,animation,fps);
  require(keys.length<=8192,'关键帧过多。');
  const keyframes=keys.map(k=>{
    const point={frame:k.frame,x:k.x+dx,y:k.y+dy,scale:k.scale*scale,rotation:k.rotation+angle,opacity:k.opacity*opacity};
    require(valid(point.scale,.01,10)&&valid(point.rotation,-36000,36000)&&valid(point.x,-4,5)&&valid(point.y,-4,5),'动画关键帧超出可编辑范围。');
    return point;
  });
  const changes={text,style,geometry,shape,keyframes:still&&angle===0&&scale===1&&opacity===1?[]:keyframes};
  const clip=prior?{...prior,...changes}:{...base,...changes};
  return {clip,command:edit?{op:'update',id,changes}:{op:'add',clip}};
}

export function editableKeys(c){
  const keys=graphicKeys(c);
  // Only retain a virtual end when it encodes an actual movement, for
  // example a split half-way through a turn. Rebuild constant tails on draw.
  const last=keys.at(-1),prior=keys.at(-2);
  if(prior&&last.frame===c.duration&&Object.keys(last).every(k=>k==='frame'||last[k]===prior[k]))keys.pop();
  return keys;
}
export function layerPoint(c,frame){
  const points=graphicKeys(c);
  const right=points.findIndex(k=>k.frame>frame),a=points[right-1]||points.at(-1),b=points[right]||a;
  const t=b===a?1:(frame-a.frame)/(b.frame-a.frame);
  return Object.fromEntries(['x','y','scale','rotation','opacity'].map(k=>[k,a[k]+(b[k]-a[k])*t]));
}
