import {createHash} from 'node:crypto';
import {readFile,stat,writeFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {grading,sat} from '../www/color-grade.js';

export const digest=data=>createHash('sha256').update(data).digest('hex');
const fail=text=>{throw Object.assign(Error(text),{status:422});};
const triple=list=>list.length===3&&list.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6);
export const maxCube=20*1024*1024;
export function parseCube(data){
  if(data.length>maxCube)fail('LUT 不能超过 20 MB。');
  let size,min=[0,0,0],max=[1,1,1],index=0,grid;
  for(const line of data.toString('utf8').split(/\r\n?|\n/)){
    const clean=line.split('#',1)[0].trim();if(!clean)continue;
    const items=clean.split(/\s+/),token=items[0];
    if(token==='TITLE')continue;
    if(token==='LUT_3D_SIZE'){
      if(size||items.length!==2||!Number.isInteger(Number(items[1]))||Number(items[1])<2||Number(items[1])>65)
        fail('只支持 2 至 65 阶的三维 .cube 表。');
      size=Number(items[1]);grid=new Float32Array(3*size**3);continue;
    }
    if(token==='DOMAIN_MIN'||token==='DOMAIN_MAX'){
      const bounds=items.slice(1).map(Number);
      if(!triple(bounds))fail('LUT 输入范围无效。');
      if(token==='DOMAIN_MIN')min=bounds;else max=bounds;
      continue;
    }
    const values=items.map(Number);
    if(!grid||!triple(values)||index>=grid.length)fail('请提供有效的 RGB 三维 .cube 文件。');
    grid.set(values,index);index+=3;
  }
  if(!grid||index!==grid.length||min.some((v,i)=>v>=max[i]))fail('LUT 行数或输入范围与规格不一致。');
  return {size,sample(rgb){
    const f=rgb.map((v,i)=>sat((v-min[i])/(max[i]-min[i]))*(size-1));
    const a=f.map(v=>Math.min(size-2,Math.floor(v))),[x,y,z]=f.map((v,i)=>v-a[i]);
    const pos=3*(a[0]+size*(a[1]+size*a[2]));
    const pair=(i,delta,w)=>(1-w)*grid[i]+w*grid[i+delta];
    const face=i=>(1-y)*pair(i,3,x)+y*pair(i+size*3,3,x);
    return [0,1,2].map(i=>(1-z)*face(pos+i)+z*face(pos+i+3*size*size));
  }};
}
export async function readCube(file,hash,root){
  const real=await realpath(file);
  if(root&&!real.startsWith(await realpath(root)+path.sep))fail('调色文件须位于工程文件夹中。');
  const info=await stat(real);
  if(!info.isFile()||info.size>maxCube)fail('工程 LUT 文件无效。');
  const bytes=await readFile(real);
  if(digest(bytes)!==hash)fail('调色表指纹已改变，请重新导入原版。');
  return bytes;
}

export const lookFile=look=>'grade-'+digest(JSON.stringify(look)).slice(0,32)+'.cube';
// Files passed to libavfilter contain only a generated grid of finite numbers.
// Uploaded filenames, comments and paths are never embedded in filter syntax.
export async function prepareGrades(p,clips,work,signal){
  const prepared=new Set();
  for(const c of clips){
    const look=c.pictureAdjust?.look;if(!look)continue;
    const name=lookFile(look);
    if(prepared.has(name))continue;
    let cube;
    if(look.lut){
      const ref=p.luts?.find(a=>a.sha256===look.lut);
      if(!ref)fail('找不到原调色表，请重新导入。');
      cube=parseCube(await readCube(ref.path,ref.sha256));
    }
    const size=Math.max(look.qualifier?49:33,cube?.size||0),grade=grading(look,cube?.sample);
    const text=['LUT_3D_SIZE '+size],step=1/(size-1);
    for(let b=0;b<size;b++){
      signal?.throwIfAborted();
      if(!(b%4))await new Promise(r=>setImmediate(r));
      for(let g=0;g<size;g++)for(let r=0;r<size;r++)
        text.push(grade([r*step,g*step,b*step]).map(v=>v.toFixed(6)).join(' '));
    }
    await writeFile(path.join(work,name),text.join('\n')+'\n',{signal,mode:0o600});
    prepared.add(name);
  }
}
