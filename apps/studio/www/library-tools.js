export const types={video:'画面',sound:'声音',text:'文字'};
export function presetType(c){
  if(!c||c.adjustment||c.motion||c.shape||c.soundBinding)return null;
  return c.track==='video'?'video':['narration','music'].includes(c.track)?'sound':'text';
}
export function copyAttributes(c){
  const kind=presetType(c);
  if(kind==='video')return {kind,changes:{pictureAdjust:structuredClone(c.pictureAdjust||null)}};
  if(kind==='text')return {kind,changes:{style:structuredClone(c.style||{})}};
  if(kind==='sound'){
    const sound={...c.audioAdjust};delete sound.offsetFrames;delete sound.totalFrames;
    return {kind,changes:{audioAdjust:sound,gain:c.gain??1}};
  }
  throw Error('所选片段不支持属性预设。');
}
export function filterMedia(p,view){
  const index=new Map((p.timeline.catalog||[]).map(m=>[m.id,m])),clips=p.timeline.clips;
  const used=new Set(clips.map(c=>c.assetId));
  const terms=(view.query||'').toLocaleLowerCase().trim().split(/\s+/);
  const matches=p.assets.filter(a=>{
    const item=index.get(a.id),filter=view.kind;
    if(filter==='starred'&&!item?.favorite||filter==='unused'&&used.has(a.id))return false;
    if(filter?.startsWith('folder:')&&filter.slice(7)!==item?.folder)return false;
    if(['image','video','audio'].includes(filter)&&a.kind!==filter)return false;
    const text=[a.name,a.source?.credit,a.source?.author,item?.folder,...(item?.tags||[])].filter(Boolean).join(' ').toLocaleLowerCase();
    return terms.every(term=>text.includes(term));
  });
  return {matches,index};
}
export function folders(p){
  return [...new Set((p.timeline.catalog||[]).map(m=>m.folder).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
}
