import {randomUUID} from 'node:crypto';
import {searchSources,importSource,importPublicLink} from './sources.mjs';
export function sourceSelection(store,{search=searchSources,acquire=importSource}={}) {
  const lists=new Map(),active=new Map();
  const transfers=new Map();
  async function execute(id,fn){
    if(store.get&&(await store.get(id))?.settings?.sourceScope==='project')throw Error('本工程仅使用已有素材。');
    const control=new AbortController();
    transfers.set(control,id);
    try{return await fn(control.signal);}finally{transfers.delete(control);}
  }
  return {
    stop(id){
      for(const [controller,key] of transfers)if(!id||id===key)controller.abort();
      if(!id){active.clear();lists.clear();}else{active.delete(id);lists.delete(id);}
    },
    direct:(id,url,rights)=>execute(id,signal=>importPublicLink(store,id,url,rights,signal)),
    async find(p,query,kind='any') {
      if(p.settings.sourceScope==='project')throw Error('本工程仅使用已有素材。');
      if(!String(query||'').trim())throw Error('请输入素材关键词。');
      const request=Symbol();active.set(p.id,request);
      let rows;
      try{
        rows=await execute(p.id,signal=>search(query,{kind,signal}));
        if(active.get(p.id)!==request)return [];
        if((await store.get(p.id)).settings.sourceScope==='project')throw Error('工程已切换为仅使用本地素材。');
        if(active.get(p.id)!==request)return [];
      }finally{if(active.get(p.id)===request)active.delete(p.id);}
      const candidates=rows.map(row=>({key:randomUUID(),row}));
      if(lists.size>=32)lists.delete(lists.keys().next().value);
      lists.set(p.id,candidates);
      return candidates.map(({key,row:r})=>({key,title:r.title,kind:r.kind,provider:r.provider,url:r.url,credit:r.credit,license:r.license,date:r.date,eventDate:r.eventDate||'',hasWindow:!!r.youtubeId}));
    },
    async pick(p,requests) {
      if(p.settings.sourceScope==='project')throw Error('本工程仅使用已有素材。');
      if(!Array.isArray(requests)||!requests.length||requests.length>12)throw Error('请选择本次搜索中的素材。');
      const choices=requests.map(r=>{
        const match=lists.get(p.id)?.find(c=>c.key===r.key);
        if(!match)throw Error('候选已更新，请重新搜索。');
        return {row:match.row,window:r.window};
      });
      const assets=[];
      for(const {row,window} of choices){
        const current=await store.get(p.id);
        if(current.settings.sourceScope==='project')throw Error('工程已切换为仅使用本地素材。');
        assets.push((await execute(p.id,signal=>acquire(store,p.id,row,{window,signal}))).id);
      }
      return assets;
    }
  };
}
