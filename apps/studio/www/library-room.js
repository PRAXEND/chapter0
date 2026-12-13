import {sheet,escapeText as esc} from './track-panel.js';
import {isLocked} from './tracks.js';
import {folders,types,filterMedia,presetType} from './library-tools.js';
import {icon} from './desk.js';

const btn=(key,text)=>`<button type="button" data-library="${key}">${text}</button>`;
export function libraryRoom({p,signal,commit},chosen,reload){
  const all=new Map(p.assets.map(a=>[a.id,a]));
  const selected=new Set(chosen?[chosen]:[]),problems=new Map();
  const content=`<div class="shelf-query"><input type="search" name="query" placeholder="搜索文件、分箱或标签" aria-label="搜索素材">
    ${btn('all','选择结果')}${btn('clear','清空选择')}${btn('scan','检查原片')}</div>
    <div class="shelf-main"><div class="shelf-rows"></div><div class="shelf-admin">
    <h3></h3><label>分箱<input name="folder" maxlength="48" list="local-folders"></label>
    <datalist id="local-folders">${folders(p).map(v=>`<option value="${esc(v)}"></option>`).join('')}</datalist>
    <label>标签 · 用逗号分开<input name="tags"></label>
    <label>收藏<select name="star"><option value="">保持不变</option><option value="yes">加入收藏</option><option value="no">移出收藏</option></select></label>
    <small>批量整理只更新改过的字段，原文件和时间线位置不变。</small>
    <div class="shelf-info"></div>
    <label class="import-pick">${icon('link')} 重新链接原片<input name="repair" type="file" accept="audio/*,video/*,image/*"></label>
    <small>只接受原指纹。重连单独生效，受损的副本会保留在工程的 recovered 文件夹。</small>
    </div></div><small class="shelf-note" role="status"></small>`;
  const dirty=new Set(),index=new Map((p.timeline.catalog||[]).map(m=>[m.id,m]));
  const get=id=>index.get(id)||{id,folder:'',tags:[],favorite:false};
  let busy=false;
  function items(f){
    const fields=f.elements,result=[];
    for(const id of selected){
      const item=get(id),next={...item};
      if(dirty.has('folder'))next.folder=fields.folder.value.trim();
      if(dirty.has('tags'))next.tags=[...new Set(fields.tags.value.split(/[,，、\n]/).map(t=>t.trim()).filter(Boolean))];
      if(dirty.has('star')&&fields.star.value)next.favorite=fields.star.value==='yes';
      if(JSON.stringify(next)!==JSON.stringify(item))result.push(next);
    }
    return result;
  }
  const controller=new AbortController();
  const d=sheet({title:'素材管理',content,confirm:'应用整理',signal,init(f,close){
    const q=s=>f.querySelector(s),fields=f.elements,list=q('.shelf-rows'),note=q('.shelf-note'),repair=fields.repair;
    const url='/api/projects/'+encodeURIComponent(p.id);
    const matches=()=>filterMedia(p,{query:fields.query.value}).matches;
    const clicked=s=>q('[data-library="'+s+'"]');
    function draw(){
      list.innerHTML=matches().map(a=>{
        const item=get(a.id),isSelected=selected.has(a.id);
        const detail=[item.favorite?'★':'',item.folder,...item.tags.map(t=>'#'+t)].filter(Boolean).join('  ');
        return `<label class="shelf-file" title="${esc(a.name)}" data-picked="${isSelected}"><input type="checkbox" data-asset="${esc(a.id)}" ${isSelected?'checked':''}>${icon(a.kind==='audio'?'music':a.kind==='video'?'preview':'picture')}
          <span>${esc(a.name)}<small>${esc(detail||({image:'图片',video:'视频',audio:'声音'})[a.kind])}</small></span>${problems.has(a.id)?`<b>${esc(problems.get(a.id))}</b>`:''}</label>`;
      }).join('')||'<p>没有匹配的素材。</p>';
    }
    function refresh(){
      const id=selected.size===1?[...selected][0]:null,item=get(id),a=all.get(id);
      q('h3').textContent=`已选 ${selected.size} / ${all.size} 份`;
      for(const k of ['folder','tags','star']){
        const field=fields[k];field.disabled=!selected.size;
        if(dirty.has(k))continue;
        field.value=!id?'':k==='folder'?item.folder:k==='tags'?item.tags.join('，'):item.favorite?'yes':'no';
        if(k!=='star')field.placeholder=!id?'不更改':k==='folder'?'留空移出分箱':'以逗号分隔';
      }
      q('.shelf-info').textContent=a?`${a.name} · ${((a.size||0)/1048576).toFixed(1)} MB · SHA-256 ${a.sha256.slice(0,12)}…`:'选中单个文件可重新链接';
      repair.disabled=!a||busy||items(f).length>0;
      q('[type=submit]').disabled=busy||!selected.size;
    }
    for(const k of ['folder','tags','star'])fields[k].oninput=()=>{dirty.add(k);refresh();};
    fields.query.oninput=draw;
    list.onchange=e=>{
      const id=e.target.dataset.asset;
      if(!id)return;
      if(e.target.checked)selected.add(id);else selected.delete(id);
      e.target.closest('label').dataset.picked=e.target.checked;refresh();
    };
    clicked('all').onclick=()=>{for(const a of matches())selected.add(a.id);draw();refresh();};
    clicked('clear').onclick=()=>{selected.clear();dirty.clear();draw();refresh();};
    const request=async(route,options)=>{
      const res=await fetch(url+route,{...options,signal:controller.signal}),data=await res.json();
      if(!res.ok)throw Error(data.error||'读取原片时出错。');return data;
    };
    clicked('scan').onclick=async()=>{
      if(busy)return;busy=true;refresh();clicked('scan').disabled=true;
      note.textContent='正在本机核对工程原片指纹…';
      try{
        const result=await request('/media-status');
        if(result.revision!==p.revision)throw Error('工程已变动，请重新打开素材管理。');
        problems.clear();for(const a of result.missing)problems.set(a.id,a.reason);
        note.textContent=problems.size?'已标记 '+problems.size+' 份不可用原片，选择单个文件重新链接。':'已核对 '+all.size+' 份原片，全部可用。';
        draw();
      }catch(e){note.textContent=e.message;}
      finally{busy=false;refresh();clicked('scan').disabled=false;}
    };
    repair.onchange=async()=>{
      const file=repair.files[0],id=[...selected][0];repair.value='';
      if(!file||busy||selected.size!==1)return;
      f.inert=busy=true;note.textContent='正在核对并重连…';
      try{
        await request('/assets',{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name),
          'X-Project-Revision':String(p.revision),'X-Relink-Asset':encodeURIComponent(id)},body:file});
        close();await reload();
      }catch(e){note.textContent=e.message;}
      finally{f.inert=busy=false;refresh();}
    };
    draw();refresh();
  },submit(f){
    const updates=items(f);if(!updates.length)return;
    return commit([{op:'catalog',items:updates}],p.revision);
  }});
  d.classList.add('shelf-room');d.addEventListener('close',()=>controller.abort(),{once:true});
}

export function presetRoom({p,signal,commit},clip,target){
  const kind=presetType(clip);
  if(!kind)return;
  const presets=(p.timeline.presets||[]).filter(i=>i.kind===kind);
  const compatible=target.filter(c=>presetType(c)===kind&&!isLocked(p,c));
  const content=`<label>选用预设<select name="choice"><option value="">选择本工程的${types[kind]}预设</option>
    ${presets.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select></label>
    <p>可应用于已选的 ${compatible.length} 个同类未锁定片段。${({video:'包含调色、裁剪、混合和抠图。',sound:'包含音量、淡入淡出与均衡。',text:'保留各自的文字与位置。'})[kind]}</p>
    <label>将当前片段已保存的属性记为预设<input name="titleText" type="text" placeholder="预设名称" maxlength="60"></label>`;
  sheet({title:types[kind]+'预设',content,signal,confirm:'应用预设',
    extra:'<button type="submit" name="remember">新建</button><button type="submit" name="forget" class="danger">删除预设</button>',
    init(f){
      const select=f.elements.choice,save=f.querySelector('.primary'),field=f.elements.titleText;
      select.onchange=()=>{save.disabled=!select.value||!compatible.length;f.elements.forget.disabled=!select.value;};
      field.oninput=()=>{f.elements.remember.disabled=!field.value.trim();};
      field.oninput();select.onchange();
    },
    submit(f,action){
      const name=f.elements.titleText.value.trim(),item=presets.find(t=>t.id===f.elements.choice.value);
      if(action==='remember'){
        if(!name||presets.some(t=>t.name===name))throw Error('请为新预设取一个不同的名称。');
        return commit([{op:'preset',name,source:clip.id}],p.revision);
      }
      if(!item)throw Error('请先选择预设。');
      if(action==='forget')return commit([{op:'preset-remove',id:item.id}],p.revision);
      return commit(compatible.map(c=>({op:'update',id:c.id,changes:structuredClone(item.changes)})),p.revision);
    }});
}
