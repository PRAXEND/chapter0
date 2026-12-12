// Fixed local destinations shared by tool description, durable jobs and WebView.
// A model supplies a reason, never a selector, local filename, command or URL.
export const panels=Object.freeze({
  record:'打开录音室',local:'选择本地素材',reuse:'从其他工程选择素材',sequence:'选择子序列',
  relink:'重新链接原片',lut:'导入 LUT',voice:'设置音色',music:'设置配乐',
  settings:'工程设置',style:'查看风格',versions:'查看历史版本',delivery:'查看交付'
});
export function panelMessage(panel,reason){
  if(typeof panel!=='string'||!Object.hasOwn(panels,panel))throw Error('工作台没有此面板。');
  if(typeof reason!=='string'||!reason.trim()||reason.length>180)throw Error('请简短说明需要哪项本机操作。');
  return {type:'studio-panel',panel,message:reason.trim()};
}
