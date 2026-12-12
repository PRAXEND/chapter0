const fail=message=>{throw Object.assign(Error(message),{status:422});};
export function verifiedAngles(p,list){
  if(!Array.isArray(list)||list.length<2||list.length>4||list[0]?.offset!==0||
    list.some(item=>!item||!Object.keys(item).every(k=>['id','offset'].includes(k))||
      !p.assets.some(a=>a.id===item.id&&a.kind==='video')||!Number.isSafeInteger(item.offset)||
      Math.abs(item.offset)>p.profile.fps*86400)||new Set(list.map(a=>a.id)).size!==list.length)
    fail('请选择 2–4 份不同的录像，第一机位偏移为 0，其他机位偏移用帧数。');
  return list;
}
export function commonRange(p,angles){
  verifiedAngles(p,angles);
  const start=Math.max(...angles.map(k=>-k.offset),0);
  const stop=Math.min(...angles.map(k=>Math.floor(p.assets.find(a=>a.id===k.id).duration*p.profile.fps+.001)-k.offset));
  if(stop<=start)fail('机位没有共同时间，请检查偏移量。');
  return {start,stop};
}
export function cameraPlan(p,{angles,cuts,start,stop,at,audio}){
  const available=commonRange(p,angles);
  if(![at,start,stop].every(Number.isSafeInteger)||at<0||start<available.start||stop>available.stop||start>=stop||
    at+stop-start>86400*p.profile.fps)fail('请选择所有机位均有画面的有效区间。');
  const sorted=[...cuts].sort((a,b)=>a.frame-b.frame);
  if(!sorted.length||sorted[0].frame!==start||sorted.length>4000||sorted.some(({id,frame},i)=>!Number.isInteger(frame)||
    frame>=stop||i&&sorted[i-1].frame===frame||!angles.some(a=>a.id===id)))fail('请检查机位与切换时间。');
  const angle=c=>angles.find(k=>k.id===c.id);
  const lane=(role,name)=>({op:'lane-add',index:0,lane:{role,name,id:crypto.randomUUID()}});
  const video=lane('video','多机位'),sound=lane('narration','主录音');
  const ops=[video],list=sorted.filter((k,i)=>k.id!==sorted[i-1]?.id);
  for(const [i,k] of list.entries()){
    ops.push({op:'add',clip:{id:crypto.randomUUID(),track:'video',laneId:video.lane.id,assetId:k.id,start:at+k.frame-start,
      sourceIn:k.frame+angle(k).offset,duration:(list[i+1]?.frame??stop)-k.frame,muted:true,cameraAngles:structuredClone(angles)}});
  }
  if(audio){
    const source=p.assets.find(a=>a.id===audio);
    if(!source?.hasAudio||!angle(source))fail('请选择含同期声的机位。');
    const first=(source.audioStart??0)*p.profile.fps-angle(source).offset;
    const end=first+(source.audioDuration??Infinity)*p.profile.fps;
    if(start<first-.5||stop>end+.5)
      fail('该主录音未覆盖所选区间，请换机位、缩短范围或不导入声音。');
    ops.push(sound,{op:'add',clip:{id:crypto.randomUUID(),track:'narration',laneId:sound.lane.id,assetId:audio,
      sourceIn:start+angle(source).offset,start:at,duration:stop-start}});
  }
  return ops;
}
export function switchAngle(c,id){
  const prev=c.cameraAngles?.find(a=>a.id===c.assetId),next=c.cameraAngles?.find(a=>a.id===id);
  if(!prev||!next||c.timeMap||c.speed!=null&&c.speed!==1)fail('请先恢复机位片段的原始速度。');
  return {op:'update',id:c.id,changes:{assetId:id,sourceIn:(c.sourceIn??0)+next.offset-prev.offset,muted:true}};
}
