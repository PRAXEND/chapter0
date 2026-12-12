// The worklet emits mono PCM. Its output buffers stay silent to avoid feedback.
class PunchProcessor extends AudioWorkletProcessor {
  constructor(){
    super();
    this.block=new Int16Array(2048);
    this.index=0;this.peak=0;this.running=false;this.total=0;
    this.port.onmessage=({data})=>{
      if(data.type==='start'){this.limit=data.samples;this.running=true;}
      if(data.type==='stop')this.finish();
    };
  }
  send(){
    if(this.index)this.port.postMessage({samples:this.block.slice(0,this.index),peak:this.peak});
    this.peak=0;this.index=0;
  }
  finish(){
    if(this.done)return;
    this.running=false;this.send();this.done=true;this.port.postMessage({done:true});
  }
  process(inputs){
    if(this.running){
      const data=inputs[0]?.[0]||[];
      for(const sample of data){
        this.peak=Math.max(this.peak,Math.abs(sample));
        this.block[this.index++]=Math.round(Math.max(-1,Math.min(1,sample))*(sample<0?32768:32767));
        if(this.index===this.block.length)this.send();
        if(++this.total>=this.limit){this.finish();break;}
      }
    }
    return !this.done;
  }
}
registerProcessor('studio-punch',PunchProcessor);
