import {createHash} from 'node:crypto';
import {currentStyle} from './style-catalog.mjs';
import {validateBuses} from '../www/mix-routing.js';
import {typePlan} from '../www/type-design.js';

export const dimensions={narrative:'叙事推进',proof:'画面证据',pace:'节奏与衔接',motion:'动效落点',sound:'声音偏好',avoid:'反例与边界'};
export const kitKinds={template:'动效模板',effect:'效果预设',media:'素材集',style:'风格偏好'};
export const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const isRecord=o=>o&&typeof o==='object'&&!Array.isArray(o);
export const isString=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s);
export const fields=(o,allowed)=>isRecord(o)&&Object.keys(o).every(k=>allowed.includes(k));
export const requireKit=(ok,msg)=>{if(!ok)throw Object.assign(Error(msg),{status:422});};
export const keyOk=id=>typeof id==='string'&&/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(id)&&!['constructor','prototype'].includes(id);
export const stampOk=x=>fields(x,['id','version','sha256','name','kind'])&&keyOk(x.id)&&
  Number.isSafeInteger(x.version)&&x.version>0&&/^[a-f0-9]{64}$/.test(x.sha256)&&
  isString(x.name,64)&&!!x.name.trim()&&typeof x.kind==='string'&&Object.hasOwn(kitKinds,x.kind);
export function checkProfile(spec,style){
  requireKit(fields(spec,['base','rules','caption','buses','preferred','example'])&&
    fields(spec.base,['id','version','sha256'])&&currentStyle(spec.base)?.sha256===spec.base.sha256&&
    !!spec.base.sha256&&(!style||spec.base.id===style.id&&spec.base.version===style.version),
    '风格偏好只能绑定对应的已安装风格版本。');
  requireKit(fields(spec.rules,Object.keys(dimensions))&&Object.values(spec.rules).some(v=>v?.trim?.())&&
    Object.values(spec.rules).every(v=>isString(v,700)),'请至少写一条希望沿用的具体做法。');
  if(spec.buses!=null){
    validateBuses(spec.buses);
    requireKit(Object.values(spec.buses).every(b=>!['automation','solo','muted'].some(k=>k in b)),
      '单片的自动化、静音或独听状态不能存为通用偏好。');
  }
  if(spec.caption!=null)typePlan({track:'caption',id:'example',text:'示例'},spec.caption);
  if(spec.preferred!=null)requireKit(Array.isArray(spec.preferred)&&spec.preferred.length<=20&&
    spec.preferred.every(x=>stampOk(x)&&['template','effect'].includes(x.kind)),'关联的模板或效果版本无效。');
  if(spec.example)requireKit(fields(spec.example,['prior','current','dimensions'])&&
    ['prior','current'].every(k=>typeof spec.example[k]==='string'&&/^[a-f0-9]{64}$/.test(spec.example[k]))&&
    Array.isArray(spec.example.dimensions)&&spec.example.dimensions.length<=20&&spec.example.dimensions.every(k=>isString(k,80)),
    '请检查风格修改依据。');
}
export function checkedPin(pin,style){
  if(pin==null)return;
  const {spec,...stamp}=pin;
  requireKit(stampOk(stamp)&&pin.kind==='style'&&isRecord(spec)&&digest(spec)===pin.sha256,'风格偏好快照校验失败。');
  checkProfile(spec,style);
  return structuredClone(pin);
}

// The user chooses a specific version for new projects. Publishing an updated
// recipe does not move that pointer or change settings on existing projects.
export function profileDefault(db,style){
  if(!style?.id||!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='creative_defaults'").get())return;
  const row=db.prepare(`SELECT v.payload FROM creative_defaults d JOIN creative_versions v
    ON v.id=d.id AND v.version=d.version WHERE d.style=? AND v.archived=0 AND v.owner=''`).get(style.id);
  if(!row)return;
  return checkedPin(JSON.parse(row.payload),style);
}
export function contextProfile(p){
  const pin=p.creativeProfile;
  if(!pin)return;
  const {spec,...stamp}=pin;
  if(p.settings?.shareTranscript===false)return {id:stamp.id,version:stamp.version,sha256:stamp.sha256,private:true};
  return {...stamp,rules:spec.rules,preferred:spec.preferred,example:spec.example,
    caption:spec.caption,mix:spec.buses?'已选择四路混音预设，请读取当前总线。':undefined};
}

export function styleSeed(style){
  const item=currentStyle(style);
  requireKit(item,'请选择热点资讯或技术科普 v8。');
  const {id,version,sha256}=item;
  return {base:{id,version,sha256},rules:{}};
}
export function exampleChanges(before,p){
  requireKit(before?.id===p.id&&before.revision<p.revision,'请选择当前工程的较早版本。');
  const fields=new Set();
  const changed=new Set();
  const keys={start:'剪点',duration:'停留时长',sourceIn:'原片区间',assetId:'选材',track:'轨道',geometry:'位置',motion:'动效',keyframes:'关键帧',
    parentId:'跟随',envelope:'自动化',text:'文案',style:'排版',fit:'画面适配',pictureEffects:'画面效果',pictureAdjust:'调色',audioAdjust:'声音',
    gain:'音量',mixBus:'总线路由',mask:'蒙版',timeMap:'变速',speed:'速率',followPath:'运动路径',framing:'画面取景',soundDesign:'声音落点'};
  const a=new Map(before.timeline.clips.map(c=>[c.id,c])),b=new Map(p.timeline.clips.map(c=>[c.id,c]));
  let first=Infinity,last=0;
  for(const id of new Set([...a.keys(),...b.keys()])){
    const old=a.get(id),next=b.get(id);
    if(JSON.stringify(old)===JSON.stringify(next))continue;
    if(!old||!next)fields.add(!old?'新增图层':'移除图层');
    else for(const [k,label] of Object.entries(keys))if(JSON.stringify(old[k])!==JSON.stringify(next[k]))fields.add(label);
    changed.add(id);
    for(const c of [old,next])if(c){first=Math.min(first,c.start);last=Math.max(last,c.start+c.duration);}
  }
  if(JSON.stringify(before.timeline.master)!==JSON.stringify(p.timeline.master))fields.add('混音');
  if(JSON.stringify(before.timeline.lanes)!==JSON.stringify(p.timeline.lanes))fields.add('轨道配置');
  return {count:changed.size,first:Number.isFinite(first)?first:0,last,from:before.revision,to:p.revision,
    example:{prior:digest(before.timeline),current:digest(p.timeline),dimensions:[...fields].slice(0,20)}};
}
export function styleCapture(store,p,a){
  const spec=styleSeed(p.style);
  spec.rules=a.rules;
  if(a.preferred?.length)spec.preferred=a.preferred;
  if(a.fromRevision!=null){
    const change=exampleChanges(store.revision(p.id,a.fromRevision),p);
    requireKit(change.example.dimensions.length,'没有检测到可记录的剪辑修改，请改选此前的版本。');
    spec.example=change.example;
  }
  if(a.captionId){
    const layer=p.timeline.clips.find(c=>c.id===a.captionId);
    requireKit(layer?.track==='caption'&&layer.style,'请选择已有样式的字幕。');
    const {typeOffset,typeSpan,typeCues,...style}=layer.style;
    spec.caption=style;
  }
  if(a.mix){
    const buses=p.timeline.master?.buses||{};
    const result=Object.entries(buses).map(([k,{muted,solo,automation,...s}])=>[k,s]).filter(([,s])=>Object.keys(s).length);
    requireKit(result.length,'请先在混音台设置要保存的音量或处理参数。');
    spec.buses=Object.fromEntries(result);
  }
  checkProfile(spec,p.style);
  return spec;
}
export function pinProfile(p,pin){
  if(pin==null){delete p.creativeProfile;return;}
  p.creativeProfile=checkedPin(pin,p.style);
  // Existing edits, automation and protected mixes always win.
  if(!p.timeline.clips.length&&!p.timeline.master?.buses&&pin.spec.buses)
    p.timeline.master={...p.timeline.master,buses:structuredClone(pin.spec.buses)};
}
export function defaultCaption(p,c){
  const style=p.creativeProfile?.spec.caption;
  if(!style||c.track!=='caption'||c.style||c.kitStamp||!c.text)return;
  Object.assign(c,typePlan(c,style)[0].changes);
}
