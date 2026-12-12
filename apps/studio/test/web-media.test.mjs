import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {Readable} from 'node:stream';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import path from 'node:path';
import {archiveVideos,pageCandidates,webCandidates} from '../src/web-media.mjs';
import {searchSources,importSource,searchFacts} from '../src/sources.mjs';
import {publicRoute} from '../src/github-media.mjs';

const page='https://press.example/intro/';
const html=`<title>Demo &amp; test</title>
<link rel="preload" as="video" href="/action.mp4">
<meta content="Lab" property="og:site_name"><meta content='A&amp;B' property='og:description'>
<meta property=og:video content='https://assets.example/launch.webm'>
<meta property="og:image" content="thumb.jpg">
<script type="application/ld+json">{"@graph":[{"@type":"VideoObject","name":"Landing","contentUrl":"//media.example/ld.mp4","uploadDate":"2026-12-01","license":"https://license.example/by"}]}</script>
<script>window.bad='<video src="ignored.mp4">'</script>
<video controls poster="still.jpg"><source src="/action.mp4"><source src='other.mov?q=first&amp;t=second'></video>
<video src=relative.mp4></video><audio><source src="sample.mp3"></audio>
<img width="24" src="icon.png"><img alt="Wide" srcset="a.jpg 200w, b.jpg 1600w">
<iframe src="https://www.youtube-nocookie.com/embed/12345678901"></iframe>
<a href="file:///tmp/test.mov">invalid</a><video src="https://user:pass@other.invalid/new.mp4">
<video src="http://invalid.example/clear.mp4"><a href="https://bad.example:1234/port.mp4">invalid</a>`;

test('page media links, player sources, JSON-LD, previews, relative bases and credits stay separate',async()=>{
  const rows=pageCandidates(page,html,{kind:'video'});
  assert.equal(rows.length,6);assert.equal(rows[0].title,'Landing');assert.equal(rows[0].url,page);
  assert.equal(rows[0].licenseUrl,'https://license.example/by');assert.equal(rows[0].date,'2026-12-01');
  assert.ok(rows.every(r=>r.kind==='video'&&r.statement==='A&B'));
  assert.ok(rows.some(r=>r.downloadUrl==='https://press.example/intro/other.mov?q=first&t=second'));
  assert.equal(rows.find(r=>r.youtubeId).youtubeId,'12345678901');
  assert.equal(rows.filter(r=>r.downloadUrl.endsWith('action.mp4')).length,1);
  assert.ok(rows.every(r=>!r.downloadUrl.includes('ignored')));
  const images=pageCandidates(page,html,{kind:'image'}).map(r=>r.downloadUrl);
  assert.deepEqual(images.map(x=>x.split('/').pop()),['thumb.jpg','b.jpg','still.jpg']);
  const [audio]=await searchSources(page,{kind:'audio',readHtml:async()=>({url:'https://news.example/from/',html})});
  assert.equal(audio.downloadUrl,'https://news.example/from/sample.mp3');assert.equal(audio.credit,'Lab');
});
test('one unreachable page leaves other sources usable, never requests an iframe or a local URI',async()=>{
  const seen=[],failed=[];
  const results=await webCandidates([page,'https://offline.example/a','https://files.example/demo.mp4'],{
    kind:'video',readHtml:async u=>{seen.push(u);if(u===page)return html;throw Error('offline');},onDiagnostic:d=>failed.push(d)
  });
  assert.deepEqual(seen,[page,'https://offline.example/a']);assert.equal(failed.length,1);
  assert.equal(results[1].provider,'files.example');assert.equal(results[1].license,'使用范围待核');
  for(const candidate of ['file:///p','http://private.example','https://name:pw@site.example:123/path'])
    await assert.rejects(searchSources(candidate),/HTTPS/);
  for(const candidate of ['https://127.0.0.1/a','https://[::1]/a'])
    await assert.rejects(searchSources(candidate),/公开网络/);
  const ctrl=new AbortController();ctrl.abort();
  await assert.rejects(searchSources(page,{signal:ctrl.signal}),{name:'AbortError'});
});
test('keyword retrieval uses optional video channels for unrelated topics and uses a separate public sound catalog',async()=>{
  const called=[],results=await searchSources('butterfly',{kind:'video',readJson:async()=>({query:{pages:[]}}),catalogs:[],
    archiveSearch:async q=>{called.push('archive '+q);return [{kind:'video',downloadUrl:'https://test.example/v.mp4'}];},
    channelSearch:async q=>{called.push('channel '+q);return [{kind:'video',downloadUrl:'https://test.example/b.mp4'}];}
  });
  assert.deepEqual(called,['archive butterfly','channel butterfly']);assert.equal(results.length,2);
  const [sound]=await searchSources('light wind',{kind:'audio',readJson:async url=>{
    assert.equal(url.pathname,'/v1/audio/');return {results:[{source:'Freesound',license:'cc0',url:'https://files.example/wind.mp3',foreign_landing_url:page}]};
  }});
  assert.equal(sound.kind,'audio');assert.equal(sound.url,page);
  const facts=await searchFacts('butterfly',{readJson:async u=>new URL(u).hostname==='api.gdeltproject.org'?{articles:[{url:page,title:'Migration'}]}:{}});
  assert.equal(facts[0].excerptSource,'title-only');
});
test('Archive uses a real video derivative and excludes restricted items and unrelated alternate files',async()=>{
  const seen=[],rows=await archiveVideos('butterfly',{readJson:async u=>{
    seen.push(String(u));
    if(u instanceof URL)return {response:{docs:[{identifier:'abc'},{identifier:'hidden'},{identifier:'../skip'}]}};
    const id=u.split('/').pop();
    return {metadata:{identifier:id,creator:['Test Lab'],mediatype:'movies','access-restricted-item':id==='hidden'},files:[
      {name:'cover.jpg',size:123,height:1080},{name:'clip.mp4',size:43210,height:720},{name:'clip.webm',size:1234,height:1080},
      {name:'outtake.mp4',size:234,height:480},{name:'private.webm',size:234,height:1080,private:true}]};
  }});
  assert.equal(rows.length,1);assert.equal(seen.length,3);assert.equal(rows[0].credit,'Test Lab');
  assert.deepEqual(rows[0].alternateUrls,['https://archive.org/download/abc/clip.mp4']);
  assert.equal(rows[0].downloadUrl,'https://archive.org/download/abc/clip.webm');
});
test('scope changed during a source download stops registration and cleans up local staging',async t=>{
  const cache=await mkdtemp(path.join(tmpdir(),'web-row-'));t.after(()=>rm(cache,{recursive:true,force:true}));
  const p={assets:[],settings:{}},store={get:()=>p,paths:()=>({cache}),addAsset:()=>assert.fail('disabled')};
  await assert.rejects(importSource(store,'id',pageCandidates(page,html)[0],{
    openMedia:async()=>Object.assign(Readable.from(['foo']),{headers:{'content-type':'video/mp4'}}),
    probe:async(_f,opts)=>{assert.equal(opts.publicMedia,true);p.settings.sourceScope='project';return {kind:'video'};}
  }),/切换/);
  assert.deepEqual(await readdir(cache),[]);
  assert.equal(publicRoute('press.example',{},'darwin'),'system');
  assert.equal(publicRoute('press.example',{HTTPS_PROXY:'http://localhost'},'darwin'),'environment');
  assert.equal(publicRoute('press.example',{NO_PROXY:'.example'},'darwin'),'direct');
});

test('local drafts never submit the raw brief and portable projects strip signed links throughout',async t=>{
  const {publicText,localSearchTerm}=await import('../src/source-privacy.mjs');
  const {portableProject}=await import('../src/library.mjs');
  const cache=await mkdtemp(path.join(tmpdir(),'portable-links-'));t.after(()=>rm(cache,{recursive:true,force:true}));
  const url='https://cdn.example/media.mp4?token=secret#other';
  const p={brief:'机器人｜内部备注 private@example.org 请看 '+url,settings:{sourceUrls:[url]},assets:[],facts:[{url}]};
  assert.equal(localSearchTerm(p),'机器人');assert.equal(localSearchTerm({brief:'联络 private@example.org'}),'');
  const {readFile}=await import('node:fs/promises');
  const file=await portableProject(p,path.join(cache,'copy'));
  const data=await readFile(file,'utf8');
  assert.ok(!data.includes('secret')&&!data.includes('other'));assert.ok(p.brief.includes('token=secret'));
  assert.equal(publicText('a https://youtube.com/watch?v=12345678901&t=private'),'a https://www.youtube.com/watch?v=12345678901');
});
