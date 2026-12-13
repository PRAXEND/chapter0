export async function inspectionPlate(...args){
  return (await import('./filmstrip.mjs')).inspectionPlate(...args);
}
import {finishBuses} from './audio-channel.mjs';
import {rawBus,route,busKeys} from '../www/mix-routing.js';
import {extraFrames,lensChain,particleFiles} from './lens-effects.mjs';
import {clockRate,baseText,rateText,frameSample,sourceTimestamp} from '../www/frame-clock.js';
import {metalPreview} from './metal-preview.mjs';
import {soundRange} from './playback-identity.mjs';
import {changingTempo,retimeAudio} from './retime-audio.mjs';
import {addToBus,reserveMix} from './mix-bus.mjs';
import {prepareGrades} from './color-grade.mjs';
import {animatedLayer,volumeFilter} from './envelopes.mjs';
import {decibels,outputView,laneOf,lanesOf,audioRole} from '../www/tracks.js';
import {validateAdjustments,hasAlpha} from '../www/adjustments.js';
import {transformSource,grade,matteChain,audioFilters,mergeAlpha} from './adjustments.mjs';
import {withPortraitPaper,writePaper} from './portrait-paper.mjs';
import {portraitLayout,portraitGraph,portraitEnding} from './presentation.mjs';
import {shakeFilter,newsTransition} from './news-effects.mjs';
import {activeStyleMusicCredit} from './style-audio.mjs';
import { stat, mkdir, writeFile, rename, link, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { createAss, createSrt } from './text-tracks.mjs';
import { framingFilter, transitionEnvelope } from './framing.mjs';
import {curveRuns,validateTimeMap,validateMask} from '../www/clip-automation.js';
import {matteInput} from './clip-mask.mjs';
import { viewportRect,compositionOrder } from './viewport.mjs';
import { sampleClock,validateSampleWindow } from './clip-edit.mjs';
import { ffBase, inputArgs, mediaSlot, mediaTool, requiredTool, run, scratch } from './media-runtime.mjs';

export { mediaTool };

export async function mediaCapabilities() {
  const [ffmpeg, ffprobe, melt] = await Promise.all(['ffmpeg', 'ffprobe', 'melt'].map(mediaTool));
  return { ffmpeg, ffprobe, melt, ready: Boolean(ffmpeg && ffprobe), engine: melt && process.env.VIDEO_STUDIO_RENDER_ENGINE !== 'ffmpeg' ? 'mlt' : 'ffmpeg' };
}

export async function probeMedia(file, { signal, publicMedia=false } = {}) {
  const location = path.resolve(file);
  if (!(await stat(location)).isFile()) throw new Error('请选择普通素材文件');
  const json = await run(await requiredTool('ffprobe'), ['-v', 'error', '-protocol_whitelist', 'file',
    ...(publicMedia?['-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mpeg,mpegvideo,ogg,wav,mp3,aac,flac,jpeg_pipe,png_pipe,webp_pipe,gif,apng,image2']:[]),
    '-show_streams', '-show_format', '-of', 'json', location], { signal });
  const { streams, format } = JSON.parse(json);
  const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find(s => s.codec_type === 'audio');
  if (!audio && !video) throw new Error('素材不含可读的音视频流');
  const image = video && !audio && (/image2|_pipe|^ico$/.test(format.format_name) || /\.(heic|heif|avif)$/i.test(location) && !Number(video.duration));
  const duration = Number((image ? 0 : video?.duration) || audio?.duration || format.duration) || 0;
  const rotation = Math.abs(Number(video?.side_data_list?.find(s => s.rotation != null)?.rotation ?? video?.tags?.rotate ?? 0)) % 180;
  const width = video ? Number(rotation === 90 ? video.height : video.width) : 0;
  const height = video ? Number(rotation === 90 ? video.width : video.height) : 0;
  const [sarX, sarY] = (video?.sample_aspect_ratio ?? '').split(':').map(Number);
  const pixelAspect = sarX > 0 && sarY > 0 ? (rotation === 90 ? sarY/sarX : sarX/sarY) : 1;
  const [numerator, denominator] = (video?.avg_frame_rate ?? '').split('/').map(Number);
  const frameRate = video?.r_frame_rate === video?.avg_frame_rate && denominator > 0 ? numerator / denominator : undefined;
  const audioStart=Number(audio?.start_time??0)-Number(video?.start_time??format.start_time??0);
  const audioDuration=Number(audio?.duration);
  const videoStart=Number(video?.start_time)-Number(format.start_time??0);
  return { ...(video&&videoStart>0&&{videoStart}),
    ...(video&&(video.tags?.timecode||format.tags?.timecode)&&{sourceTimecode:video.tags?.timecode||format.tags.timecode}), ...(video&&audio&&Number.isFinite(audioStart)&&{audioStart}),
    ...(video&&audio&&audioDuration>0&&{audioDuration}), kind: image ? 'image' : video ? 'video' : 'audio', duration, width, height, ...(pixelAspect !== 1 && {pixelAspect}), hasAudio: Boolean(audio), videoCodec: video?.codec_name,
    ...(video?.pix_fmt&&{pixelFormat:video.pix_fmt}),...(video?.color_range&&{colorRange:video.color_range}),
    ...(video?.color_primaries&&{colorPrimaries:video.color_primaries}),...(video?.color_transfer&&{colorTransfer:video.color_transfer}),
    ...(video?.color_space&&{colorMatrix:video.color_space}), audioCodec: audio?.codec_name, frames: Number(video?.nb_frames) || undefined, sampleRate: Number(audio?.sample_rate) || undefined, frameRate };
}

// Verify managed originals once per immutable filesystem generation. Comparing
// just dimensions and timestamps is insufficient for proxy and export parity.
const sourceProofs=new Map();
export async function verifyOriginal(asset,signal){
  if(!/^[a-f0-9]{64}$/.test(asset.sha256||''))return;
  const file=asset.path;
  const stamp=async()=>{
    const s=await stat(file,{bigint:true});
    if(!s.isFile())throw Error('请选择普通素材文件');
    return [s.dev,s.ino,s.ctimeNs,s.mtimeNs,s.size,asset.sha256].join('/');
  };
  signal?.throwIfAborted();
  const generation=await stamp();
  if(sourceProofs.get(file)===generation)return generation;
  if(await fileHash(file,{signal})!==asset.sha256||await stamp()!==generation)
    throw Error('素材「'+(asset.name||asset.id)+'」指纹已改变，请在素材管理中重新链接原文件。');
  sourceProofs.set(file,generation);
  if(sourceProofs.size>2048)sourceProofs.delete(sourceProofs.keys().next().value);
  return generation;
}

export async function fileHash(file,{signal}={}) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file,{signal})) hash.update(chunk);
  return hash.digest('hex');
}

export async function frameAt(file, seconds, output, { signal, maxWidth } = {}) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('预览时间无效');
  const ext = path.extname(output).toLowerCase();
  if (!['.jpg', '.jpeg', '.png'].includes(ext)) throw new Error('预览图片请使用 PNG 或 JPEG');
  await scratch(path.dirname(output), async work => {
    const target = path.join(work, 'frame' + ext);
    const scale = Number.isInteger(maxWidth) && maxWidth > 1 ? ['-vf', `scale='min(iw,${Math.min(8192, maxWidth)})':-2`] : [];
    // Seeking to zero on a single-frame JPEG can advance the demuxer to EOF.
    const seek=seconds>0?['-ss',String(seconds)]:[];
    await run(await requiredTool('ffmpeg'), [...ffBase, ...seek, ...inputArgs(path.resolve(file)), '-map', '0:v:0', '-an', ...scale, '-frames:v', '1', '-update', '1', target], { signal });
    if (!(await stat(target).catch(() => null))?.size) throw new Error('所选区间没有可读取的画面');
    signal?.throwIfAborted();
    await rename(target, output);
  });
  return output;
}

function validate(project) {
  const { width, height, fps } = project.profile ?? {};
  if (![width, height].every(v => Number.isInteger(v) && v >= 16 && v <= 8192 && v % 2 === 0) || clockRate(fps).fps!==fps) throw new Error('工程尺寸须为偶数，帧率范围为 1–60');
  const clips = (project.timeline?.clips ?? []).filter(c => !c.hidden && c.enabled !== false);
  for (const c of clips) {
    validateAdjustments(c,project.assets.find(a=>a.id===c.assetId));
    validateSampleWindow(c,project);
    if(c.timeMap!=null)validateTimeMap(c,project.assets.find(a=>a.id===c.assetId),fps);
    if(c.mask!=null){if(c.track!=='video'&&!c.adjustment)throw Error('蒙版只能用于视频轨道。');validateMask(c.mask);}
    if (c.viewport != null) {
      if (c.track !== 'video') throw Error('只有视频轨道使用分屏窗口。');
      viewportRect(c.viewport, project.profile);
    }
    if (!['video', 'narration', 'music', 'caption', 'graphic'].includes(c.track) || !Number.isInteger(c.start) || c.start < 0 || !Number.isInteger(c.duration) || c.duration < 1) throw new Error('时间线包含无效片段');
    if (!Number.isFinite(c.sourceIn ?? 0) || (c.sourceIn ?? 0) < 0 || !Number.isFinite(c.speed ?? 1) || (c.speed ?? 1) < 0.125 || (c.speed ?? 1) > 8 || !Number.isFinite(c.gain ?? 1) || (c.gain ?? 1) < 0 || (c.gain ?? 1) > 16) throw new Error('片段源区间、速率或音量无效');
  }
  const length = clips.reduce((end, c) => Math.max(end, c.start + c.duration), 0);
  if (!length) throw new Error('请先在时间线上加入素材');
  return { width, height, fps, clips, length };
}

function pictureSpans(clips, length, fromFrame, toFrame, profile) {
  const video = compositionOrder(clips.filter(c => c.track === 'video'));
  const adjustments=compositionOrder(clips.filter(c=>c.adjustment&&grade(c.pictureAdjust||{}).length&&c.pictureAdjust.opacity!==0));
  const cuts = new Set([0, length]);
  for(const c of adjustments){cuts.add(c.start);cuts.add(c.start+c.duration);}
  for (const c of video) {
    cuts.add(c.start); cuts.add(c.start + c.duration);
    if(c.timeMap)for(const part of curveRuns(c))cuts.add(part.start);
    const transitionFrames = transitionEnvelope(c).duration;
    if (transitionFrames) cuts.add(c.start + transitionFrames);
  }
  const positions = [...cuts].sort((a, b) => a - b);
  return positions.slice(0, -1).flatMap((origin, i) => {
    const start = Math.max(origin, fromFrame), end = Math.min(positions[i + 1], toFrame);
    if (end <= start) return [];
    const active = video.filter(c => c.start <= start && c.start + c.duration > start);
    // A fully opaque full-frame shot covers everything below it. Keep the
    // traditional two-shot transition path when the visible stack has no panes.
    const opaqueBase = active.findLastIndex(c => {
      const rect = viewportRect(c.viewport, profile);
      return !hasAlpha(c) && rect.width === profile.width && rect.height === profile.height && start - c.start >= transitionEnvelope(c).duration;
    });
    const layers = active.slice(Math.max(0, opaqueBase));
    const grades=layers.length?adjustments.filter(c=>c.start<=start&&c.start+c.duration>start):[];
    return [{ origin, start, duration: end - start, top: active.at(-1), under: active.at(-2),
      ...((grades.length||layers.some(c => c.viewport || hasAlpha(c))) && { layers,grades }) }];
  });
}

const rounded = n => String(Number(n.toFixed(7)));
const muxClock=fps=>Number.isInteger(fps)?[]:['-movie_timescale','120000','-video_track_timescale','120000'];
// A far seek into an ultrafast x264 window otherwise decodes as many as
// 180 preceding frames. Bound the work only on interactive preview files.
const seekInterval=fps=>Math.min(12,Math.max(1,Math.round(fps/4)));
const seekArgs=fps=>['-g',String(seekInterval(fps))];
const videoEncode = ['-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-crf', '16', '-threads', '2'];

// ProRes masters must never round-trip through the 8-bit playback intermediate.
// x264's lossless 10-bit profile is part of the bundled FFmpeg. Concatenation
// is by packet copy (including on machines which also have an 8-bit MLT).
const mezzanine=['-an','-c:v','libx264','-pix_fmt','yuv422p10le','-preset','ultrafast','-qp','0','-threads','2'];
const yuv=profile=>profile.master10?'yuv422p10le':'yuv420p';
const overlayMode=profile=>profile.master10?':format=yuv422p10':'';

export function buildVisualInput(clip, span, asset, profile, index, interpolation) {
  const { width, height, fps } = profile;
  const sampled=clip.timeMap?curveRuns(clip).find(c=>c.start<=span.start&&span.start<c.start+c.duration):clip;
  const rate = sampled.speed ?? 1;
  // Retimed and variable-rate footage must keep the same fps sampling phase as the full span.
  const clock = sampleClock(sampled);
  const lead=Math.min(extraFrames(clip),Math.max(0,span.start-clock.start)),first=span.start-lead;
  const anchor = asset.kind === 'image' || (rate === 1 && asset.frameRate === fps) ? first : clock.start;
  const skip = first - anchor;
  const source = (clock.sourceIn + (anchor - clock.start) * rate) / fps;
  const args = asset.kind === 'image' ? ['-loop', '1', '-framerate', rateText(fps), ...inputArgs(asset.path)] : ['-ss', rounded(sourceTimestamp(asset,source)), ...inputArgs(asset.path)];
  const transformed=transformSource(asset,clip.pictureAdjust);
  asset=transformed.asset;
  const cover = clip.fit === 'cover';
  const size = cover ? `scale=${width}:${height}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${width}:${height}` : `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`;
  const square = clip.viewport && asset.pixelAspect && asset.pixelAspect !== 1 ?
    `scale=${Math.max(2, 2 * Math.round(asset.width * asset.pixelAspect / 2))}:${asset.height},setsar=1,` : '';
  const view = [...transformed.filters,clip.framing ? framingFilter(clip, asset, profile, first) : square + size,
    ...(clip.pictureAdjust?.keyColor?[]:grade(clip.pictureAdjust,profile.master10))].join(',');
  const fx=shakeFilter(clip,first,profile);
  const interpolate=interpolation&&['blend','flow'].includes(interpolation);
  // Padding the original end lets the motion estimator see its look-ahead frames.
  // A fine time base is needed here so a fractional speed retains subframe phase.
  const pre=interpolate?'tpad=stop_mode=clone:stop=4,settb=AVTB,':'';
  const rateFilter=interpolate?'minterpolate=fps='+rateText(fps)+':mi_mode='+(interpolation==='blend'?'blend':'mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1'):'fps='+rateText(fps);
  const chain = `[${index}:v:0]${pre}setpts=(PTS-STARTPTS)/${rounded(rate)},${rateFilter},tpad=stop_mode=clone:stop=-1,trim=start_frame=${skip}:end_frame=${skip + span.duration + lead},settb=${baseText(fps)},setpts=N,${view}${fx?','+fx:''},setsar=1,format=${yuv(profile)}${lensChain(clip,first,profile,index)}${lead?',trim=start_frame='+lead+',setpts=N':''}[v${index}]`;
  return { args, chain };
}

function blendFilter(clip, start) {
  const fade = transitionEnvelope(clip);
  const weight = `min(1,(N+${start-clip.start+fade.offset})/${fade.total})`;
  const native=newsTransition(clip.transition.type,`clip((N-1+${start-clip.start+fade.offset})/${Math.max(1,fade.total-1)},0,1)`);
  if(native)return native;
  const reveal={'wipe-right':'X/W','wipe-left':'(W-1-X)/W','wipe-down':'Y/H','wipe-up':'(H-1-Y)/H',
    iris:'hypot((X+.5)/W-.5,(Y+.5)/H-.5)*sqrt(2)',curtain:'abs((X+.5)/W-.5)*2'}[clip.transition.type];
  const expression = reveal ? `if(lt(${reveal},${weight}),A,B)` : `A*(${weight})+B*(1-${weight})`;
  return `blend=all_expr='${expression}':shortest=1`;
}

async function composePanes(span, media, profile,work,signal) {
  const args = [], chains = [], mattes=[];
  const rgb=profile.master10?'gbrp16le':'gbrp',alpha=profile.master10?'yuva422p10le':'yuva420p',overMode=overlayMode(profile);
  let maskCount=0;
  let picture = null;
  for (const [i, clip] of span.layers.entries()) {
    const rect = viewportRect(clip.viewport, profile);
    const full = rect.width === profile.width && rect.height === profile.height;
    const fade = span.start - clip.start < transitionEnvelope(clip).duration;
    const {args: input, chain} = buildVisualInput(clip, span, media.get(clip.assetId), {...profile,...rect}, i);
    args.push(...input);
    chains.push(chain);
    const maskIndex=span.layers.length+maskCount;
    const moving=await matteInput(chains,mattes,clip,i,maskIndex,rect,span,profile.fps,work,signal,profile.master10);
    if(clip.mask)maskCount++;
    const matte=matteChain(chains,clip,i,maskIndex,moving,profile.master10);
    let source=matte.source;
    if (!picture && (fade || !full || hasAlpha(clip))) {
      chains.push(`color=c=black:s=${profile.width}x${profile.height}:r=${rateText(profile.fps)},format=${yuv(profile)}[canvas]`);
      picture = 'canvas';
    }
    const blend=clip.pictureAdjust?.blend;
    const spatial=['rotation','offsetX','offsetY','scale'].some(k=>clip.envelope?.[k]);
    const positioned=spatial&&(fade||blend&&blend!=='normal');
    if(blend&&blend!=='normal'&&!positioned){
      chains.push(`[${picture}]split[base${i}][over${i}]`,
        `[over${i}]crop=${rect.width}:${rect.height}:${rect.x}:${rect.y},format=${rgb}[below${i}]`,
        `[${source}]format=${rgb}[above${i}]`,
        `[below${i}][above${i}]blend=all_mode=${blend}:shortest=1,format=${yuv(profile)}[result${i}]`);
      source='result'+i;picture='base'+i;
    }
    if (fade&&!positioned) {
      let under = picture;
      if (!full || hasAlpha(clip)) {
        chains.push(`[${picture}]split[back${i}][part${i}]`,
          `[part${i}]crop=${rect.width}:${rect.height}:${rect.x}:${rect.y}[under${i}]`);
        picture = 'back' + i;
        under = 'under' + i;
      }
      chains.push(`[${source}][${under}]${blendFilter(clip,span.start)}[fade${i}]`);
      source = 'fade' + i;
    }
    source=matte.apply(source);
    if (full && !hasAlpha(clip)) picture = source;
    else {
      const placement=animatedLayer(chains,clip,i,source,rect,span,profile.fps,profile.master10);
      const over=`overlay=x=${placement.x}:y=${placement.y}:shortest=1`;
      if(positioned){
        // Resolve both the color and the alpha in canvas space. Blending a crop
        // before the transform drags the old background along with the layer.
        const mix=blend&&blend!=='normal';
        chains.push(`color=c=black@0:s=${profile.width}x${profile.height}:r=${rateText(profile.fps)},format=${alpha}[clear${i}]`,
          `[clear${i}][${placement.source}]${over}:format=auto,format=${alpha},split[placed${i}][maskplane${i}]`,
          `[maskplane${i}]alphaextract[coverage${i}]`,
          `[${picture}]split=${1+Number(!!mix)+Number(fade)}[main${i}]`+(mix?`[underMix${i}]`:'')+(fade?`[underFade${i}]`:''));
        let front='placed'+i;
        if(mix){
          chains.push(`[underMix${i}]format=${rgb}[below${i}]`,`[${front}]format=${rgb}[above${i}]`,
            `[below${i}][above${i}]blend=all_mode=${blend}:shortest=1,format=${yuv(profile)}[result${i}]`);
          front='result'+i;
        }
        if(fade){
          chains.push(`[${front}]format=${yuv(profile)}[transition${i}]`,`[transition${i}][underFade${i}]${blendFilter(clip,span.start)}[fade${i}]`);
          front='fade'+i;
        }
        mergeAlpha(chains,front,`coverage${i}`,`paint${i}`,profile.master10,true);
        chains.push(
          `[main${i}][paint${i}]overlay=shortest=1${overMode}[stage${i}]`);
      }else chains.push(`[${picture}][${placement.source}]${over}${overMode}[stage${i}]`);
      picture = 'stage' + i;
    }
  }
  // Global grading operates on the fully composited footage. Title cards,
  // text tracks and the v8 portrait surround are applied later.
  for(const [j,c] of (span.grades||[]).entries()){
    const i=span.layers.length+j,base='ungraded'+j,amount=c.pictureAdjust.opacity??100;
    const local=!!c.mask||amount<100;
    if(local)chains.push(`[${picture}]split[${base}][forGrade${j}]`);
    const filters=grade(c.pictureAdjust,profile.master10);
    chains.push(`[${local?'forGrade'+j:picture}]${filters.join(',')},format=${yuv(profile)}[global${j}]`);
    picture='global'+j;
    if(local){
      const maskIndex=span.layers.length+maskCount;
      const moving=await matteInput(chains,mattes,c,i,maskIndex,profile,span,profile.fps,work,signal,profile.master10);
      if(c.mask)maskCount++;
      const matte=matteChain(chains,c,i,maskIndex,moving,profile.master10);
      const source=matte.apply(picture);
      chains.push(`[${base}][${source}]overlay=shortest=1${overMode}[adjusted${j}]`);
      picture='adjusted'+j;
    }
  }
  return [...args,...mattes, '-filter_complex', chains.join(';'), '-map', `[${picture}]`];
}

async function spanInputs(span,media,profile,work,signal) {
  const { width, height, fps } = profile;
  const lavfi = ['-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:r=${rateText(fps)}`];
  if(span.layers)return composePanes(span,media,profile,work,signal);
  if(!span.top)return [...lavfi,'-filter_complex','[0:v]null[empty]','-map','[empty]'];
  const top = span.top;
  const fade = transitionEnvelope(top);
  const elapsed = span.start - top.start;
  const blend = elapsed < fade.duration;
  const upper = buildVisualInput(top, span, media.get(top.assetId), profile, 0);
  let args = upper.args;
  let filter = upper.chain;
  let outputLabel = 'v0';
  if (blend) {
    const lower = span.under ? buildVisualInput(span.under, span, media.get(span.under.assetId), profile, 1) : { args: lavfi, chain: `[1:v]format=${yuv(profile)}[v1]` };
    args = [...args, ...lower.args];
    // The timeline determines opacity even when another cut divides this transition.
    filter += `;${lower.chain};[v0][v1]${blendFilter(top,span.start)}[composed]`;
    outputLabel = 'composed';
  }
  return [...args,'-filter_complex',filter,'-map',`[${outputLabel}]`];
}

async function renderSpan(span, media, profile, ffmpeg, target, signal, still=false, finish=null) {
  const {fps}=profile,work=path.dirname(target);
  await particleFiles(span,profile,work,signal);
  const inputs=await spanInputs(span,media,profile,work,signal);
  if(finish?.layers?.length){
    // Share one decode and filter graph for the common picture + ASS case.
    const i=inputs.lastIndexOf('-filter_complex'),last=inputs.at(-1);
    inputs[i+1]+=';'+last+finish.layers[1]+'[decorated]';
    inputs[inputs.length-1]='[decorated]';
  }
  const out=finish?.jpeg?finish.jpeg:still?['-frames:v','1','-threads','1','-c:v','png',target]:
    ['-frames:v',String(span.duration),...(profile.master10?mezzanine:videoEncode),...(profile.interactive?seekArgs(fps):[]),...muxClock(fps),target];
  const args=[...ffBase,...inputs,...out];
  if(profile.interactive&&process.platform==='darwin'&&process.env.VIDEO_STUDIO_DISABLE_VT!=='1'){
    const files=new Set([...media.values()].filter(a=>a.kind==='video'&&Math.max(a.width,a.height)>=2560&&
      ['h264','hevc','prores'].includes(a.videoCodec)).map(a=>a.path));
    if(files.size){
      const hw=args.flatMap((arg,i)=>arg==='-i'&&files.has(args[i+1])?['-hwaccel','videotoolbox',arg]:[arg]);
      try{await run(ffmpeg,hw,{signal,cwd:work});return;}catch{signal?.throwIfAborted();}
    }
  }
  await run(ffmpeg,args,{signal,cwd:work});
}

async function assemblePicture(spans, work, profile, ffmpeg, melt, signal) {
  const { width, height, fps } = profile;
  const geometry = { description: 'Video Studio', width, height, progressive: 1, sample_aspect_num: 1, sample_aspect_den: 1, display_aspect_num: width, display_aspect_den: height, frame_rate_num: clockRate(fps).numerator, frame_rate_den: clockRate(fps).denominator, colorspace: 709 };
  const out = path.join(work, 'picture.mp4');
  if (spans.length===1)return path.join(work,`span-0.mp4`);
  if (melt&&!profile.master10&&Number.isInteger(fps)) {
    await writeFile(path.join(work, 'profile'), Object.entries(geometry).map(([k, v]) => k + '=' + v).join('\n') + '\n');
    const profileXml = Object.entries(geometry).map(([k, v]) => `${k}="${v}"`).join(' ');
    const producers = spans.map((_, i) => `<producer id="v${i}"><property name="resource">span-${i}.mp4</property><property name="mlt_service">avformat</property><property name="set.test_audio">1</property></producer>`).join('');
    const entries = spans.map((s, i) => `<entry producer="v${i}" in="0" out="${s.duration - 1}"/>`).join('');
    await writeFile(path.join(work, 'picture.mlt'), `<mlt producer="sequence"><profile ${profileXml}/>${producers}<playlist id="sequence">${entries}</playlist></mlt>`);
    await run(melt, ['-silent', '-profile', path.join(work, 'profile'), path.join(work, 'picture.mlt'), '-consumer', 'avformat:' + out, 'vcodec=libx264', 'pix_fmt=yuv420p', 'an=1', 'threads=2', 'real_time=-1', 'terminate_on_pause=1', 'preset=ultrafast', 'crf=16', ...(profile.interactive?['g='+seekInterval(fps)]:[])], { cwd: work, signal, env: { QT_QPA_PLATFORM: 'offscreen' } });
  } else {
    await writeFile(path.join(work, 'picture.concat'), spans.map((_, i) => `file 'span-${i}.mp4'`).join('\n') + '\n');
    await run(ffmpeg, [...ffBase, '-f', 'concat', '-safe', '1', '-protocol_whitelist', 'file', '-i', 'picture.concat', '-an', '-c:v', 'copy',...muxClock(fps), out], { cwd: work, signal });
  }
  return out;
}

function tempo(rate) {
  const filters = [];
  while (rate < 0.5) { filters.push('atempo=0.5'); rate *= 2; }
  while (rate > 2) { filters.push('atempo=2'); rate /= 2; }
  if (rate !== 1) filters.push(`atempo=${rounded(rate)}`);
  return filters;
}

const compression=amount=>'acompressor=threshold=0.15:ratio='+rounded(1+7*amount/100)+':attack=12:release=150';
function finishAudio(filter,clip,fps,first){
  if(clip.envelope?.volume)filter.push(volumeFilter(clip,fps,first));
  if(clip.busPan){
    const pan=clip.busPan/100;
    filter.push('aformat=channel_layouts=stereo','pan=stereo|c0='+rounded(1-Math.max(0,pan))+'*c0|c1='+rounded(1+Math.min(0,pan))+'*c1');
  }
  if(clip.busCompression)filter.push(compression(clip.busCompression));
  return filter.join(',');
}
export function audioDecode(clip,fps,first,end,asset={}) {
  const sampleAt=frame=>frameSample(frame,fps);
  const rate=clip.speed??1,clock=sampleClock(clip);
  const skip=sampleAt(first)-sampleAt(clock.start),count=sampleAt(end)-sampleAt(first);
  // Keep atempo's phase for retimed dialogue. Ordinary audio can seek directly.
  const seek=rate===1?skip:0;
  const source=clock.sourceIn/fps+seek/48000;
  const duration=rate*clock.duration/fps-seek/48000;
  const lead=Math.round(Math.max(0,(asset.audioStart||0)-source)*48000);
  const filter=[...(lead?['aresample=48000','adelay='+lead+'S:all=1']:[]),`atrim=duration=${rounded(duration)}`,'asetpts=PTS-STARTPTS','aresample=48000',...tempo(rate),
    `volume=${rounded(clip.gain??1)}`,'apad',`atrim=start_sample=${skip-seek}:end_sample=${skip-seek+count}`,'asetpts=PTS-STARTPTS',...audioFilters(clip,fps,first)];
  finishAudio(filter,clip,fps,first);
  return {source:sourceTimestamp(asset,source),filter:filter.join(',')};
}

async function renderMix(clips, media, work, fps, mixStart, mixEnd, ffmpeg, signal, ending, master={},preMaster=false,busId=null,tap=null) {
  const selected=c=>!busId||route(c,media.get(c.assetId))===busId||busId==='music'&&route(c,media.get(c.assetId))==='voice';
  const audioClips = clips.filter(c => selected(c)&&['video', 'narration', 'music'].includes(c.track) && media.get(c.assetId)?.hasAudio && (c.gain ?? 1) > 0 && !c.muted);
  const buses = {};
  const busFor=c=>rawBus(c,media.get(c.assetId));
  const sampleAt = frame => frameSample(frame,fps);
  const samples=sampleAt(mixEnd)-sampleAt(mixStart);
  const names=new Set(audioClips.map(busFor));
  await reserveMix(work,samples,names.size+(tap?names.size:0)+1,samples);
  const runs=audioClips.flatMap(c=>changingTempo(c)?[c]:curveRuns(c));
  for (const [index,c] of runs.entries()) {
    const first = Math.max(c.start, mixStart), end = Math.min(c.start + c.duration, mixEnd);
    if (end <= first) continue;
    const asset = media.get(c.assetId);
    let input,filter;
    const warped=path.join(work,'retime-'+index+'.f32');
    if(c.timeMap){
      input=await retimeAudio({clip:c,asset,fps,first,end,ffmpeg,file:warped,signal});
      filter=finishAudio([`volume=${rounded(c.gain??1)}`,...audioFilters(c,fps,first)],c,fps,first);
    }else{
      const decoded=audioDecode(c,fps,first,end,asset);
      input=['-ss',rounded(decoded.source),...inputArgs(asset.path)];filter=decoded.filter;
    }
    const out = path.join(work, `sound-${index}.f32`);
    // Fade only background music, on the project clock and before the final black hold.
    const bed=route(c,asset)==='music';
    const gainEnvelope=ending&&bed?',volume='+ "'clip(("+ending.black+"/"+fps+"-t-"+first+"/"+fps+")/("+Math.max(1,ending.black-ending.musicFade)+"/"+fps+"),0,1)':eval=frame" : '';
    await run(ffmpeg, [...ffBase, ...input, '-map', '0:a:0', '-vn', '-af', filter+gainEnvelope, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_f32le', '-f', 'f32le', out], { signal });
    if(c.timeMap)await unlink(warped);
    const bus=busFor(c),target=path.join(work,bus+'.f32');
    await addToBus(target,out,samples,sampleAt(first)-sampleAt(mixStart),sampleAt(end)-sampleAt(first),!buses[bus],signal);
    buses[bus]=target;
    await unlink(out);
  }
  return finishBuses(buses,{work,master,fps,first:mixStart,preMaster,busId,tap,samples,ffmpeg,signal});
}

const probedGenerations=new Map();
async function readSources(project,relevant,directory,fps,signal){
  const media = new Map();
  for (const c of relevant) {
    const asset = project.assets.find(a => a.id === c.assetId);
    if (!asset?.path) throw new Error(`片段 ${c.id} 缺少素材`);
    if (!media.has(asset.id)) {
      const file = path.resolve(directory, asset.path);
      const stamp=await verifyOriginal({...asset,path:file},signal);
      let info=stamp&&probedGenerations.get(stamp);
      if(!info){
        info=await probeMedia(file,{signal});
        if(stamp&&stamp===await verifyOriginal({...asset,path:file},signal))probedGenerations.set(stamp,info);
        if(probedGenerations.size>1024)probedGenerations.delete(probedGenerations.keys().next().value);
      }
      media.set(asset.id,{...asset,...info,path:file});
    }
    const info = media.get(asset.id);
    if (c.track === 'video' ? info.kind === 'audio' : !info.hasAudio) throw new Error(`素材与 ${c.track} 轨道不匹配`);
    if (info.kind !== 'image' && ((c.sourceIn ?? 0) + c.duration * (c.speed ?? 1)) / fps > info.duration + Math.max(0.075, 1 / fps)) throw new Error(`片段 ${c.id} 超出原素材时长`);
  }
  return media;
}

async function pictureLayers(project,{work,directory,profile,layout,fromFrame,toFrame,projectLength,clips,signal,firstInput=2,preparing}){
  const fps=profile.fps;
  const layers = clips.filter(c => !c.adjustment && ['caption', 'graphic'].includes(c.track) && c.start < toFrame && c.start + c.duration > fromFrame);
  const stageLayers=layout||project.settings?.captionDisplay==='sidecar'?layers.filter(c=>c.track!=='caption'):layers;
  const freeCaptions=layout&&project.settings?.captionDisplay!=='sidecar'&&layers.filter(c=>c.track==='caption'&&c.portraitPlacement==='free');
  if(freeCaptions?.length)await writeFile(path.join(work,'placed-captions.ass'),createAss(freeCaptions,project.profile));
  if(layout&&!preparing)await writePaper(work,project,layout,fromFrame,toFrame,projectLength);
  let motion;
  if (stageLayers.some(c => c.track === 'graphic' && c.motion)) {
    const {prepareMotionOverlay} = await import('./motion-render.mjs');
    motion = await prepareMotionOverlay(stageLayers, profile, {work, directory, projectId: project.id, fromFrame, toFrame, signal,firstInput});
  } else if (stageLayers.length) await writeFile(path.join(work, 'layers.ass'), createAss(stageLayers, profile));
  const overlay = fromFrame ? `settb=${baseText(fps)},setpts=N+${fromFrame},ass=layers.ass,setpts=N` : 'ass=layers.ass';
  // Keep JSX and backdrop work independent. The prepared paper, if
  // available, is the last input so recovery cannot renumber motion layers.
  const paper=await preparing;
  signal?.throwIfAborted();
  const paperInput=paper?.length?(motion?.nextInput??firstInput):null;
  let map=motion?.map??'0:v:0';
  let filters=motion?['-filter_complex',motion.filter]:stageLayers.length?['-vf',overlay]:[];
  if(layout){
    const base=motion?.map || (stageLayers.length?'[vstage]':'[0:v]');
    const before=motion?.filter || (stageLayers.length?'[0:v]'+overlay+'[vstage]':'');
    filters=['-filter_complex',[before,portraitGraph(project,layout,base,fromFrame,projectLength,toFrame,Boolean(freeCaptions?.length),profile.master10,paperInput)].filter(Boolean).join(';')];
    map='[outportrait]';
  }
  return {layers,motion,filters,map,paper};
}

// Render only the requested picture. Reuse the same picture span, ASS, native JSX and
// portrait compositor as MP4; decoding the sound buses is unnecessary during a scrub.
// An export never accepts proxy paths. Only the short playback entry points
// pass a validated map; renderMix always uses the original media map.
function pictureSources(media,proxies){
  if(!proxies?.size)return media;
  return new Map([...media].map(([id,a])=>[id,proxies.has(id)?{...a,...proxies.get(id),videoStart:0}:a]));
}
export async function renderProjectFrame(project,{directory,output,frame,signal,maxWidth=960,proxies}){
  project=outputView(project);
  const {width,height,fps,clips,length:projectLength}=validate(outputView(project));
  if(!Number.isSafeInteger(frame)||frame<0||frame>=projectLength||!path.isAbsolute(output)||path.extname(output)!=='.jpg')
    throw Error('请选择工程内的帧和有效的预览输出。');
  const layout=portraitLayout(project),profile={width,height:layout?.contentHeight||height,fps};
  const [span]=pictureSpans(clips,projectLength,frame,frame+1,profile);
  const sources=await readSources(project,span.layers||[span.top,span.under].filter(Boolean),directory,fps,signal);
  const ffmpeg=await requiredTool('ffmpeg');
  await mkdir(path.dirname(output),{recursive:true});
  await scratch(path.dirname(output),async work=>{
    const base=path.join(work,'base.png'),final=path.join(work,'frame.jpg');
    await prepareGrades(project,[...(span.layers||[span.top,span.under].filter(Boolean)),...span.grades||[]],work,signal);
    const {motion,filters,map}=await pictureLayers(project,{work,directory,profile,layout,fromFrame:frame,toFrame:frame+1,projectLength,clips,signal,firstInput:1});
    const w=Math.max(2,Math.min(width,2*Math.floor(maxWidth/2))),h=Math.max(2,2*Math.round(height*w/width/2));
    const jpeg=['-an','-frames:v','1','-s',w+'x'+h,'-pix_fmt','yuvj444p','-q:v','3','-threads','1',final];
    const direct=!motion&&!layout;
    await renderSpan(span,pictureSources(sources,proxies),{...profile,interactive:proxies!=null},ffmpeg,direct?final:base,signal,true,
      direct?{layers:filters,jpeg}:null);
    if(!direct)await run(ffmpeg,[...ffBase,'-loop','1','-framerate',rateText(fps),...inputArgs(base),...(motion?.inputs||[]),...filters,
      '-map',map,...jpeg],{cwd:work,signal});
    signal?.throwIfAborted();await rename(final,output);
  });
  return output;
}

export function renderProject(project, options) {
  return mediaSlot(() => render(project, options), options.signal);
}

// The playback service serializes these short intervals separately from full exports.
export function renderPreviewWindow(project,options){
  if(!options.window||options.window.toFrame-options.window.fromFrame>Math.round(6*project.profile.fps))throw Error('播放预览须为六秒内的工程区间');
  return render(project,{...options,preview:true},options.frozenPicture,options.proxies,options.parts);
}

// Both jobs write distinct files into one render scratch directory. Reap
// the sibling on failure before the owner removes that directory.
async function concurrentLayers(footage,overlays,signal){
  const controller=new AbortController();
  const cancel=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const tasks=[footage(cancel),overlays(cancel)];
  try{return await Promise.all(tasks);}
  catch(error){
    controller.abort();
    await Promise.allSettled(tasks);
    throw error;
  }
}

async function render(project, { directory, output, preview = false, format='h264', window, signal, onProgress = () => {} }, frozenPicture, proxies, parts) {
  project=outputView(project);
  const prores=format==='prores',hevc=format==='hevc';
  if(!['h264','prores','hevc'].includes(format)||preview&&format!=='h264')throw Error('不支持的编码格式。');
  if (!path.isAbsolute(output) || path.extname(output).toLowerCase() !== (prores?'.mov':'.mp4')) throw new Error('导出目标须为对应的 MP4 或 MOV 绝对路径');
  const { width, height, fps, clips, length: projectLength } = validate(outputView(project));
  const { fromFrame, toFrame } = window ?? { fromFrame: 0, toFrame: projectLength };
  if (!Number.isSafeInteger(fromFrame) || !Number.isSafeInteger(toFrame) || fromFrame < 0 || toFrame <= fromFrame || toFrame > projectLength) throw new Error('预览区间须为工程内的非空帧区间');
  const length = toFrame - fromFrame;
  const layout=portraitLayout(project);
  const profile = {width,height:layout?.contentHeight||height,fps,master10:prores};
  const [cachedPicture,cachedMix]=parts?await Promise.all([parts.picture.get(),parts.mix.get()]):[];
  const spans = frozenPicture||cachedPicture?[]:pictureSpans(clips, projectLength, fromFrame, toFrame, profile);
  // Start the 320 ms ducking release before the sample and keep limiter lookahead at its end.
  const {mixStart,mixEnd}=soundRange(fromFrame,toFrame,projectLength,fps);
  const audible = clips.filter(c => ['video', 'narration', 'music'].includes(c.track) && c.start < mixEnd && c.start + c.duration > mixStart && (c.gain ?? 1) > 0 && !c.muted);
  const relevant = window ? new Set([...audible, ...spans.flatMap(s => s.layers || [s.top, s.under]).filter(Boolean)]) : clips.filter(c => ['video', 'narration', 'music'].includes(c.track));
  const ffmpeg = await requiredTool('ffmpeg');
  const melt = process.env.VIDEO_STUDIO_RENDER_ENGINE === 'ffmpeg' ? null : await mediaTool('melt');
  const media=await readSources(project,relevant,directory,fps,signal),pictures=pictureSources(media,proxies);
  const srtPath = output.slice(0, -4) + '.srt';
  await mkdir(path.dirname(output), { recursive: true });
  const result=await scratch(path.dirname(output),work=>withPortraitPaper({
    work,project,parts,layout:prores||frozenPicture||cachedPicture?null:layout,
    from:fromFrame,to:toFrame,total:projectLength,ffmpeg,signal
  },async preparing=>{
    await prepareGrades(project,spans.flatMap(s=>[...(s.layers||[s.top,s.under].filter(Boolean)),...s.grades||[]]),work,signal);
    const footage=async signal=>{
      let gpu=false;
      for (const [i, span] of spans.entries()) {
        onProgress((i / spans.length) * 0.45);
        const file=path.join(work,`span-${i}.mp4`);
        if(parts&&spans.length===1&&length>=8)
          gpu=await metalPreview(span,pictures,profile,file,signal);
        if(!gpu)await renderSpan(span,pictures,{...profile,interactive:!!parts},ffmpeg,file,signal);
      }
      onProgress(0.45);
      const picture = cachedPicture || frozenPicture || await assemblePicture(spans, work, {...profile,interactive:!!parts}, ffmpeg, melt, signal);
      onProgress(0.6);
      const mix = cachedMix || await renderMix(audible, media, work, fps, mixStart, mixEnd, ffmpeg, signal, layout && portraitEnding(projectLength,fps),project.timeline.master);
      return {gpu,picture,mix};
    };
    // A verified frozen picture may supply only video. Always rebuild the mix and its ducking
    // from this revision. The playback route has matched every visible layer and the end clock.
    const overlays=async signal=>frozenPicture||cachedPicture
      ? {layers:clips.filter(c=>c.track==='caption'),filters:[],map:'0:v:0'}
      : await pictureLayers(project,{work,directory,profile,layout,fromFrame,toFrame,projectLength,clips,signal,preparing});
    // An interactive window is short. Keep the long-form composition
    // sequential to bound concurrent graphics and decoder memory.
    const fast=parts&&length<=Math.ceil(6*fps)&&width*height<=1920*1080&&
      !cachedPicture&&!frozenPicture&&clips.some(c=>c.motion&&c.start<toFrame&&c.start+c.duration>fromFrame);
    const [{gpu,picture,mix},{layers,motion,filters,map,paper}]=fast
      ?await concurrentLayers(footage,overlays,signal):[await footage(signal),await overlays(signal)];
    await writeFile(path.join(work,'captions.srt'),createSrt(layers,fps,{fromFrame,toFrame}));
    const final=path.join(work,prores?'final.mov':'final.mp4');
    const mbps=preview?0:(project.settings?.videoMbps??0);
    if(![0,4,8,12,16,24,35,50,80].includes(mbps))throw Error('无效的 H.264 目标码率。');
    const quality=mbps?['-b:v',mbps+'M']:['-crf',preview?'22':'18'];
    const encoding = cachedPicture?['-c:v','copy']:prores?['-c:v','prores_ks','-profile:v','2','-pix_fmt','yuv422p10le','-threads','2']
      :hevc?['-c:v','libx265','-pix_fmt','yuv420p','-tag:v','hvc1','-preset','veryfast','-threads','2','-x265-params','pools=2:log-level=error',...quality]
      :mbps || frozenPicture || layout || layers.length ? ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', preview ? 'ultrafast' : 'veryfast', ...quality, '-threads', '2', ...(parts?seekArgs(fps):[])] : ['-c:v', 'copy'];
    const colorSources=[...new Set(clips.filter(c=>c.track==='video'&&c.start<toFrame&&c.start+c.duration>fromFrame).map(c=>c.assetId))].map(id=>media.get(id)).filter(a=>a?.kind==='video');
    // Only propagate an unambiguous SDR matrix. Do not invent HDR metadata for composites.
    const colorTags=colorSources.length&&colorSources.every(a=>a.colorMatrix==='bt709'&&a.colorPrimaries==='bt709'&&a.colorTransfer==='bt709')
      ?['-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709']:[];
    const sampleAt = frame => frameSample(frame,fps);
    const mixWindow = window ? ['-af', `atrim=start_sample=${sampleAt(fromFrame) - sampleAt(mixStart)}:end_sample=${sampleAt(toFrame) - sampleAt(mixStart)},asetpts=PTS-STARTPTS`] : [];
    onProgress(0.76);
    const inWindow=clips.filter(c=>c.start<toFrame&&c.start+c.duration>fromFrame);
    const trackCredit=activeStyleMusicCredit({...project,timeline:{...project.timeline,clips:inWindow}});
    const seek=frozenPicture&&fromFrame?['-ss',rounded(Math.max(0,fromFrame/fps-0.000001))]:[];
    await run(ffmpeg, [...ffBase, ...seek, ...inputArgs(picture), ...inputArgs(mix), ...(motion?.inputs ?? []), ...(paper||[]), ...filters, '-map', map, '-map', '1:a:0', ...encoding, ...colorTags, ...mixWindow, ...(trackCredit?['-metadata','comment='+trackCredit.line]:[]), ...(prores?['-c:a','pcm_s24le']:['-c:a','aac','-b:a','192k']),'-ar','48000','-movflags','+faststart',...muxClock(fps), '-t', rounded(length / fps), final], { cwd: work, signal });
    const info = await probeMedia(final, { signal });
    if (!info.hasAudio || info.width !== width || info.height !== height || Math.abs(info.duration - length / fps) > 1 / fps || (info.frames && info.frames !== length)) throw new Error('导出结果与工程的帧数或规格不符');
    const sha256 = await fileHash(final,{signal});
    signal?.throwIfAborted();
    // Keep any old SRT available for rollback if replacing its partner fails.
    const backup = path.join(work, 'previous.srt');
    let previous = false;
    try { await link(srtPath, backup); previous = true; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rename(path.join(work, 'captions.srt'), srtPath);
    try { await rename(final, output); }
    catch (error) {
      if (previous) await rename(backup, srtPath); else await unlink(srtPath);
      throw error;
    }
    if(parts)await Promise.all([!cachedPicture&&parts.picture.publish(output,sha256),!cachedMix&&parts.mix.publish(mix)]);
    onProgress(1);
    return { videoPath: output, srtPath, sha256, duration: info.duration, frames: length, engine: gpu?'metal':melt ? 'mlt' : 'ffmpeg', revision: project.revision, ...(paper?.length&&{parallelPaper:true}), ...(motion && {motion: motion.info}), ...(window && { window: { fromFrame, toFrame } }) };
  }));
  return result;
}

// Manual sound exports use the same sample boundaries and pre-roll as playback.
// Stems retain source and channel processing. The main ducking key, compressor
// and limiter are deliberately bypassed, and float preserves over-unity samples.
export function renderSoundFile(project,{directory,output,window,laneId=null,busId=null,taps=null,signal,format='wav'}){
  return mediaSlot(async()=>{
    const p=outputView(project),{clips,length,fps}=validate(p);
    const {fromFrame=0,toFrame=length}=window||{};
    if(![fromFrame,toFrame].every(Number.isSafeInteger)||fromFrame<0||toFrame>length||toFrame<=fromFrame)
      throw Error('无效的声音导出区间。');
    if(busId!=null&&(!busKeys.includes(busId)||laneId||format!=='wav')||!['wav','aac'].includes(format)||laneId&&(!lanesOf(p).some(l=>l.id===laneId&&audioRole(l.role))||format!=='wav'))
      throw Error('请选择可输出的声音轨道与格式。');
    const ffmpeg=await requiredTool('ffmpeg');
    const {mixStart:start,mixEnd:end}=soundRange(fromFrame,toFrame,length,fps);
    const inputs=clips.filter(c=>audioRole(c.track)&&(!laneId||laneOf(c)===laneId)&&c.start<end&&
      c.start+c.duration>start&&!c.muted&&(c.gain??1)>0&&p.assets.some(a=>a.id===c.assetId&&a.hasAudio));
    const sources=await readSources(p,inputs,directory,fps,signal);
    const sample=f=>frameSample(f,fps)-frameSample(start,fps);
    await mkdir(path.dirname(output),{recursive:true});
    return scratch(path.dirname(output),async work=>{
      const mix=await renderMix(inputs,sources,work,fps,start,end,ffmpeg,signal,portraitLayout(p)&&portraitEnding(length,fps),
        p.timeline.master,!!laneId,busId,taps&&{...taps,start:sample(fromFrame),end:sample(toFrame)});
      const temp=path.join(work,format==='wav'?'output.wav':'output.m4a');
      const audio=format==='aac'?['-c:a','aac','-b:a','256k']:['-c:a',laneId||busId?'pcm_f32le':'pcm_s24le','-rf64','auto'];
      await run(ffmpeg,[...ffBase,...inputArgs(mix),'-af',
        `apad,atrim=start_sample=${sample(fromFrame)}:end_sample=${sample(toFrame)},asetpts=PTS-STARTPTS`,
        ...audio,'-ar','48000','-ac','2',temp],{signal});
      const info=await probeMedia(temp,{signal});
      const expected=sample(toFrame)-sample(fromFrame);
      if(!info.hasAudio||info.sampleRate!==48000||Math.abs(Math.round(info.duration*48000)-expected)>(format==='wav'?1:1024))
        throw Error('导出的音频时长不符。');
      signal?.throwIfAborted();
      await rename(temp,output);
      return {samples:expected,channels:2,rate:48000};
    });
  },signal);
}

// Transparent editable title/graphic pass. The portrait layout's baked-in
// bars and underlying video are absent by design. Export the content stage.
export function renderOverlay(project,{directory,output,window,signal}){
  return mediaSlot(async()=>{
    const p=outputView(project),{clips,length,fps,width,height}=validate(p);
    const {fromFrame=0,toFrame=length}=window||{};
    if(![fromFrame,toFrame].every(Number.isSafeInteger)||fromFrame<0||toFrame>length||toFrame<=fromFrame)throw Error('透明图层区间无效。');
    const layers=clips.filter(c=>!c.adjustment&&['caption','graphic'].includes(c.track)&&c.start<toFrame&&c.start+c.duration>fromFrame);
    const ffmpeg=await requiredTool('ffmpeg');
    await mkdir(path.dirname(output),{recursive:true});
    return scratch(path.dirname(output),async work=>{
      const temp=path.join(work,'titles.mov'),frames=toFrame-fromFrame;
      let overlay=[];
      if(layers.some(c=>c.motion)){
        const {prepareMotionOverlay}=await import('./motion-render.mjs');
        const {inputs,filter,map}=await prepareMotionOverlay(layers,p.profile,{work,directory,projectId:p.id,
          fromFrame,toFrame,signal,firstInput:1,transparent:true});
        overlay=[...inputs,'-filter_complex',filter,'-map',map];
      }else if(layers.length){
        await writeFile(path.join(work,'titles.ass'),createAss(layers,p.profile));
        overlay=['-vf',`settb=${baseText(fps)},setpts=N+${fromFrame},ass=titles.ass:alpha=1,setpts=N`];
      }
      await run(ffmpeg,[...ffBase,'-f','lavfi','-i',`color=black@0:s=${width}x${height}:r=${rateText(fps)},format=yuva444p`,
        ...overlay,'-frames:v',String(frames),'-an','-c:v','prores_ks','-profile:v','4','-alpha_bits','16',
        '-pix_fmt','yuva444p10le','-threads','2',temp],{cwd:work,signal});
      const info=await probeMedia(temp,{signal});
      if(info.frames!==frames||info.width!==width||info.height!==height)throw Error('透明图层导出规格不符。');
      signal?.throwIfAborted();await rename(temp,output);
    });
  },signal);
}
