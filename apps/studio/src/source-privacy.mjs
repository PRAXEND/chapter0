import {createHash} from 'node:crypto';
import {youtubeId} from './robot-sources.mjs';

// Temporary delivery credentials belong to the download on this Mac. Keep the
// public watch id, never the signatures, account credentials or fragments.
export function urlForModel(value) {
  if(!value)return null;
  try{
    const u=new URL(value);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return null;
    const video=youtubeId(value);
    if(video)return 'https://www.youtube.com/watch?v='+video;
    const ids=[...u.searchParams].filter(([key,value])=>
      /^(?:id|news_?id|article_?id|story_?id|post_?id|p)$/i.test(key)&&/^\d{1,18}$/.test(value));
    u.search='';u.hash='';
    for(const [key,value] of ids)u.searchParams.append(key,value);
    return u.href;
  }catch{return null;}
}
// Multiple articles can share the same redacted URL. Only resolve a public
// URL when unique. A saved key survives a portable copy with stripped queries.
export function sourceKey(row){
  if(!row?.url)return undefined;
  return /^ref-[a-f0-9]{24}$/.test(row.sourceId)?row.sourceId:
    'ref-'+createHash('sha256').update(row.url).digest('hex').slice(0,24);
}
export function registeredSource(rows,id,url){
  if(!id&&!url)return;
  const key=urlForModel(url);
  const matches=rows.filter(row=>id?sourceKey(row)===id:key&&urlForModel(row.url)===key);
  if(new Set(matches.map(sourceKey)).size>1)throw Error('多个来源共用此网址，请使用目标 sourceId。');
  const found=matches[0];
  if(id&&(!found||url&&key!==urlForModel(found.url)))throw Error('来源编号与工程出处不匹配，请重新核对 sourceId。');
  return found;
}
export function publicText(value){
  if(typeof value!=='string'||!value.includes('://'))return value;
  return value.replace(/https?:\/\/[^\s<>"'，。！？、（）【】]+/ig,url=>urlForModel(url)||'[非公开链接]');
}
export const publicField=(_key,value)=>publicText(value);

// The local draft has no language model. Never submit an unstructured brief
// to a catalog. Use a small public subject, or a short, explicit topic label.
export function localSearchTerm(p){
  const draft=[p.brief,p.title].filter(Boolean).join('\n').replace(/https?:\/\/[^\s]+/gi,' ');
  const label=draft.match(/(?:^|\n)(?:公开选题|选题|公开检索词)\s*[：:]\s*([^，。；,;!?！？\n]{1,36})(?:[，。；,;!?！？\n]|$)/u)?.[1]?.trim();
  if(label&&/^[\p{L}\d -]+$/u.test(label)&&!/(?:电话|客户|内部|保密|私密|联系|密码|地址|账号|密钥|项目|token|password|\d{6})/iu.test(label))return label;
  const subjects=draft.match(/机器人|机械臂|具身智能|宇树|人形机器人|月球|月面|靴印|太空|登月|火星|航天|卫星|望远镜|太阳能|蝴蝶|动物|昆虫|植物|日食|风力发电|海洋|海浪|火山|飞机|汽车|高铁|\b(?:robotics?|humanoid|unitree|space|nasa|mars|moon|butterfly|volcano)\b/giu);
  return [...new Set(subjects||[])].slice(0,3).join(' ');
}

// Tool errors can include an FFmpeg invocation, a signed URL or a native
// filename with embedded spaces. Only return a bounded, single-line reason.
export function toolError(error){
  const reason=String(error?.message||'工程工具执行失败').split(/[\n\r]/,1)[0];
  return publicText(reason)
    .replace(/(?:file:\/\/|(?:^|[\s"'=(])\/(?:Users|private|var|tmp|home|Volumes|opt|Applications)\/).*/i,' [本机文件]')
    .replace(/(?:authorization|cookie|access[-_]?token|api[-_]?key|password)\s*[:=].*/i,'[已隐藏凭据]')
    .slice(0,650)||'工程工具执行失败';
}
