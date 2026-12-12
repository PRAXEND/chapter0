import path from 'node:path';
import {copyFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {outputView,laneOf,lanesOf,audioRole} from '../www/tracks.js';
import {curveRuns} from '../www/clip-automation.js';
import {compositionOrder} from './viewport.mjs';
import {keysWithin} from './clip-edit.mjs';
import {createAss,createSrt} from './text-tracks.mjs';
import {verifyOriginal} from './media.mjs';

const visible=c=>c.enabled!==false&&!c.hidden;
const hits=(c,a,b)=>visible(c)&&c.start<b&&c.start+c.duration>a;
export function sidecar(project,window,type){
  const {fromFrame:a,toFrame:b}=window,p=outputView(project),{fps}=p.profile;
  const clips=p.timeline.clips.filter(c=>c.track==='caption'&&hits(c,a,b));
  if(type==='ass'){
    const local=clips.map(c=>{
      const from=Math.max(0,a-c.start),to=Math.min(c.duration,b-c.start);
      return {...c,start:c.start+from-a,duration:to-from,...(c.keyframes?.length&&{keyframes:keysWithin(c,from,to)})};
    });
    return createAss(local,p.profile);
  }
  if(type==='srt')return createSrt(clips,fps,window);
  if(type!=='vtt')throw Error('未知字幕格式。');
  const lines=['WEBVTT',''];
  for(const c of clips.sort((x,y)=>x.start-y.start)){
    const text=String(c.text??'').trim();
    if(!text)continue;
    const timing=createSrt([{...c,text:'cue'}],fps,window).split('\n')[1].replaceAll(',','.');
    lines.push(timing,text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\n\s*\n/g,'\n'), '');
  }
  return lines.join('\n')+'\n';
}

const object=(schema,name='',values={})=>({OTIO_SCHEMA:schema,name,metadata:{},...values});
const component=(schema,name,values)=>object(schema,name,{source_range:null,effects:[],markers:[],enabled:true,color:null,...values});
// Portable cut lists: every lane is sequential. Overlaps become parallel tracks.
// No machine-specific absolute path enters references or metadata.
export async function interchange(project,window,output,signal){
  const p=outputView(project),{fps}=p.profile,{fromFrame:a,toFrame:b}=window;
  const clock=n=>({OTIO_SCHEMA:'RationalTime.1',value:n,rate:fps});
  const range=(start,duration)=>({OTIO_SCHEMA:'TimeRange.1',start_time:clock(start),duration:clock(duration)});
  const children=[],used=new Map(),assets=new Map(p.assets.map(s=>[s.id,s]));
  const folder=path.join(path.dirname(output),'media');
  await mkdir(folder,{recursive:true});
  function gap(n){return component('Gap.1','',{source_range:range(0,n)});}
  for(const lane of [...lanesOf(p)].reverse()){
    if(!audioRole(lane.role))continue;
    const clips=compositionOrder(p.timeline.clips.filter(c=>laneOf(c)===lane.id&&hits(c,a,b)));
    for(const kind of lane.role==='video'?['Video','Audio']:['Audio']){
      const stack=[];
      for(const c of clips){
        const asset=assets.get(c.assetId);if(!asset||kind==='Audio'&&(!asset.hasAudio||c.muted||c.gain===0))continue;
        signal?.throwIfAborted();
        let reference=used.get(asset.id);
        if(!reference){
          await verifyOriginal(asset,signal);
          const ext=path.extname(asset.path).toLowerCase().replace(/[^a-z0-9.]/g,'').slice(0,10);
          const filename=asset.sha256+ext,target=path.join(folder,filename);
          if(!/^[a-f0-9]{64}$/.test(asset.sha256))throw Error('未登记素材指纹。');
          if(!await stat(target).catch(()=>null)){
            await copyFile(asset.path,target,constants.COPYFILE_FICLONE|constants.COPYFILE_EXCL);
            await verifyOriginal({...asset,path:target},signal);
          }
          reference=object('ExternalReference.1',asset.name,{target_url:'media/'+filename,available_image_bounds:null,
            available_range:asset.duration?range(0,asset.duration*fps):null});
          used.set(asset.id,reference);
        }
        const at=Math.max(c.start,a)-a;
        // OTIO stores the top track last. A newly visible clip must stay
        // above every overlapping lower layer, even when row zero is empty.
        let layer=stack[stack.findLastIndex(row=>row.until>at)+1];
        if(!layer){layer={children:[],until:0};stack.push(layer);}
        if(layer.until<at)layer.children.push(gap(at-layer.until));
        for(const chunk of curveRuns(c)){
          const from=Math.max(a,chunk.start),to=Math.min(b,chunk.start+chunk.duration);
          if(to<=from)continue;
          const speed=chunk.speed??1,source=(chunk.sourceIn??0)+(from-chunk.start)*speed;
          const effects=speed===1?[]:[object('LinearTimeWarp.1','',{effect_name:'LinearTimeWarp',enabled:true,time_scalar:speed})];
          layer.children.push(component('Clip.2',asset.name,{media_references:{DEFAULT_MEDIA:reference},active_media_reference_key:'DEFAULT_MEDIA',
            source_range:range(asset.kind==='image'?0:source,to-from),effects,metadata:{studio:{sha256:asset.sha256,clip:c.id}}}));
          layer.until=to-a;
        }
      }
      for(const [i,row] of stack.entries()){
        if(row.until<b-a)row.children.push(gap(b-a-row.until));
        children.push(component('Track.1',lane.name+(i?' '+(i+1):''),{kind,children:row.children}));
      }
    }
  }
  if(!children.length)children.push(component('Track.1','画面',{kind:'Video',children:[gap(b-a)]}));
  const markers=(p.timeline.markers||[]).filter(m=>m.frame>=a&&m.frame<b).map(m=>object('Marker.2',m.label,{marked_range:range(m.frame-a,0),comment:'',color:'GREEN'}));
  const tracks=component('Stack.1','',{markers,children});
  const timeline=object('Timeline.1',p.title,{global_start_time:clock(0),tracks,metadata:{studio:{scope:'cuts',revision:p.revision}}});
  await writeFile(output,JSON.stringify(timeline,null,2),{mode:0o600,signal});
  return [...used.entries()].map(([id,ref])=>({name:ref.target_url,sha256:assets.get(id).sha256}));
}
