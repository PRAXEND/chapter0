import {activeClips,lanesOf,laneOf,audioRole} from './tracks.js';

export const outputGroups=[
  ['视频',[['h264','H.264 · MP4'],['hevc','HEVC · MP4'],['prores','ProRes 422 · MOV'],['alpha','透明文字与图形 · ProRes 4444']]],
  ['声音',[['wav','总混 · WAV 24 位'],['aac','总混 · AAC'],['stems','按轨 · WAV 32 位浮点']]],
  ['字幕与工程',[['srt','SRT'],['vtt','WebVTT'],['ass','ASS'],['otio','OTIO + 所用原片']]],
];
export const formats=Object.fromEntries(outputGroups.flatMap(([,choices])=>choices));
export const exportLimit=256;
const visible=p=>activeClips(p).filter(c=>!c.hidden&&c.enabled!==false);
export const endFrame=p=>visible(p).reduce((n,c)=>Math.max(n,c.start+c.duration),0);
export function audibleLanes(p){
  const audio=new Set(p.assets.filter(a=>a.hasAudio).map(a=>a.id));
  const used=new Set(visible(p).filter(c=>audio.has(c.assetId)&&!c.muted&&(c.gain??1)>0).map(laneOf));
  return lanesOf(p).filter(l=>audioRole(l.role)&&used.has(l.id));
}
export function exportWindows(p,mode,view={},ids=[]){
  const end=endFrame(p);
  if(!end)return [];
  if(mode==='full')return [{label:'全片',fromFrame:0,toFrame:end}];
  if(mode==='range'){
    const fromFrame=view.inFrame??0,toFrame=(view.outFrame??end-1)+1;
    return fromFrame<toFrame&&toFrame<=end?[{label:'入出点',fromFrame,toFrame}]:[];
  }
  if(mode==='markers'){
    const marks=new Map([[0,'开头']]);
    for(const m of p.timeline.markers||[])if(m.frame>=0&&m.frame<end)marks.set(m.frame,m.label);
    const edges=[...marks.keys()].sort((a,b)=>a-b);
    return edges.map((fromFrame,i)=>({fromFrame,label:marks.get(fromFrame),toFrame:edges[i+1]??end}));
  }
  if(mode==='selection'){
    const set=new Set(ids),seen=new Set(),ranges=[];
    for(const c of visible(p).filter(c=>set.has(c.id)).sort((a,b)=>a.start-b.start)){
      const key=c.start+'-'+c.duration;if(seen.has(key))continue;
      seen.add(key);ranges.push({label:'选段 '+(ranges.length+1),fromFrame:c.start,toFrame:c.start+c.duration});
    }
    return ranges;
  }
  return [];
}
export function exportPlan(p,{ranges,outputs,stemIds}){
  const end=endFrame(p);
  if(!Array.isArray(ranges)||!ranges.length||ranges.length>128||!ranges.every(r=>r&&Number.isSafeInteger(r.fromFrame)&&
    Number.isSafeInteger(r.toFrame)&&r.fromFrame>=0&&r.toFrame<=end&&r.toFrame>r.fromFrame&&typeof r.label==='string'&&r.label.length<=120))
    throw Error('请选择 1–128 个有效的导出区间。');
  if(!Array.isArray(outputs)||!outputs.length||!outputs.every(o=>typeof o==='string'&&Object.hasOwn(formats,o))||new Set(outputs).size!==outputs.length)
    throw Error('请选择有效的输出格式。');
  const lanes=audibleLanes(p);
  if(outputs.includes('stems')&&(!Array.isArray(stemIds)||!stemIds.length||!stemIds.every(k=>lanes.some(l=>l.id===k))||new Set(stemIds).size!==stemIds.length))
    throw Error('请选择需要导出的有声轨道。');
  const work=outputs.flatMap(key=>key==='stems'?stemIds.map(id=>({key,laneId:id,name:lanes.find(l=>l.id===id).name})):[{key}]);
  if(work.length*ranges.length>exportLimit)throw Error('一次最多导出 '+exportLimit+' 项。请减少区间或格式。');
  return ranges.flatMap(({fromFrame,toFrame,label},index)=>work.map((entry,i)=>({...entry,fromFrame,toFrame,label,index,i})));
}
