import {parseSrt} from './desk.js';
import {isLocked,laneOf,groupOf} from './tracks.js';

function clock(text,vtt){
  const match=(vtt?/^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})$/:/^(\d+):([0-5]\d):([0-5]\d)\.(\d\d)$/).exec(text.trim());
  return match?((Number(match[1]||0)*60+Number(match[2]))*60+Number(match[3]))+Number(match[4])/(vtt?1000:100):NaN;
}
function cue(a,b,text,fps,vtt){
  const x=clock(a,vtt),y=clock(b,vtt),start=Math.round(x*fps),end=Math.max(start+1,Math.round(y*fps));
  text=text.trim();
  if(!(y>x)||!text||text.length>4000||end>86400*fps)throw Error('字幕时间或正文无效，未导入任何行。');
  return {op:'add',clip:{id:crypto.randomUUID(),track:'caption',start,duration:end-start,text}};
}
// Only text and times cross this boundary. Never evaluate styles, positioning,
// attachments, HTML or karaoke instructions from external subtitle files.
export function parseCaptions(data,fps,name='captions.srt'){
  const ext=name.toLowerCase().split('.').at(-1),out=[];
  data=data.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(ext==='srt')return parseSrt(data,fps);
  if(ext==='vtt'){
    const [head,...parts]=data.split(/\n[ \t]*\n+/);
    if(!/^WEBVTT(?:\s|$)/.test(head)||head.includes('-->'))throw Error('请检查 WEBVTT 文件头。');
    for(const block of parts){
      if(/^(?:NOTE|REGION|STYLE)(?:\s|$)/.test(block))continue;
      const lines=block.trim().split('\n');
      if(!lines[0].includes('-->'))lines.shift();
      const time=/^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines.shift()||'');
      if(!time)throw Error('无法解析第 '+(out.length+1)+' 条 WebVTT 时间。');
      const text=lines.join('\n').replace(/<[^>\n]+>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&nbsp;',' ').replaceAll('&amp;','&');
      out.push(cue(time[1],time[2],text,fps,true));
    }
  }else if(ext==='ass'||ext==='ssa'){
    let events=false,fields;
    for(const line of data.split('\n').map(s=>s.trim())){
      if(line.startsWith('[')){events=/^\[events\]$/i.test(line);fields=null;continue;}
      if(!events)continue;
      if(/^format:/i.test(line)){fields=line.slice(7).toLowerCase().split(',').map(v=>v.trim());continue;}
      if(!/^dialogue:/i.test(line))continue;
      if(!fields||fields.at(-1)!=='text'||!fields.includes('start')||!fields.includes('end'))throw Error('请检查 ASS 的 Events / Format 字段。');
      const values=line.slice(9).split(','),body=values.slice(fields.length-1).join(',');
      if(/\{[^}]*\\p[1-9]/i.test(body))continue;
      const text=body.replace(/\{\\[^}]*\}/g,'').replace(/\\[Nn]/g,'\n').replaceAll('\\h',' ');
      out.push(cue(values[fields.indexOf('start')],values[fields.indexOf('end')],text,fps,false));
    }
  }else throw Error('支持 UTF-8 编码的 SRT、VTT、ASS 和 SSA。');
  if(!out.length||out.length>10000)throw Error('每次可导入 1–10000 条文字字幕。');
  return out;
}

export const paintPresets={
  unfold:['逐字出现',{color:'#ffffff',outlineWidth:2,outlineColor:'#101619',typeMode:'reveal',shadow:2}],
  lyric:['跟读强调',{color:'#f4f7fa',accent:'#ffd174',typeMode:'word',bold:true,shadow:3}],
  trace:['渐进着色',{color:'#f7faff',accent:'#9fe9d8',typeMode:'progress',bold:true,outlineWidth:3}],
  note:['标注短句',{color:'#fff6de',accent:'#ffc154',typeMode:'highlight',bold:true,letterSpacing:2}],
  ivory:['白字描边',{color:'#ffffff',outlineWidth:2,outlineColor:'#14161a',bold:true}],
  black:['黑底高亮',{color:'#fcce78',backgroundColor:'#101316',bold:true}],
  paper:['纸白衬底',{color:'#21201d',backgroundColor:'#eeeae4',fontFamily:'Songti SC',bold:false}],
  mint:['薄荷强调',{color:'#8cead1',bold:true,outlineWidth:3,outlineColor:'#101619'}],
};
const protectedTiming=(p,c)=>!!(groupOf(p,c.id)||c.speechGroup||c.soundBinding||c.keyframes?.length||c.motion);
const changes=['text','start','duration','style','portraitPlacement'];
export function captionTable(p){
  const originals=p.timeline.clips.filter(c=>c.track==='caption').sort((a,b)=>a.start-b.start);
  const map=new Map(originals.map(c=>[c.id,c])),rows=structuredClone(originals);
  const writable=c=>c&&!isLocked(p,c);
  const adjustable=c=>writable(c)&&!protectedTiming(p,c);
  const lane=id=>rows.filter(c=>laneOf(c)===id);
  function split(c,offset,at){
    if(!adjustable(c))throw Error('锁定、关联或含动画的字幕须先单独处理。');
    if(!Number.isSafeInteger(offset)||offset<1||offset>=c.text.length||/[\ud800-\udbff]/.test(c.text[offset-1]))throw Error('请先在文字中间点一下断句位置。');
    const first=c.text.slice(0,offset).trim(),last=c.text.slice(offset).trim();
    if(!first||!last||c.duration<2)throw Error('每段至少要有一个字和一帧。');
    const stop=c.start+c.duration;
    const mid=at>c.start&&at<stop?at:c.start+Math.max(1,Math.min(c.duration-1,Math.round(c.duration*offset/c.text.length)));
    const second={...structuredClone(c),start:mid,duration:stop-mid,id:crypto.randomUUID(),text:last};
    c.duration=mid-c.start;c.text=first;
    rows.splice(rows.indexOf(c)+1,0,second);return second;
  }
  function merge(c){
    const group=lane(laneOf(c)),next=group[group.indexOf(c)+1];
    if(!adjustable(c)||!adjustable(next))throw Error('没有可合并的下一句，请检查锁定、关联和动画。');
    if(next.start<c.start+c.duration||next.start-c.start-c.duration>p.profile.fps*2)
      throw Error('两句时间重叠或间隔超过 2 秒，请先调整时间。');
    const text=c.text.trim()+'\n'+next.text.trim();
    if(text.length>4000)throw Error('合并后的文字超过 4000 字。');
    c.duration=next.start+next.duration-c.start;c.text=text;rows.splice(rows.indexOf(next),1);
  }
  function replace(items,before,after){
    if(!before)throw Error('请先填写要查找的文字。');
    const edits=items.filter(c=>writable(c)&&c.text.includes(before)).map(c=>[c,c.text.replaceAll(before,()=>after)]);
    if(edits.some(([,v])=>!v.trim()||v.length>4000))throw Error('替换会产生空行或过长字幕，未替换。');
    for(const [c,t] of edits)c.text=t;
    return edits.length;
  }
  function style(items,source){
    if(!source)throw Error('请选择要复制的样式。');
    for(const c of items.filter(writable)){
      const size=c.style?.fontSize;
      c.portraitPlacement='free';
      c.style=typeof source==='string'?{...(size&&{fontSize:size}),...paintPresets[source][1]}:structuredClone(source.style||{});
    }
  }
  function commands(){
    const kept=new Set(rows.map(c=>c.id)),ops=[];
    for(const c of originals)if(!kept.has(c.id)){
      if(!adjustable(c))throw Error('不能删除受保护的字幕。');
      ops.push({op:'remove',id:c.id});
    }
    for(const c of rows){
      const old=map.get(c.id);
      if(!old||c.start!==old.start||c.duration!==old.duration){
        if(!adjustable(c)||!Number.isSafeInteger(c.start)||c.start<0||!Number.isSafeInteger(c.duration)||c.duration<1||c.start+c.duration>86400*p.profile.fps)throw Error('字幕起止时间无效。');
      }
      if(!old||c.text!==old.text){
        if(!c.text?.trim()||c.text.length>4000)throw Error('每句需要 1–4000 字。');
      }
      if(!old){ops.push({op:'add',clip:c});continue;}
      const diff=changes.filter(k=>JSON.stringify(old[k])!==JSON.stringify(c[k]));
      if(!diff.length)continue;
      if(!writable(c))throw Error('锁定的字幕不能修改。');
      ops.push({op:'update',id:c.id,changes:Object.fromEntries(diff.map(k=>[k,c[k]]))});
    }
    return ops;
  }
  return {rows,writable,adjustable,lane,split,merge,replace,style,commands};
}
