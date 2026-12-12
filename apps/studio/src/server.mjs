import {listeningDeck} from './mix-listen.mjs';
import {typePlan} from '../www/type-design.js';
import {maxCube} from './color-grade.mjs';
import {validateMask} from '../www/clip-automation.js';
import {followMask} from './mask-follow.mjs';
import {gradeDiagnostic} from './grade-diagnostic.mjs';
import {compositionOrder,visiblePanes} from './viewport.mjs';
import {activeClips,isLocked} from '../www/tracks.js';
import {sourceAt,curveEdit} from '../www/clip-automation.js';
import {v8Readiness} from './v8-readiness.mjs';
import {sourceSelection} from './source-selection.mjs';
import {compareCompositions} from './composite-parity.mjs';
import {motionCatalog} from './motion-components.mjs';
import {paceNarration} from './style-audio-render.mjs';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {voiceLibrary} from './voices.mjs';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,mkdir,rm,stat,readdir,realpath,open} from 'node:fs/promises';
import {workspaceOptions} from '../www/workspace.js';
import {waveLimit} from './recorded-wave.mjs';
import {planeImage,followPoint} from './source-plane.mjs';
import {validFraming} from './framing.mjs';
import {scratch} from './media-runtime.mjs';
import {layerPlan} from '../www/effect-plans.js';
import {cutPreview,versionPreview} from './edit-preview.mjs';
import {deriveClip} from './derived-media.mjs';
import {validateAdjustments} from '../www/adjustments.js';
import {canvasChanges} from '../www/canvas-tools.js';
import {compileGraphic} from '../www/graphic-layer.js';
import {createStore,defaultRoot,fault,sortClips,validateClip} from './project.mjs';
import {createQueue} from './jobs.mjs';
import {createProxyStore} from './proxies.mjs';
import {timelinePlayback} from './timeline-playback.mjs';
import {draftPreviews} from './draft-preview.mjs';
import {currentStyle,selectedStyle} from './style-catalog.mjs';
import {editorScene,editorSceneFactory,compileSceneWithSound} from './scene-sound.mjs';
import {legacyLibrary} from './library.mjs';
import {createMusic} from './music.mjs';
import {alignAngles} from './angle-sync.mjs';
import {analyzeRhythm} from './clip-rhythm.mjs';
import {measureAudio} from './audio-meter.mjs';
import {manualExports} from './manual-export.mjs';
import * as media from './media.mjs';
import * as audio from './audio.mjs';
import {createDirector} from './production.mjs';
import {createStyleLibrary} from './style.mjs';
import {createFinalReviewer} from './independent-review.mjs';
import {reviewProject} from './review.mjs';
import {streamFile,saveUpload,downloadPublic,contained} from '../../../plugins/video-studio/workbench/media.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
import {guideTopics} from '../www/guide-data.js';
import {sequenceView} from './sequence-source.mjs';
import {profileDefault} from './kit-style.mjs';
import {creativeOperation} from './creative-service.mjs';
import {trackArtwork} from './track-art.mjs';

const web=path.resolve(here,'../www');
const json=(res,obj,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));};
async function readJson(req){
  let size=0,blocks=[];
  for await(const block of req){size+=block.length;if(size>3*1024*1024)throw fault('请求太大。',413);blocks.push(block);}
  try{return blocks.length?JSON.parse(Buffer.concat(blocks)):{};}catch{throw fault('请求内容无效。',400);}
}
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function disclose(p){return {...p,...p.luts&&{luts:p.luts.map(({path,...a})=>a)},assets:p.assets.map(({path,...a})=>a)};}
function exposeJob(j){const {snapshot,priorCandidates,published,...safe}=j;return {...safe,creativeEngine:j.creativeResult?.engine||(['produce','revise'].includes(j.kind)?j.input?.engine:snapshot?.lastDirection?.engine),publishedFolder:published?.video?path.dirname(published.video):undefined,files:j.files?Object.keys(j.files):[]};}
function openWithMac(file,reveal=false){
  if(process.platform!=='darwin')throw fault('系统打开操作需要 macOS。');
  const child=spawn('/usr/bin/open',reveal?['-R',file]:[file],{stdio:'ignore',detached:true});child.unref();
}
async function nativeOwner(root) {
  await mkdir(root,{recursive:true,mode:0o700});
  // SQLite owns the OS file lock. A crash releases it even if startup never wrote a PID.
  const lease=new DatabaseSync(path.join(root,'service-owner.sqlite'));
  try{lease.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner (id INTEGER);');}
  catch(e){lease.close();if(e.errcode===5||e.errcode===6||/locked|busy/i.test(e.message))throw fault('此资料库已由打开的工作台管理。',409);throw e;}
  return async()=>{lease.exec('ROLLBACK');lease.close();};
}
export async function startStudio({root=defaultRoot(),port=0,legacyRoot,dependencies={},owner=true}={}) {
  const release=owner?await nativeOwner(root):async()=>{};
  const subscribers=new Map();
  function onRevision(id,revision){
    for(const stream of subscribers.get(id)||[]){
      if(!stream.writableEnded&&!stream.destroyed&&!stream.write('data: '+revision+'\n\n'))stream.end();
    }
  }
  const store=createStore(root,{probeMedia:dependencies.probeMedia||media.probeMedia,onRevision});
  store.db.exec('CREATE TABLE IF NOT EXISTS studio_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const styles=dependencies.styles||createStyleLibrary(root);
  const deck=listeningDeck(store);
  const artwork=trackArtwork(),versionsInFlight=new Map();
  const shortlist=sourceSelection(store,dependencies.sourceSelection);
  const drafts=draftPreviews(store,dependencies.media||media);
  const proxies=createProxyStore(store,dependencies.media||media);
  const exportsQueue=manualExports(store);
  const playback=timelinePlayback(store,dependencies.media||media,drafts,proxies);
  const director=dependencies.director||createDirector({store,styleLibrary:styles,media,audio,drafts,proxies,exportsQueue});
  const standardLibrary=path.resolve(root)===path.resolve(defaultRoot())&&!process.env.STUDIO_DATA_ROOT;
  const movies=path.join(os.homedir(),'Movies','Video Studio');
  const deliveryRoot=process.env.STUDIO_DELIVERY_ROOT||(standardLibrary?path.join(movies,'交付'):path.join(root,'deliveries'));
  const blindRoot=process.env.STUDIO_REVIEW_ROOT||(standardLibrary?path.join(movies,'盲评工作台'):root);
  const queue=createQueue({store,director,deliveryRoot,styles,media:dependencies.media||media,reviewProject:dependencies.reviewProject||reviewProject,
    finalReviewer:dependencies.finalReviewer??createFinalReviewer({store,media:dependencies.media||media}),
    transcribeForReview:audio.transcribe,
    comparePreview:(p,options)=>compareCompositions(p,{...options,drafts,cache:store.paths(p.id).cache}),
    async prepare(project,{signal,onProgress,kind,message}){
      if(['produce','revise'].includes(kind)&&!currentStyle(project.style))throw fault('请先在风格库为此历史工程选用当前风格，再继续自动剪辑。');
      if(kind==='produce'&&styles.get){
        const ready=v8Readiness(await styles.get(project.style.id,project.style.version));
        if(ready&&!ready.ready)throw fault('此风格尚未就绪：'+ready.problems.join('，'),409);
      }
      if(kind==='produce'&&director.prepareAudio)project=await director.prepareAudio(project.id,{signal,message});
      if(project.settings.voiceMode==='original'&&project.mode!=='interview')return;
      const caps=await audio.audioCapabilities();
      if(project.settings.voiceMode==='preset'&&!caps.preset)throw fault('本机尚未准备 Qwen 预置中文声音。请在工作台设置中点击“准备本地预置男声”，完成后继续本工程。',409);
      const features=[];
      if((project.mode==='interview'||['import','system','clone','preset'].includes(project.settings.voiceMode))&&!caps.transcription)features.push('speech');
      if(project.settings.voiceMode==='clone'&&!caps.clone)features.push('clone');
      if(features.length){const {prepareMedia}=await import('../scripts/prepare-media.mjs');for(const f of features){onProgress('首次准备本机组件 · '+f);await prepareMedia(f,{signal,onProgress});}}
    }});
  const legacy=legacyLibrary(legacyRoot),music=createMusic(store),voices=voiceLibrary(store);
  const token=randomBytes(32).toString('base64url'),cookie=randomBytes(32).toString('base64url');
  let opened=false,authority,stopped=false,blindHandler,install,installChild;
  const staged=new Map();
  async function fileFor(j,key){if(!j.files?.[key])throw fault('此文件尚未生成。',404);return contained(j.files[key],store.paths(j.projectId).outputs);}
  const server=http.createServer(async(req,res)=>{
    try{
      if(req.headers.host!==authority)throw fault('本地工作台地址无效。',403);
      const origin='http://'+authority;
      if(req.headers.origin&&req.headers.origin!==origin)throw fault('请求来源无效。',403);
      const url=new URL(req.url,origin);
      res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Permissions-Policy','camera=(), microphone=(self), display-capture=()');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      const method=req.method;
      if(url.pathname.startsWith('/open/')&&method==='GET'&&!opened&&equal(url.pathname.slice(6),token)){
        opened=true;res.writeHead(303,{Location:process.env.STUDIO_START_VIEW==='blind'?'/blind':'/', 'Set-Cookie':'vs_'+authority.split(':')[1]+'='+cookie+'; HttpOnly; Path=/; SameSite=Strict','Cache-Control':'no-store'});return res.end();
      }
      const cookies=Object.fromEntries((req.headers.cookie||'').split('; ').filter(Boolean).map(s=>s.split('=')));
      if(!equal(cookies['vs_'+authority.split(':')[1]],cookie))throw fault('请从工作台启动入口打开。',403);
      const parts=url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if(parts[0]==='blind'||(parts[0]==='api'&&parts[1]==='blind')){
        if(!blindHandler){const {createBlindRoutes}=await import('./blind-routes.mjs');const {createBlindReview}=await import('./blind-review.mjs');blindHandler=createBlindRoutes({blind:createBlindReview(blindRoot),store});}
        return await blindHandler(req,res,url);
      }
      if(parts[0]!=='api'){
        const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
        const pageFiles=['index.html','app.js','motion-clock.js','timeline-player.js','media-stream.js','frame-clock.js','trim-monitor.js','mask-path.js','plane-track.js','layer-links.js','lens-effects.js','lens-editor.js','type-design.js','type-panel.js','mix-routing.js','mix-console.js','music-fit.js','music-panel.js','motion-anchor.js','follow-panel.js','kit-lab.js','kit-canvas.js','kit-layout.js','kit-library.css','timeline.js','studio.css','timeline.css','workbench.css','workbench-links.js','guide.js','guide-data.js','guide-controls.js','control-state.js','retime.js','speed-room.js','clip-automation.js','advanced-inspector.js','advanced-inspector.css','adjustments.js','desk.js','splice.js','workspace.js','tracks.js','track-panel.js','precision.js','paired-cut.js','monitor-tools.js','monitor-guides.js','plane-editor.js','voice-room.js','voice-input.js','punch-processor.js','envelopes.js','envelope-editor.js','mask-editor.js','effect-plans.js','effect-gallery.js','frame-tools.js','color-grade.js','color-room.js','caption-room.js','captions.js','library-tools.js','library-room.js','export-model.js','export-room.js','audio-meter.js','clip-rhythm.js','rhythm-room.js','style-desk.js','settings-desk.js','media-page.js','version-browser.js','version-pair.js','quick-find.js','angles.js','graphic-layer.js','graphic-room.js','canvas-tools.js','canvas-room.js','camera-room.js','glass.css'];
        const helpImage=guideTopics.some(topic=>name==='guide/'+topic.figure+'.jpg');
        if((!pageFiles.includes(name)&&!helpImage)||method!=='GET')throw fault('页面不存在。',404);
        res.setHeader('Content-Type',helpImage?'image/jpeg':name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
        res.setHeader('Cache-Control','no-store');return res.end(await readFile(path.join(web,name)));
      }
      const [,kind,id,action,part,leaf]=parts;
      if(kind==='workspace'&&!id&&['GET','POST'].includes(method)){
        const key='interface-v1';
        if(method==='GET')return json(res,workspaceOptions(JSON.parse(store.db.prepare('SELECT value FROM studio_preferences WHERE key=?').get(key)?.value||'{}')));
        const value=workspaceOptions(await readJson(req));
        store.db.prepare('INSERT OR REPLACE INTO studio_preferences VALUES(?,?)').run(key,JSON.stringify(value));
        return json(res,value);
      }
      if(kind==='motion-components'&&!id&&method==='GET')return json(res,motionCatalog);
      if(kind==='status'&&method==='GET')return json(res,{media:await media.mediaCapabilities(),audio:await audio.audioCapabilities(),install,cloudMusic:music.connected()});
      if(kind==='prepare'&&method==='POST'){
        const b=await readJson(req);if(!['render','speech','clone','preset'].includes(b.feature))throw fault('未知安装项。');
        if(install?.state==='running')throw fault('已有组件正在准备。',409);
        install={feature:b.feature,state:'running',message:'正在准备本机依赖'};
        installChild=spawn(process.execPath,[path.resolve(here,'../scripts/prepare-media.mjs'),b.feature],{stdio:['ignore','pipe','pipe']});
        const observe=d=>{install.message=String(d).trim().slice(-250);};installChild.stdout.on('data',observe);installChild.stderr.on('data',observe);
        installChild.on('error',e=>{install={...install,state:'failed',message:e.message};});
        installChild.on('close',code=>{install={...install,state:code===0?'done':'failed'};installChild=null;});return json(res,install,202);
      }
      if(kind==='voices'&&method==='GET')return json(res,await voices.list());
      if(kind==='account'&&method==='GET')return json(res,await director.account());
      if(kind==='login'&&method==='POST'){
        const data=await director.login();const u=data.authUrl||data.verificationUrl;
        if(u){const v=new URL(u);if(v.protocol==='https:'&&['auth.openai.com','auth0.openai.com','chatgpt.com','auth.chatgpt.com'].includes(v.hostname))openWithMac(v.href);}
        return json(res,data);
      }
      if(kind==='music'&&id==='connection'&&method==='POST')return json(res,music.connect((await readJson(req)).key));
      if(kind==='styles'){
        if(method==='GET'&&!id)return json(res,(await styles.list()).map(style=>{
          const pin=store.db&&profileDefault(store.db,style);
          return pin?{...style,personal:{name:pin.name,version:pin.version}}:style;
        }));
        if(method==='POST'&&['learn','preferences'].includes(id))throw fault('制作风格目录只读。',410);
        if(method==='GET'&&id&&action&&part==='references'){
          const ref=await styles.getReference(id,action,leaf);if(!ref?.path||ref.verified===false)throw fault('参考文件尚未核验。',404);
          if(url.searchParams.get('view')==='poster'){
            if(!ref.verified||!/^[a-f0-9]{64}$/.test(ref.sha256)||!['image','video'].includes(ref.kind))
              throw fault('该参考没有已验证的画面。',404);
            const at=ref.duration>1?Math.min(2200,Math.floor(ref.duration*180)):0;
            const image=await artwork(path.join(root,'cache','styles'),ref,'poster',at);
            return await streamFile(req,res,image);
          }
          return await streamFile(req,res,ref.path);
        }
        if(method==='GET'&&id){const style=await styles.get(id,action);return json(res,{...style,readiness:v8Readiness(style)});}
      }
      if(kind==='legacy'&&method==='GET')return json(res,await legacy.list());
      if(kind==='legacy-editor'&&method==='POST'){
        const p=(await legacy.list()).find(p=>p.id===id);if(!p?.editor)throw fault('此工程没有登记旧编辑入口。',404);
        openWithMac(p.editor);return json(res,{opened:true});
      }
      if(kind==='jobs'&&id){
        if(method==='GET'&&!action)return json(res,exposeJob(store.getJob(id)));
        if(method==='POST'&&action==='direction')return json(res,exposeJob(await queue.redirect(id,await readJson(req))),202);
        if(method==='POST'&&action==='pause')return json(res,exposeJob(queue.pause(id)));
        if(method==='POST'&&action==='resume')return json(res,exposeJob(queue.resume(id,await readJson(req))));
        if(['GET','HEAD'].includes(method)&&action==='file')return await streamFile(req,res,await fileFor(store.getJob(id),part),{download:url.searchParams.has('download')});
        if(method==='POST'&&action==='reveal'){const j=store.getJob(id);const key=part||'video';const delivered=j.published?.[key];const file=delivered?await contained(delivered,deliveryRoot).catch(()=>fileFor(j,key)):await fileFor(j,key);openWithMac(file,true);return json(res,{opened:true});}
      }
      if(kind==='imports'){
        if(method==='POST'&&!id){const key=randomUUID(), dir=path.join(root,'incoming',key);await mkdir(path.join(dir,'assets'),{recursive:true,mode:0o700});staged.set(key,dir);return json(res,{id:key},201);}
        const dir=staged.get(id);if(!dir)throw fault('临时导入已过期。',404);
        if(method==='POST'&&action==='file'){
          const name=decodeURIComponent(req.headers['x-project-path']||req.headers['x-file-name']||'');let dst;
          if(name==='project.vstudio.json'||/^style\/(?:manifest|spec)\.json$/.test(name)||/^style\/media\/[a-f0-9]{64}\.[a-z0-9]{1,5}$/.test(name))dst=path.join(dir,name);
          else if(/^(?:assets\/)?[a-f0-9]{64}\.[a-z0-9]{1,8}$/i.test(name))dst=path.join(dir,'assets',path.basename(name));
          else throw fault('文件不属于导出工程。');
          await mkdir(path.dirname(dst),{recursive:true,mode:0o700});
          await saveUpload(req,dst,12*1024**3);return json(res,{saved:true});
        }
        if(method==='POST'&&action==='open'){
          try{return json(res,disclose(await store.importSnapshot(path.join(dir,'project.vstudio.json'),styles)),201);}
          finally{staged.delete(id);await rm(dir,{recursive:true,force:true});}
        }
      }
      if(kind==='projects'){
        if(!id&&method==='GET')return json(res,store.list());
        if(!id&&method==='POST'){const b=await readJson(req);b.style=await pinnedStyle(styles,b.style);return json(res,disclose(store.create(b)),201);}
        if(!id)throw fault('缺少工程编号。');
        const p=store.get(id);
        if(action==='versions'&&!part&&method==='GET'){
          const before=url.searchParams.has('before')?Number(url.searchParams.get('before')):undefined;
          return json(res,store.versions(id,before));
        }
        if(['version-frame','fork','sequence','creative'].includes(action)&&method==='POST'&&!part){
          const b=await readJson(req),controller=new AbortController();
          const abort=()=>{if(!res.writableEnded)controller.abort();};
          res.once('close',abort);
          if(stopped||res.destroyed)controller.abort();
          let settle;
          versionsInFlight.set(controller,new Promise(r=>{settle=r;}));
          try{
            controller.signal.throwIfAborted();
            if(action==='creative'){
              const {jpeg,project,data,info}=await creativeOperation(store,p,b,controller.signal);
              if(b.part==='export'&&b.toFinder===true){
                const {name,version}=data.item;
                const title=name.replace(/[^\p{L}\p{N}_ -]/gu,'-').slice(0,32);
                const file=path.join(store.paths(id).outputs,title+'-v'+version+'-'+randomUUID().slice(0,8)+'.vstkit.json');
                await writeFile(file,JSON.stringify(data,null,2),{mode:0o600,flag:'wx'});
                (dependencies.openExport||openWithMac)(file,true);
                return json(res,{filename:path.basename(file)});
              }
              if(jpeg){res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(jpeg);}
              return json(res,project?{project:disclose(project),info}:data);
            }
            if(action==='sequence'){
              const {project,clipId,reused}=await store.placeSequence(id,b,controller.signal);
              return json(res,{project:disclose(project),clipId,reused},201);
            }
            if(action==='fork')return json(res,disclose(await store.fork(id,b,styles,controller.signal)),201);
            if(!Number.isSafeInteger(b.revision)||b.revision<1||!Number.isSafeInteger(b.frame)||b.frame<0)
              throw fault('请选择有效的版本和预览帧。');
            const original=store.revision(id,b.revision);
            const source=b.burnCaptions===undefined?original:sequenceView(original,b.burnCaptions);
            if(!activeClips(source).some(c=>!c.hidden&&c.enabled!==false&&b.frame<c.start+c.duration))
              throw fault('预览帧超出此版本的范围。');
            const still=await drafts.still(source,b.frame,controller.signal,null,{key:'history-960-1',quality:'proxy'});
            const bytes=await readFile(path.join(store.paths(id).cache,'drafts',still.name));
            res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(bytes);
          }finally{res.off('close',abort);versionsInFlight.delete(controller);settle();}
        }
        if(action==='revisions'&&method==='GET'){
          const streams=subscribers.get(id)||new Set();
          subscribers.set(id,streams);streams.add(res);
          res.on('close',()=>{streams.delete(res);if(!streams.size)subscribers.delete(id);});
          res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});
          res.write('data: '+p.revision+'\n\n');return;
        }
        if(!action&&method==='GET')return json(res,disclose(p));
        if(action==='configure'&&method==='POST'){
          const b=await readJson(req);
          if('creativeProfile' in b.changes)throw fault('请在资源库中确认风格偏好。');
          if('style' in b.changes)b.changes.style=await pinnedStyle(styles,b.changes.style);
          const wasOnline=store.get(id).settings.sourceScope!=='project';
          const saved=store.configure(id,b.baseRevision,b.changes);
          if(wasOnline&&saved.settings.sourceScope==='project'){
            shortlist.stop(id);
            await queue.stopPublicSearch(id);
          }
          return json(res,disclose(store.get(id)));
        }
        if(action==='listen'){
          if(part&&['GET','HEAD'].includes(method))return await streamFile(req,res,deck.file(p,part));
          if(part&&method==='POST')return json(res,deck.mark(p,part,await readJson(req)));
          if(part&&method==='DELETE'){await deck.discard(part,id);return json(res,{ok:true});}
          if(!part&&method==='POST'){
            const cancel=new AbortController(),abort=()=>{if(!res.writableEnded)cancel.abort();};
            res.once('close',abort);
            try{return json(res,await deck.generate(p,await readJson(req),cancel.signal));}
            finally{res.off('close',abort);}
          }
        }
        if(action==='edits'&&method==='POST'){const b=await readJson(req);return json(res,disclose(store.apply(id,b.baseRevision,b.commands,'user')));}
        if(action==='history'&&!part&&method==='GET')return json(res,store.history(id));
        if((action==='undo'||action==='redo')&&!part&&method==='POST'){
          const b=await readJson(req);
          return json(res,disclose(store[action](id,b.baseRevision)));
        }
        if(['audio-levels','sync-angles','rhythm'].includes(action)&&!part&&method==='POST'){
          const controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};
          res.once('close',abort);
          try{
            const fn=action==='sync-angles'?alignAngles:action==='rhythm'?analyzeRhythm:measureAudio;
            const out=await fn(p,store.paths(id).cache,await readJson(req),controller.signal);
            if(store.get(id).revision!==p.revision)throw fault('工程已更新，请重新读取。',409);
            if(!Buffer.isBuffer(out))return json(res,out);
            res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'no-store'});
            return res.end(out);
          }
          finally{res.off('close',abort);}
        }
        if(action==='exports'){
          if(!part&&method==='GET')return json(res,exportsQueue.list(id));
          if(!part&&method==='POST')return json(res,exportsQueue.start(p,await readJson(req)),202);
          if(part&&method==='POST'&&leaf==='show'){
            (dependencies.openExport||openWithMac)(await exportsQueue.folder(id,part));return json(res,{opened:true});
          }
          if(part&&method==='POST'&&['cancel','retry'].includes(leaf))return json(res,exportsQueue.command(id,part,leaf));
          throw fault('请选择有效的导出操作。',422);
        }
        if(action==='media-shelf'&&!part&&method==='GET')return json(res,store.mediaShelf(id));
        if(action==='reuse'&&!part&&method==='POST'){
          const controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};
          res.once('close',abort);
          try{return json(res,disclose(await store.reuseAssets(id,await readJson(req),controller.signal)));}
          finally{res.off('close',abort);}
        }
        if(action==='media-status'&&!part&&method==='GET'){
          const controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};
          res.once('close',abort);
          try{
            const missing=[];
            for(const a of p.assets){
              controller.signal.throwIfAborted();
              try{await media.verifyOriginal(a,controller.signal);}
              catch(e){controller.signal.throwIfAborted();missing.push({id:a.id,reason:e.code==='ENOENT'?'文件离线':'指纹或读取异常'});}
            }
            return json(res,{missing,revision:p.revision});
          }finally{res.off('close',abort);}
        }
        if(action==='luts'&&!part&&method==='POST'){
          const blocks=[];let size=0;
          for await(const block of req){
            size+=block.length;if(size>maxCube)throw fault('单份调色表不能超过 20 MB。',413);
            blocks.push(block);
          }
          const name=decodeURIComponent(req.headers['x-file-name']||'调色表.cube');
          const result=store.addLut(id,Number(req.headers['x-project-revision']),name,Buffer.concat(blocks));
          return json(res,disclose(result),201);
        }
        if(action==='proxies'&&!part&&['GET','POST'].includes(method)){
          const cancel=new AbortController(),abort=()=>{if(!res.writableEnded)cancel.abort();};
          res.once('close',abort);
          try{
            if(method==='GET')return json(res,await proxies.list(p,cancel.signal));
            const b=await readJson(req);
            if(b.baseRevision!==p.revision)throw fault('工程已更新，请重新打开代理管理。',409);
            return json(res,await proxies.apply(p,b,cancel.signal));
          }finally{res.off('close',abort);}
        }
        if(action==='playback'&&['GET','HEAD'].includes(method)){
          const cancel=new AbortController(),aborted=()=>{if(!res.writableEnded)cancel.abort();};
          res.once('close',aborted);
          const integer=name=>url.searchParams.has(name)&&/^\d+$/.test(url.searchParams.get(name))?Number(url.searchParams.get(name)):NaN;
          try{
            if(part) return await streamFile(req,res,await playback.file(p,part,{revision:integer('revision'),identity:url.searchParams.get('identity'),fragment:url.searchParams.get('fragment')==='1',quality:url.searchParams.get('quality'),signal:cancel.signal}));
            if(method!=='GET')throw fault('请选择预览文件。',404);
            return json(res,await playback.describe(p,{revision:integer('revision'),frame:integer('frame'),mode:url.searchParams.get('mode'),quality:url.searchParams.get('quality'),signal:cancel.signal}));
          }finally{res.off('close',aborted);}
        }
        if(['cut-preview','version-clip','derive','adjust-frame','graphic-frame','caption-frame','canvas-frame','plane-image','track-point','track-mask','follow-still'].includes(action)&&!part&&method==='POST'){
          const b=await readJson(req),controller=new AbortController(),signal=controller.signal;
          const abort=()=>{if(!res.writableEnded)controller.abort();};
          res.once('close',abort);
          try{
            if(b.baseRevision!==p.revision)throw fault('工程已更改，请重新读取。',409);
            if(action==='cut-preview'||action==='version-clip'){
              const play=action==='cut-preview'?cutPreview:versionPreview;
              const {fromFrame,toFrame,bytes}=await play(store,p,b,signal);
              res.writeHead(200,{'Content-Type':'video/mp4','Cache-Control':'no-store','X-From-Frame':fromFrame,'X-To-Frame':toFrame});
              return res.end(bytes);
            }
            if(action==='derive'){
              const result=await deriveClip(store,p,b,signal);
              return json(res,{project:disclose(result.project),clipId:result.id});
            }
            if(Object.hasOwn(b,'newLayer')){
              if(!['adjust-frame','track-mask'].includes(action)||!b.newLayer||b.clipId!==b.newLayer.id)
                throw fault('请检查预览图层。');
              let ops;
              try{ops=layerPlan(p,b.newLayer);}catch(e){throw fault(e.message,422);}
              const draft=await scratch(store.paths(id).cache,d=>store.preview(id,p.revision,ops,d));
              p.timeline=draft.timeline;
            }
            if(action==='canvas-frame'){
              try{
                const from=new Map(p.timeline.clips.map(c=>[c.id,c]));
                for(const change of canvasChanges(p,b.frame,b.windows)){
                  const layer=from.get(change.id);
                  Object.assign(layer,change.changes);validateClip(layer,p);
                }
              }catch(e){throw fault(e.message);}
            }else if(action==='caption-frame'){
              try{
                const existing=p.timeline.clips.find(c=>c.id===b.clipId);
                const {start,duration,text,laneId,style}=b.caption;
                if(existing&&(existing.track!=='caption'||isLocked(p,existing)))throw Error('请先选中未锁定的字幕。');
                const c={...existing,id:b.clipId,track:'caption',text,start,duration,laneId};
                Object.assign(c,typePlan({...c,style:{}},style)[0].changes);
                validateClip(c,p);
                if(!Number.isSafeInteger(b.frame)||b.frame<c.start||b.frame>=c.start+c.duration)throw Error('请在字幕内预览。');
                if(existing)Object.assign(existing,c);else p.timeline.clips.push(c);
                sortClips(p.timeline.clips);
              }catch(e){throw fault(e.message,422);}
            }else if(action==='graphic-frame'){
              try{
                const {clip}=compileGraphic(p,b.graphic);
                validateClip(clip,p);
                if(!Number.isInteger(b.frame)||b.frame<clip.start||b.frame>=clip.start+clip.duration)throw Error('预览帧需在图层内。');
                if(b.graphic.edit)p.timeline.clips[p.timeline.clips.findIndex(c=>c.id===clip.id)]=clip;
                else p.timeline.clips.push(clip);
                sortClips(p.timeline.clips);
              }catch(e){throw fault(e.message,422);}
            }else{
              const c=p.timeline.clips.find(c=>c.id===b.clipId);
              if(!c||c.track!=='video'&&!c.adjustment||isLocked(p,c)&&!['track-mask','follow-still'].includes(action)||!Number.isSafeInteger(b.frame)||b.frame<c.start||b.frame>=c.start+c.duration)
                throw fault('请选择未锁定的画面和片段内的帧。');
              if(action==='plane-image'||action==='track-point'||action==='track-mask'){
                const result=await (action==='plane-image'?planeImage:action==='track-mask'?followMask:followPoint)(p,c,b,store.paths(id).cache,signal);
                if(store.get(id).revision!==p.revision)throw fault('工程已更改，请重试。',409);
                if(action!=='plane-image')return json(res,result);
                res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});return res.end(result);
              }
              if(Object.hasOwn(b,'ramp')){
                if(c.track!=='video')throw fault('变速需要录像。');
                Object.assign(c,curveEdit(c,b.ramp));validateClip(c,p);
              }
              if(Object.hasOwn(b,'framing')){
                if(c.track!=='video'||b.framing!=null&&!validFraming(b.framing,c.duration))throw fault('取景轨迹无效。');
                c.framing=b.framing;
              }
              // p is a detached read. Only accept visual values, never a path or a filter expression.
              if(action!=='follow-still'){c.pictureAdjust=b.pictureAdjust;c.layer=b.layer;}
              if(Object.hasOwn(b,'pictureEffects')){
                c.pictureEffects=b.pictureEffects;
                try{validateClip(c,p);}catch(e){throw fault(e.message,422);}
              }
              if(Object.hasOwn(b,'envelope'))c.envelope=b.envelope;
              if(Object.hasOwn(b,'mask'))c.mask=b.mask;
              try{validateMask(c.mask);validateAdjustments(c,p.assets.find(a=>a.id===c.assetId));}catch(e){throw fault(e.message);}
            }
            let preview=p;
            if(action==='follow-still'){
              preview=gradeDiagnostic(p,b.clipId,b.frame,'sample');
              const source=p.timeline.clips.find(c=>c.id===b.clipId);
              if(source?.pictureEffects)preview.timeline.clips[0].pictureEffects=source.pictureEffects;
            }
            if(action==='adjust-frame'&&b.inspectGrade!=null){
              try{preview=gradeDiagnostic(p,b.clipId,b.frame,b.inspectGrade);}
              catch(e){throw fault(e.message,422);}
            }
            const still=await drafts.still(preview,b.frame,signal);
            const bytes=await readFile(path.join(store.paths(id).cache,'drafts',still.name));
            if(store.get(id).revision!==p.revision)throw fault('工程已更改，请重试。',409);
            res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(bytes);
          }finally{res.off('close',abort);}
        }
        if(action==='draft'&&!part&&method==='POST'){
          const b=await readJson(req);const d=await drafts.open(p,b.fromFrame??0);
          return json(res,{...d,url:'/api/projects/'+id+'/draft/'+d.name});
        }
        if(action==='draft'&&/^[a-f0-9]{16}-1-\d+-\d+\.mp4$/.test(part||'')&&['GET','HEAD'].includes(method)){
          const dir=path.join(store.paths(id).cache,'drafts');
          return await streamFile(req,res,await contained(path.join(dir,part),dir));
        }
        if(action==='select'&&method==='POST'){const b=await readJson(req);if(b.clipId&&!p.timeline.clips.some(c=>c.id===b.clipId))throw fault('片段不存在。');store.setMeta(id,{selection:b});return json(res,{ok:true});}
        if(action==='v8-readiness'&&method==='GET')return json(res,v8Readiness(await styles.get(p.style.id,p.style.version)));
        if(action==='source-options'&&method==='POST'){
          const b=await readJson(req);
          return json(res,part==='pick'?await shortlist.pick(p,b.items):await shortlist.find(p,b.query,b.kind));
        }
        if(action==='facts'&&method==='GET')return json(res,{facts:p.facts||[],notes:p.directorNotes||[],anchors:p.sourceAnchors||[]});
        if(action==='facts'&&part&&leaf==='open'&&method==='POST'){
          const fact=/^\d+$/.test(part)&&p.facts?.[Number(part)];
          if(!fact?.url)throw fault('工程中没有这条出处。',404);
          let link;try{link=new URL(fact.url);}catch{throw fault('出处网址无效。');}
          if(!['https:','http:'].includes(link.protocol)||link.username||link.password)throw fault('出处需要公开的网页地址。');
          (dependencies.openSource||openWithMac)(link.href);return json(res,{opened:true});
        }
        if(action==='jobs'&&method==='GET')return json(res,store.listJobs(id).map(exposeJob));
        if(action==='jobs'&&method==='POST'){const {kind,...input}=await readJson(req);return json(res,exposeJob(queue.enqueue(id,kind,input)),202);}
        if(action==='transcript'&&method==='POST'){const b=await readJson(req);if(!(await audio.audioCapabilities()).transcription){const {prepareMedia}=await import('../scripts/prepare-media.mjs');await prepareMedia('speech',{});}return json(res,await director.transcribe(id,{assetId:b.assetId}));}
        if(action==='restore-sentence'&&method==='POST'){const b=await readJson(req);await director.restoreUtterance(id,b);return json(res,disclose(store.get(id)));}
        if(action==='learn-style'&&method==='POST')throw fault('制作风格目录只读。',410);
        if(action==='scene'&&(!part||part==='preview')&&!leaf&&parts.length<=5&&method==='POST'){const b=await readJson(req);
          if(b.baseRevision!==p.revision)throw fault('时间线已更新，请重新选择入点。',409);
          const source=part==='preview'&&b.previewStyle?b.previewStyle:p.style;
          const style=await styles.get(source.id,source.version);
          const scene=editorScene(p,b,style,part==='preview'&&b.stage==='source');
          const factory=editorSceneFactory(styles,p);
          if(part==='preview'){
            const controller=new AbortController(),abort=()=>{if(!res.writableEnded)controller.abort();};
            res.once('close',abort);
            try{
              let frame=b.actionFrame;
              if(b.stage!=='source'){
                // Compile into the detached snapshot only. Do not generate or
                // import sound, write timeline history or create any jobs.
                const layers=factory.compileScene(scene,p.profile);
                const hit=b.stage==='end'?layers.at(-1):layers[0];
                if(!hit)throw fault('该模板没有可预览的图层。');
                frame=hit.start+Math.min(hit.duration-1,Math.round(p.profile.fps*.32));
                for(const layer of layers)validateClip(layer,p);
                p.timeline.clips.push(...layers);sortClips(p.timeline.clips);
              }
              if(!Number.isSafeInteger(frame)||frame<0||frame>=86400*p.profile.fps)throw fault('请选择片段内的帧。');
              const still=await drafts.still(p,frame,controller.signal);
              const bytes=await readFile(path.join(store.paths(id).cache,'drafts',still.name));
              if(store.get(id).revision!==p.revision)throw fault('工程已更改，请重试。',409);
              res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store','X-Frame':String(frame)});
              return res.end(bytes);
            }finally{res.off('close',abort);}
          }
          const out=await store.placeScene(id,p.revision,stage=>compileSceneWithSound(factory,store,p,scene,stage));
          return json(res,disclose(out));}
        if(action==='legacy'&&method==='POST'){const b=await readJson(req);const a=await legacy.item(b.projectId,b.itemId);return json(res,await store.addAsset(id,a.path,{...a.source,name:a.name,legacyProject:b.projectId,legacyItem:a.id,legacyStatus:a.status}),201);}
        if(action==='cloud-music'&&method==='POST')return json(res,await music.compose(id,await readJson(req)),201);
        if(action==='music-receipt'&&part&&method==='GET')return json(res,await music.check(id,part));
        if(action==='reconcile-music'&&method==='POST')return json(res,disclose(music.reconcile(id,await readJson(req))));
        if(action==='assets'&&part&&['thumb','poster','waveform'].includes(leaf)&&method==='GET'){
          const asset=p.assets.find(a=>a.id===part);if(!asset)throw fault('素材不存在。',404);
          const file=await artwork(store.paths(id).cache,asset,leaf,Number(url.searchParams.get('ms')||0));
          return await streamFile(req,res,file);
        }
        if(action==='assets'&&part&&['GET','HEAD'].includes(method)){
          const a=p.assets.find(a=>a.id===part);if(!a)throw fault('素材不存在。',404);return await streamFile(req,res,await contained(a.path,store.paths(id).assets));
        }
        if(action==='recordings'&&!part&&method==='POST'){
          const tmp=path.join(store.paths(id).cache,'record-'+randomUUID()+'.wav');
          try{
            await saveUpload(req,tmp,waveLimit);
            const project=await store.placeRecording(id,tmp,{baseRevision:Number(req.headers['x-project-revision']),
              start:Number(req.headers['x-take-frame']),requestId:req.headers['x-take-id']});
            return json(res,disclose(project),201);
          }finally{await rm(tmp,{force:true});}
        }
        if((action==='assets'||action==='url')&&!part&&method==='POST'){
          let name,source={};let remote;
          if(action==='url'){
            if(p.settings.sourceScope==='project')throw fault('本工程仅使用已有素材。');
            const b=await readJson(req);
            if(new URL(b.url).protocol==='https:'){
              const asset=await shortlist.direct(id,b.url,b.rights);
              return json(res,{...asset,path:undefined},201);
            }
            remote=b.url;name=path.basename(new URL(remote).pathname);source={url:remote,rights:b.rights||'使用范围待核'};
          }
          else name=decodeURIComponent(req.headers['x-file-name']||'media');
          name=path.basename(name||'media').slice(0,180);
          const tmp=path.join(store.paths(id).cache,'import-'+randomUUID()+path.extname(name).replace(/[^.a-zA-Z0-9]/g,'').slice(0,10));
          try{if(remote)await downloadPublic(remote,tmp);else await saveUpload(req,tmp,12*1024**3);
            if(action==='assets'&&req.headers['x-relink-asset']){
              const relink=decodeURIComponent(req.headers['x-relink-asset']),baseRevision=Number(req.headers['x-project-revision']);
              if(!p.assets.some(a=>a.id===relink)||!Number.isInteger(baseRevision))throw fault('请指定要重连的素材和工程版本。');
              const {revision}=await store.addAsset(id,tmp,{name},{relink,baseRevision});
              return json(res,{revision});
            }
            const a=await store.addAsset(id,tmp,{name,...source});return json(res,{...a,path:undefined},201);
          }finally{await rm(tmp,{force:true});}
        }
        if(action==='voices'&&method==='POST'){const b=await readJson(req);if(part==='use')return json(res,disclose(await voices.use(id,b.id,b.baseRevision)));if(part==='enroll')return json(res,await voices.enroll(id,b),201);}
        if(action==='anchor'&&method==='POST'){const b=await readJson(req);const a=p.assets.find(a=>a.id===b.assetId);if(!a||!Number.isInteger(b.sourceFrame)||b.sourceFrame<0||b.sourceFrame>Math.ceil(a.duration*p.profile.fps)||!String(b.label||'').trim())throw fault('请标记素材内的真实动作。');return json(res,disclose(store.configure(id,b.baseRevision,{sourceAnchors:[...(p.sourceAnchors||[]),{assetId:a.id,sourceFrame:b.sourceFrame,label:String(b.label).slice(0,180)}]})));}
        if(action==='audition'&&method==='POST'){
          const b=await readJson(req);
          const chosen=director.prepareAudio?await director.prepareAudio(id,{voiceOnly:true}):p;
          const ref=chosen.assets.find(a=>a.id===chosen.settings.voiceReferenceAssetId);
          const mode=chosen.settings.voiceMode;
          if(mode==='import'||mode==='original'){
            const recording=mode==='import'?chosen.assets.find(a=>a.id===chosen.settings.narrationAssetId):
              chosen.assets.find(a=>a.id===chosen.timeline.clips.find(c=>c.track==='narration')?.assetId)||chosen.assets.find(a=>a.hasAudio);
            if(!recording)throw fault('请先在工程中选择带声音的原始录音。');
            return json(res,{id:recording.id});
          }
          if(mode==='preset'&&!(await audio.audioCapabilities()).preset)throw fault('请先在本机组件中准备 Qwen 预置中文声音。');
          if(mode==='clone'){
            if(!chosen.settings.voiceConsent||!ref)throw fault('请登记获授权的参考录音。');
            if(!(await audio.audioCapabilities()).clone){const {prepareMedia}=await import('../scripts/prepare-media.mjs');await prepareMedia('clone',{});}
          }
          const file=path.join(store.paths(id).cache,'audition-'+randomUUID()+'.wav');
          const pace=chosen.styleAudio?.voice?.speed||1;
          const native=pace===1?file:file+'.raw.wav';
          try{
            let generated=await audio.synthesize(String(b.text||'神舟十九号经过酒泉。上午九点二十分，陈老师把三点一四写在屏幕上，请大家等画面变亮，再听下一句。').slice(0,400),{mode,voice:mode==='preset'?(chosen.settings.presetVoice||'dylan'):chosen.settings.systemVoice,referencePath:mode==='clone'?ref?.path:undefined,referenceText:mode==='clone'?chosen.settings.voiceReferenceText:undefined,output:native});
            if(pace!==1)generated=await paceNarration(native,file,pace,generated);
            const a=await store.addAsset(id,file,{name:'音色试听.wav',audition:true,mode,preset:generated.preset,
              model:generated.model,modelRevision:generated.modelRevision,modelSha256:generated.modelSha256,
              generatedHash:generated.sha256,speechRate:generated.speechRate||1,baseDuration:generated.baseDuration,tempoMethod:generated.tempoMethod,referenceHash:mode==='clone'?ref?.sha256:null});return json(res,{id:a.id});
          }finally{await rm(file,{force:true});if(native!==file)await rm(native,{force:true});}
        }
      }
      throw fault('找不到该操作。',404);
    }catch(e){if(res.headersSent){res.destroy();return;}const status=e.status||({ENOENT:404}[e.code])||400;json(res,{error:e.message||'操作失败。'},status);}
  });
  server.requestTimeout=0;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  authority='127.0.0.1:'+server.address().port;queue.recover();
  return {url:'http://'+authority+'/open/'+token,store,queue,async close(){if(stopped)return;stopped=true;shortlist.stop();const done=new Promise(r=>server.close(r));for(const streams of subscribers.values())for(const stream of streams)stream.end();server.closeIdleConnections();const installer=installChild;const settled=installer?once(installer,'close').catch(()=>{}):Promise.resolve();installer?.kill('SIGTERM');
    for(const controller of versionsInFlight.keys())controller.abort();
    await Promise.all([settled,...versionsInFlight.values(),artwork.close(),exportsQueue.close(),queue.close(),drafts.close(),proxies.close()]);await director.close?.();await done;await deck.close();store.close();await release();}};
}
async function pinnedStyle(styles,selector){const pin=selectedStyle(selector);await styles.get(pin.id,pin.version);return pin;}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const channelFile=process.env.VIDEO_STUDIO_RESOURCE_DIR && path.join(process.env.VIDEO_STUDIO_RESOURCE_DIR,'quality-channel');
  const quality=channelFile && !process.env.STUDIO_DATA_ROOT && (await readFile(channelFile,'utf8').catch(()=>'' )).trim()==='quality';
  const root=quality?path.join(path.dirname(defaultRoot()),'standalone-quality'):defaultRoot();
  const app=await startStudio({root,port:Number(process.env.STUDIO_PORT||0)});
  process.stdout.write((process.argv.includes('--native')?JSON.stringify({url:app.url}):'Video Studio  '+app.url)+'\n');
  let closing=false;const stop=async()=>{if(closing)return;closing=true;await app.close();process.exit(0);};
  process.on('SIGTERM',stop);process.on('SIGINT',stop);
  if(process.argv.includes('--native')){process.stdin.resume();process.stdin.on('end',stop);}
}
