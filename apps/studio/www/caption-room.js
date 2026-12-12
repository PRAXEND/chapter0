import {captionType} from './type-panel.js';
import {sheet,escapeText as esc} from './track-panel.js';
import {captionTable,paintPresets} from './captions.js';
import {lanesOf,laneOf} from './tracks.js';
import {icon} from './desk.js';

const option=(id,name)=>`<option value="${esc(id)}">${esc(name)}</option>`;
const btn=(key,label,title=label,off=false)=>`<button type="button" data-cue="${key}" title="${esc(title)}" ${off?'disabled':''}>${label}</button>`;
export function captionRoom({p,view,signal,commit},focus,format,parse,seek){
  const table=captionTable(p),lanes=lanesOf(p).filter(l=>l.role==='caption');
  const initial=focus?.track==='caption'?focus:table.rows.find(c=>c.start<=view.frame&&view.frame<c.start+c.duration)||table.rows[0];
  const count=35;
  let page=0,active=initial?.id;
  const cursors=new Map(),issues=new Set();
  const content=`<div class="cue-filters"><select name="lane" aria-label="字幕轨道">${lanes.map(l=>option(l.id,l.name)).join('')}</select>
    <label>${icon('search')}<input name="query" type="search" placeholder="搜索字幕" aria-label="搜索字幕"></label>
    <input name="replacement" placeholder="替换成" aria-label="替换成">${btn('replace','全部替换','在当前轨道中替换匹配的文字，跳过锁定行')}</div>
    <div class="cue-actions"><select aria-label="统一样式" name="paint">${option('current','沿用所选行样式')}${Object.entries(paintPresets).map(([k,[name]])=>option(k,name)).join('')}</select>
    ${btn('style','应用到匹配行')}${btn('design','排版与动画')}${btn('previous','‹','上一页')}<output></output>${btn('next','›','下一页')}</div>
    <div class="cue-scroll"><table><thead><tr><th>定位</th><th>开始帧</th><th>结束帧（不含）</th><th>字幕文字</th><th>断句</th></tr></thead><tbody></tbody></table></div>
    <small data-cue-note role="status"></small>`;
  const dialog=sheet({title:'字幕编辑',content,confirm:'应用字幕修改',signal,init(form){
    const q=s=>form.querySelector(s),field=k=>form.elements.namedItem(k);
    const body=q('tbody'),note=q('[data-cue-note]'),list=()=>table.lane(field('lane').value).filter(c=>c.text.includes(field('query').value));
    const current=()=>table.rows.find(c=>c.id===active);
    if(initial)field('lane').value=laneOf(initial);
    const help=()=>`时间可填帧号或 时:分:秒:帧。断句取文字光标及播放头（${format(view.frame)}），播放头在句外则按字数分配时长。合并沿用第一句样式。`;
    function draw(info=''){
      const all=list(),pages=Math.max(1,Math.ceil(all.length/count)),selected=all.findIndex(c=>c.id===active);
      if(selected<0)active=all[0]?.id;
      page=Math.min(Math.max(0,page),pages-1);
      q('output').textContent=`${page+1} / ${pages} · ${all.length} 句`;
      q('[data-cue=previous]').disabled=!page;q('[data-cue=next]').disabled=page===pages-1;
      q('[data-cue=style]').disabled=!all.length;
      q('[data-cue=design]').disabled=!table.writable(current());
      q('[data-cue=replace]').disabled=!all.length||!field('query').value;
      const old=body.parentElement.parentElement.scrollTop;
      body.innerHTML=all.slice(page*count,(page+1)*count).map((c,i)=>{
        const index=page*count+i+1,edit=table.adjustable(c),locked=!table.writable(c);
        const stamp=(key,n)=>`<td><input class="mono" aria-label="第 ${index} 句${key==='in'?'开始':'结束'}帧" data-clock="${key}" value="${format(n)}" ${edit?'':'disabled'}></td>`;
        return `<tr data-line="${esc(c.id)}" aria-selected="${c.id===active}"><td>${btn('seek',locked?icon('locked'):String(index),'将播放头定位到本句')}</td>
        ${stamp('in',c.start)}${stamp('out',c.start+c.duration)}
        <td><textarea rows="2" maxlength="4000" aria-label="第 ${index} 句字幕" ${locked?'disabled':''}>${esc(c.text)}</textarea></td>
        <td>${btn('split','拆','在光标处断句',!edit)}${btn('merge','合','与轨内下一句合并，沿用本句样式',!edit||!!field('query').value)}</td></tr>`;
      }).join('')||'<tr><td colspan="5">这里没有匹配的字幕，请切换轨道或导入字幕。</td></tr>';
      body.parentElement.parentElement.scrollTop=old;
      note.textContent=info||help();
    }
    function select(tr){
      const id=tr.dataset.line;
      if(active===id)return;
      const old=q('[aria-selected=true]');if(old)old.setAttribute('aria-selected','false');
      tr.setAttribute('aria-selected','true');active=id;
      q('[data-cue=design]').disabled=!table.writable(current());
    }
    body.onfocusin=e=>{const tr=e.target.closest('[data-line]');if(tr)select(tr);};
    body.oninput=e=>{
      const tr=e.target.closest('[data-line]');if(!tr)return;select(tr);
      const c=current();
      if(e.target.tagName==='TEXTAREA'){c.text=e.target.value;return;}
      const [left,right]=tr.querySelectorAll('input'),a=parse(left.value,p.profile.fps),b=parse(right.value,p.profile.fps);
      const ok=Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&b>a&&b<=p.profile.fps*86400;
      if(ok){c.start=a;c.duration=b-a;issues.delete(c.id);}else issues.add(c.id);
      field('lane').disabled=field('query').disabled=issues.size>0;
      tr.classList.toggle('cue-invalid',!ok);note.textContent=issues.size?'请先修正标红的时码。':help();
    };
    for(const type of ['keyup','pointerup','input','select','blur'])body.addEventListener(type,e=>{
      if(e.target.tagName==='TEXTAREA')cursors.set(e.target.closest('tr').dataset.line,e.target.selectionStart);
    },true);
    function filter(){
      if(issues.size){note.textContent='请先修正时码，尚未筛选。';return;}
      page=0;draw();
    }
    field('lane').onchange=filter;field('query').oninput=filter;
    form.addEventListener('click',e=>{
      const button=e.target.closest('[data-cue]');if(!button)return;
      try{
        if(issues.size)throw Error('请先修正标红的时码。');
        const tr=button.closest('tr');if(tr)select(tr);
        const c=current(),action=button.dataset.cue,items=list();
        if(['style','replace'].includes(action)&&(!items.includes(c)||laneOf(c)!==field('lane').value)){
          draw('匹配结果已经改变，请确认后重新应用。');return;
        }
        if(action==='seek'){seek(c.start);note.textContent=help();return;}
        if(action==='previous'||action==='next'){page+=action==='previous'?-1:1;active=items[page*count]?.id;draw();q('.cue-scroll').scrollTop=0;return;}
        if(action==='replace'){
          const n=table.replace(items,field('query').value,field('replacement').value);
          field('query').value='';page=0;draw('已替换 '+n+' 句，锁定行保持原样。');return;
        }
        if(action==='design'){
          if(!table.writable(c))throw Error('请先选中一行未锁定的字幕。');
          return captionType({p,view,signal},c,changes=>{Object.assign(c,changes);draw('已修改所选行，保存字幕表后写入工程。');});
        }
        if(action==='style'){
          table.style(items,field('paint').value==='current'?c:field('paint').value);
          draw('已统一 '+items.filter(table.writable).length+' 句的样式，位置和时码不变。');return;
        }
        if(action==='split'){
          const second=table.split(c,cursors.get(c.id)??tr.querySelector('textarea').selectionStart,view.frame);
          field('query').value='';active=second.id;page=Math.floor(list().indexOf(second)/count);
        }else if(action==='merge')table.merge(c);
        draw();q('tr[aria-selected=true]')?.scrollIntoView({block:'nearest'});
      }catch(e){note.textContent=e.message;}
    });
    page=Math.max(0,Math.floor(list().findIndex(c=>c.id===active)/count));draw();
    requestAnimationFrame(()=>q('tr[aria-selected=true]')?.scrollIntoView({block:'nearest'}));
  },submit:()=>{
    if(issues.size)throw Error('请先修正标红的时码。');
    const ops=table.commands();
    if(!ops.length)return;
    return commit(ops,p.revision);
  }});
  dialog.classList.add('cue-room');
  return dialog;
}
