import {timelineFrames} from './playback-identity.mjs';

// Only pass validated clip identities and timeline coordinates to the live
// turn. A missing explicit target preserves older clients' selection behavior.
export function editTarget(project,raw){
  if(raw==null)return;
  const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
  if(typeof raw!=='object'||Array.isArray(raw))fail('请重新选择要修改的范围。');
  const {revision,profile:{fps}}=project;
  if(raw.revision!==undefined&&raw.revision!==revision)fail('工程版本已变化，请确认新的剪辑范围后再发送。',409);
  const scope=raw.scope||(raw.clipId?'clip':'range');
  const focus={scope,revision,fps};
  if(scope==='project')return focus;
  if(scope==='clip'){
    const clip=project.timeline.clips.find(c=>c.id===raw.clipId);
    if(!clip||raw.fromFrame!==undefined&&clip.start!==raw.fromFrame||
      raw.toFrame!==undefined&&clip.start+clip.duration!==raw.toFrame)
      fail('选中片段已改变，请重新确认后发送。',409);
    return {...focus,clipId:clip.id,fromFrame:clip.start,toFrame:clip.start+clip.duration};
  }
  const {fromFrame,toFrame}=raw;
  if(scope!=='range'||!Number.isSafeInteger(fromFrame)||!Number.isSafeInteger(toFrame)||
    fromFrame<0||fromFrame>=toFrame||toFrame>timelineFrames(project))fail('请在可播放范围内标记入点与出点。');
  return {...focus,fromFrame,toFrame};
}

// A render, an asset import or an unrelated edit may advance the project.
// A saved clip target still has to identify exactly the same source interval.
export function refreshTarget(p,raw){
  if(raw==null)return;
  if(raw.fps!=null&&raw.fps!==p.profile.fps)throw Object.assign(Error('帧率已变，请重新选择修改范围。'),{status:409});
  return editTarget(p,{...raw,revision:p.revision});
}
