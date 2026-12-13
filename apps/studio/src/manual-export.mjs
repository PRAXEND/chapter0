import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,rename,rm,realpath,writeFile,readFile,stat,statfs} from 'node:fs/promises';
import {exportPlan} from '../www/export-model.js';
import {interchange,sidecar} from './interchange.mjs';
import {fault} from './project.mjs';
import * as engine from './media.mjs';

const uid=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const label=value=>String(value).normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f.]+/g,'-').trim().slice(0,40)||'选段';
const number=n=>String(n+1).padStart(3,'0');
const extensions={h264:'mp4',hevc:'mp4',prores:'mov',alpha:'mov',wav:'wav',aac:'m4a',stems:'wav'};
const active=status=>status==='running'||status==='queued';
const missing=()=>fault('没有找到手动导出。',404);
const itemName=part=>number(part.index)+'-'+label(part.label)+'-'+number(part.i)+'-'+
  (part.laneId?'stem-'+label(part.name):part.key)+'.'+(extensions[part.key]||part.key);
const hash=data=>createHash('sha256').update(data).digest('hex');
async function verifyReceipt(job,plan,folder,signal){
  const data=await readFile(await contained(folder,path.join(folder,'export.json')));
  if(!job.receipt||hash(data)!==job.receipt)return;
  const receipt=JSON.parse(data);
  if(receipt.id!==job.id||receipt.revision!==job.revision||receipt.items?.length!==plan.length||
     receipt.items.some((entry,i)=>entry.name!==itemName(plan[i])))return;
  for(const entry of [...receipt.items,...receipt.media]){
    signal.throwIfAborted();
    const file=await contained(folder,path.join(folder,entry.name));
    const info=await stat(file);
    if(!info.isFile()||info.size!==entry.size||await engine.fileHash(file,{signal})!==entry.sha256)return;
  }
  return receipt;
}
function estimate(p,plan){
  let bytes=0;
  for(const {key,fromFrame,toFrame} of plan){
    const {width,height,fps}=p.profile,frames=toFrame-fromFrame;
    bytes+=frames*({alpha:width*height*.8,prores:width*height*.38,stems:384000/fps,wav:288000/fps,
      aac:34000/fps,h264:width*height*.035,hevc:width*height*.025}[key]||32);
  }
  return bytes;
}
function summary(job){
  const {id,projectId,revision,status,createdAt,finishedAt,progress,current,completed,count,error,name,items}=job;
  return {id,projectId,revision,status,createdAt,finishedAt,progress,current,completed,count,error,name,items,reviewed:false};
}
async function contained(root,file){
  const [parent,target]=await Promise.all([realpath(root),realpath(file)]);
  if(!target.startsWith(parent+path.sep))throw missing();
  return target;
}

// This queue is independent of reviewed publications. It never creates a cut,
// invokes a director, or advances/attaches anything to the working timeline.
export function manualExports(store,{media=engine}={}){
  const db=store.db,live=new Map();
  db.exec('CREATE TABLE IF NOT EXISTS manual_exports (id TEXT PRIMARY KEY,project TEXT NOT NULL,state TEXT NOT NULL,body TEXT NOT NULL)');
  const persist=job=>db.prepare('INSERT OR REPLACE INTO manual_exports VALUES(?,?,?,?)').run(job.id,job.projectId,job.status,JSON.stringify(job));
  const root=id=>path.join(store.paths(id).outputs,'manual');
  const target=job=>path.join(root(job.projectId),job.destination||job.id);
  const staging=job=>path.join(root(job.projectId),'.working-'+job.id);
  let stopped=false,chain=Promise.resolve();
  function get(project,id){
    if(!uid(id))throw missing();
    const current=live.get(id)?.job;
    if(current?.projectId===project)return current;
    const row=db.prepare('SELECT body FROM manual_exports WHERE id=? AND project=?').get(id,project);
    if(!row)throw missing();return JSON.parse(row.body);
  }
  function list(project){
    return db.prepare('SELECT id,body FROM manual_exports WHERE project=? ORDER BY rowid DESC LIMIT 30').all(project)
      .map(r=>summary(live.get(r.id)?.job||JSON.parse(r.body))).sort((a,b)=>Number(active(b.status))-Number(active(a.status))||b.createdAt-a.createdAt);
  }
  // After an interruption only a completely published directory is accepted.
  // A user-initiated retry takes the same saved revision, never the live cut.
  for(const {body} of db.prepare("SELECT body FROM manual_exports WHERE state IN ('queued','running')").all()){
    const job=JSON.parse(body);job.status='interrupted';job.error='上次退出时尚未完成，可继续导出原版本。';persist(job);
  }
  async function run(job,signal){
    const project=store.revision(job.projectId,job.revision);
    const plan=exportPlan(project,job.spec);
    const dir=staging(job);
    await mkdir(root(project.id),{recursive:true,mode:0o700});
    await contained(store.paths(project.id).outputs,root(project.id));
    if(await stat(target(job)).catch(()=>null)){
      const folder=await contained(root(project.id),target(job));
      const receipt=await verifyReceipt(job,plan,folder,signal).catch(()=>null);
      signal.throwIfAborted();
      if(receipt){job.items=receipt.items;return;}
      // Never overwrite a user's edits to an already published folder.
      job.destination=randomUUID();job.receipt=null;persist(job);
    }
    const final=target(job);
    await rm(dir,{recursive:true,force:true});await mkdir(dir,{mode:0o700});
    const free=await statfs(dir);
    if(free.bavail*free.bsize<estimate(project,plan)+64*1024*1024)throw Error('储存空间可能不足，请减少区间或导出格式。');
    const results=[],copied=new Map();
    for(const [index,part] of plan.entries()){
      signal.throwIfAborted();
      const {key,fromFrame,toFrame,laneId}=part;
      const name=itemName(part),output=path.join(dir,name);
      const window={fromFrame,toFrame};
      job.current={key,label:part.label,fromFrame,toFrame,lane:part.name};
      const options={directory:store.paths(project.id).directory,output,signal,window,
        onProgress:amount=>{job.progress=(index+Math.min(1,Math.max(0,amount)))/job.count;}};
      if(['h264','hevc','prores'].includes(key)){
        const result=await media.renderProject(project,{...options,format:key});
        await rm(result.srtPath,{force:true});
      }else if(['wav','aac','stems'].includes(key)){
        await media.renderSoundFile(project,{...options,format:key==='aac'?'aac':'wav',laneId});
      }else if(key==='alpha')await media.renderOverlay(project,options);
      else if(key==='otio'){
        for(const item of await interchange(project,window,output,signal)){
          if(!copied.has(item.name))copied.set(item.name,{...item,size:(await stat(path.join(dir,item.name))).size});
        }
      }
      else await writeFile(output,sidecar(project,window,key),{mode:0o600,signal});
      signal.throwIfAborted();
      const info=await stat(output);
      const sha256=await engine.fileHash(output,{signal});
      results.push({name,key,fromFrame,toFrame,laneId,size:info.size,sha256});
      job.completed=index+1;job.progress=job.completed/job.count;persist(job);
    }
    const manifest={id:job.id,kind:'manual-export',reviewed:false,revision:job.revision,profile:project.profile,items:results};
    const body=JSON.stringify({...manifest,media:[...copied.values()]},null,2);
    await writeFile(path.join(dir,'export.json'),body,{mode:0o600,signal});
    job.receipt=hash(body);persist(job);
    signal.throwIfAborted();
    await rename(dir,final);job.items=results;
  }
  function enqueue(job){
    if(stopped)throw fault('工作台正在关闭。',409);
    const entry={job,controller:new AbortController()},signal=entry.controller.signal;
    Object.assign(job,{status:'queued',progress:0,completed:0,error:null,finishedAt:null,current:null});
    live.set(job.id,entry);persist(job);
    const task=chain.then(async()=>{
      try{
        signal.throwIfAborted();job.status='running';persist(job);
        await run(job,signal);
        job.status='done';job.progress=1;job.completed=job.count;
      }catch(e){
        job.status=signal.aborted?(stopped?'interrupted':'cancelled'):'failed';
        job.error=job.status==='failed'?e.message.slice(0,600):job.status==='interrupted'?'工作台已退出，可重新导出。':null;
        await contained(store.paths(job.projectId).outputs,staging(job)).then(dir=>rm(dir,{force:true,recursive:true})).catch(()=>{});
      }finally{
        job.finishedAt=Date.now();job.current=null;
        live.delete(job.id);persist(job);
      }
    });
    chain=task.catch(()=>{});return summary(job);
  }
  function start(project,request){
    if(request.baseRevision!==project.revision||store.get(project.id).revision!==project.revision)throw fault('时间线已更新，请确认最新范围。',409);
    const {ranges,outputs,stemIds}=request;
    let plan;try{plan=exportPlan(project,{ranges,outputs,stemIds});}catch(e){throw fault(e.message,422);}
    const spec={outputs,ranges:ranges.map(({label,fromFrame,toFrame})=>({label,fromFrame,toFrame})),stemIds:outputs.includes('stems')?stemIds:[]};
    if(live.size>=12)throw fault('导出队列已满，请稍后重试。',409);
    for(const {job} of live.values())if(job.projectId===project.id&&job.revision===project.revision&&JSON.stringify(job.spec)===JSON.stringify(spec))return summary(job);
    return enqueue({id:randomUUID(),projectId:project.id,revision:project.revision,spec,count:plan.length,
      createdAt:Date.now(),name:ranges.length===1?ranges[0].label:ranges.length+' 个区间'});
  }
  function command(project,id,action){
    const job=get(project,id);
    if(action==='cancel'){
      if(!active(job.status))throw fault('任务已经结束。',409);
      live.get(id)?.controller.abort();return summary(job);
    }
    if(action==='retry'&&['cancelled','failed','interrupted'].includes(job.status))return enqueue(job);
    throw fault('本次导出不能执行该操作。',409);
  }
  async function folder(project,id){
    const job=get(project,id);
    if(job.status!=='done')throw fault('请等待本次导出完成。',409);
    return contained(store.paths(project).outputs,target(job));
  }
  async function close(){
    stopped=true;for(const {controller} of live.values())controller.abort();
    await chain;
  }
  return {list,start,command,folder,close,settled:()=>chain};
}
