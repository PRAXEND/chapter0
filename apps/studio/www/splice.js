import {laneFor,laneOf,groupsOf} from './tracks.js';

// Replace [start,stop) on one track or the whole sequence. Expand to existing
// commands so every piece retains its source clock and is undone in one step.
function splice(project,start,stop,space,track){
  if(![start,stop,space].every(n=>Number.isSafeInteger(n)&&n>=0)||stop<start)throw Error('入点与出点无效。');
  const shift=space-(stop-start),commands=[],clips=project.timeline.clips;
  const move=(id,from)=>{if(shift)commands.push({op:'move',id,start:from+shift,...groupsOf(project).length&&{individual:true}});};
  const participates=c=>track?track===laneOf(c):laneFor(project,c)?.sync!==false;
  for(const g of groupsOf(project)){
    const members=new Set(g.members);
    const affected=clips.filter(c=>members.has(c.id)&&c.start+c.duration>start&&(shift||c.start<stop));
    if(affected.some(participates)&&affected.some(c=>!participates(c)))
      throw Error('关联片段跨越未参与的轨道。请使用全轨并开启联动，或先解除编组。');
  }
  for(const c of clips){
    const end=c.start+c.duration;
    if(!participates(c)||end<=start||(!shift&&c.start>=stop))continue;
    // Generated sounds follow the owner. Cutting through an isolated tail would
    // restore sound inside a lifted gap the next time bindings are regenerated.
    if(c.soundBinding){
      if(!track){
        const owner=clips.find(o=>o.id===c.soundBinding.ownerId);
        const removed=owner&&owner.start>=start&&owner.start+owner.duration<=stop;
        if(!removed&&!(c.start>=stop&&owner?.start>=stop))
          throw Error('区间切到绑定音效，请把关联动效和声音一起放在剪点同一侧。');
      }
      continue;
    }
    if(c.locked||laneFor(project,c)?.locked)throw Error('有锁定片段会受到影响，操作已取消。');
    if(c.start>=stop){move(c.id,c.start);continue;}
    if(c.start>=start&&end<=stop){commands.push({op:'remove',id:c.id});continue;}
    if(c.motion)throw Error('剪点穿过完整动效组件，请将剪点移至组件边缘。');
    if(c.start<start&&end<=stop){
      commands.push({op:'trim',id:c.id,edge:'end',atFrame:start});continue;
    }
    let id=c.id;
    if(c.start<start){
      id=crypto.randomUUID();
      commands.push({op:'split',id:c.id,newId:id,atFrame:start});
    }
    if(Math.max(c.start,start)<stop)commands.push({op:'trim',id,edge:'start',atFrame:stop});
    move(id,stop);
  }
  return commands;
}

export function editRange(project,start,stop,closeGap){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(stop)||stop<=start)throw Error('请先标记入点和出点。');
  const commands=splice(project,start,stop,closeGap?0:stop-start);
  if(!commands.length)throw Error('区间内没有可编辑的内容。');
  return commands;
}

export function placeMedia(project,clip,mode){
  const start=clip.start,stop=start+clip.duration;
  if(mode==='overlay'&&clip.track==='video'){
    const overlaps=project.timeline.clips.filter(c=>laneOf(c)===laneOf(clip)&&c.start<stop&&c.start+c.duration>start);
    if(overlaps.length)clip.layer=Math.max(0,...overlaps.map(c=>c.layer||0))+1;
  }
  const commands=mode==='overlay'?[]:splice(project,start,mode==='overwrite'?stop:start,clip.duration,mode==='insertAll'?null:laneOf(clip));
  return [...commands,{op:'add',clip}];
}
