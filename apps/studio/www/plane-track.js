import {atPath} from './mask-path.js';
import {maskLayers,combineMasks,validateMask} from './clip-automation.js';

const round=x=>Math.round(x*1e6)/1e6;
export function transformPoint(h,[x,y]){
  const scale=h[6]*x+h[7]*y+1;
  if(!Number.isFinite(scale)||Math.abs(scale)<.001)throw Error('纹理点过近或发生翻转，请换一个跟踪区域。');
  return [round((h[0]*x+h[1]*y+h[2])/scale),round((h[3]*x+h[4]*y+h[5])/scale)];
}

// Two markers constrain similarity, three affine motion, four a homography.
// Pivoting also rejects linearly dependent or almost coincident anchors.
export function planeFit(pairs){
  const rows=[];
  if(pairs.length===1){
    const {from:[x,y],to:[u,v]}=pairs[0];return [1,0,u-x,0,1,v-y,0,0];
  }
  if(![2,3,4].includes(pairs.length))throw Error('请选择 2 至 4 处相互分开的纹理。');
  for(const {from:[x,y],to:[u,v]} of pairs){
    if(pairs.length===2){
      rows.push([x,-y,1,0,u],[y,x,0,1,v]);
    }else{
      const add=pairs.length===4;
      rows.push([x,y,1,0,0,0,...add?[-u*x,-u*y]:[],u],[0,0,0,x,y,1,...add?[-v*x,-v*y]:[],v]);
    }
  }
  const n=rows.length;
  for(let j=0;j<n;j++){
    let k=j;
    for(let i=j+1;i<n;i++)if(Math.abs(rows[i][j])>Math.abs(rows[k][j]))k=i;
    if(Math.abs(rows[k][j])<1e-6)throw Error('纹理点过近或共线，请分散选择平面上的特征。');
    [rows[j],rows[k]]=[rows[k],rows[j]];
    const divisor=rows[j][j];rows[j]=rows[j].map(v=>v/divisor);
    for(let i=0;i<n;i++)if(i!==j){
      const delta=rows[i][j];rows[i]=rows[i].map((v,m)=>v-delta*rows[j][m]);
    }
  }
  const a=rows.map(row=>row[n]);
  return n===4?[a[0],-a[1],a[2],a[1],a[0],a[3],0,0]:n===6?[...a,0,0]:a;
}

export function maskVertices(m,frame,w=1,h=1){
  const points=m.shape==='polygon'?atPath(m,frame):m.shape==='ellipse'?
    Array.from({length:24},(_,i)=>[.5+.5*Math.cos(i*Math.PI/12),.5+.5*Math.sin(i*Math.PI/12)]):[[0,0],[1,0],[1,1],[0,1]];
  const rad=(m.angle??0)*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
  return points.map(([x,y])=>[m.x+m.width*(x-.5)*cos-m.height*h/w*(y-.5)*sin,m.y+m.height*(y-.5)*cos+m.width*w/h*(x-.5)*sin]);
}

export function trackedMask(mask,layer,info,anchor){
  const layers=maskLayers(mask),m=layers[layer];
  if(!m||!Array.isArray(info.plane)||info.plane.length<2)throw Error('未找到可靠的蒙版平面。');
  const points=maskVertices(m,anchor,info.width,info.height);
  const local=([x,y])=>[x/2+.25,y/2+.25];
  // A two-canvas bounding box lets an edge move outside the picture.
  const path=info.plane.map(({frame,matrix})=>({frame,points:points.map(p=>local(transformPoint(matrix,p)))}));
  layers[layer]={shape:'polygon',x:.5,y:.5,width:2,height:2,points:points.map(local),path,
    smooth:m.smooth||0,feather:m.feather||0,invert:!!m.invert,...layer&&{op:m.op}};
  const next=combineMasks(layers);
  validateMask(next);return next;
}
