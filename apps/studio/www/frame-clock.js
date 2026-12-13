// Frames stay integers. Rates in the JSON schema are numbers for compatibility
// with old projects. Normalize broadcast aliases once, serialize clock ratios
// whenever an external decoder, muxer or motion renderer consumes a rate.
export const frameRates=[24000/1001,24,25,30000/1001,30,50,60000/1001,60];
const broadcast=new Map([[23.976,24000],[29.97,30000],[59.94,60000]]);
export function clockRate(fps){
  for(const [alias,numerator] of broadcast){
    if(fps===alias||fps===numerator+'/1001'||fps===numerator/1001)
      return {fps:numerator/1001,numerator,denominator:1001};
  }
  if(Number.isSafeInteger(fps)&&fps>0&&fps<=60)return {fps,numerator:fps,denominator:1};
  throw Error('请使用 1–60 整数帧率或 23.976、29.97、59.94 fps。');
}
export const rateText=fps=>{
  const {numerator:n,denominator:d}=clockRate(fps);
  return d===1?String(n):n+'/'+d;
};
export const baseText=fps=>{
  const {numerator:n,denominator:d}=clockRate(fps);
  return d+'/'+n;
};
export const rateLabel=fps=>String(Number(fps.toFixed(3)));
// Asset time zero is the first picture. A recording may start with audio
// before its video stream. Add that lead once, only at a file decoder.
export function sourceTimestamp(asset,seconds){
  return asset?.kind==='image'?0:(asset?.videoStart||0)+seconds;
}
export function frameSample(frame,fps,sampleRate=48000){
  const {numerator,denominator}=clockRate(fps);
  return Math.round(frame*denominator*sampleRate/numerator);
}
export function timecodeAt(frame,fps,drop=true){
  const nominal=Math.round(fps),skip=drop&&[30,60].includes(nominal)&&!Number.isInteger(fps)?nominal/15:0;
  if(skip){
    const minute=nominal*60-skip,ten=minute*10+skip;
    frame+=skip*(9*Math.floor(frame/ten)+Math.max(0,Math.floor((frame%ten-skip)/minute)));
  }
  const pad=v=>String(v).padStart(2,'0');
  const s=Math.floor(frame/nominal);
  return [pad(Math.floor(s/3600)),pad(Math.floor(s/60)%60),pad(s%60)].join(':')+(skip?';':':')+pad(frame%nominal);
}
export function parseTimecode(value,fps){
  const match=/^(\d{1,3}):(\d{2}):(\d{2})([:;])(\d{2})$/.exec(value);
  if(!match)return null;
  const [h,m,s,f]=[1,2,3,5].map(i=>Number(match[i])),nominal=Math.round(fps),min=h*60+m;
  const skip=match[4]===';'&&[30,60].includes(nominal)&&!Number.isInteger(fps)?nominal/15:0;
  if((match[4]===';'&&!skip)||m>=60||s>=60||f>=nominal||skip&&min%10&&s===0&&f<skip)return null;
  return (min*60+s)*nominal+f-skip*(min-Math.floor(min/10));
}
