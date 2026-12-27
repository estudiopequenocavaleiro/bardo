(function () {
  const NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  const MAJOR = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
  const MINOR = [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  const MAJOR_SCALE = [0,2,4,5,7,9,11];
  const MINOR_SCALE = [0,2,3,5,7,8,10];
  const normalize = values => {
    const total=values.reduce((sum,value)=>sum+value,0);
    return total?values.map(value=>value/total):values.map(()=>0);
  };

  // Convert prominent FFT peaks to pitch classes. Each frame contributes the
  // same total weight, so a loud moment cannot dominate the whole sample.
  function frameChroma(spectrum,sampleRate,fftSize){
    const chroma=Array(12).fill(0);
    const binHz=sampleRate/fftSize;
    const low=Math.ceil(85/binHz),high=Math.min(spectrum.length-2,Math.floor(1400/binHz));
    let strongest=-Infinity;
    for(let bin=low;bin<=high;bin++)strongest=Math.max(strongest,spectrum[bin]);
    if(!Number.isFinite(strongest)||strongest<-75)return null;
    for(let bin=low+1;bin<high;bin++){
      const db=spectrum[bin];
      if(db<strongest-28||db<spectrum[bin-1]||db<spectrum[bin+1])continue;
      const offset=(spectrum[bin-1]-spectrum[bin+1])/(2*(spectrum[bin-1]-2*db+spectrum[bin+1]));
      const frequency=(bin+(Number.isFinite(offset)?Math.max(-.5,Math.min(.5,offset)):0))*binHz;
      const midi=69+12*Math.log2(frequency/440);
      if(Math.abs(midi-Math.round(midi))>.38)continue;
      const pitch=((Math.round(midi)%12)+12)%12;
      chroma[pitch]+=Math.pow(10,(db-strongest)/20)/Math.sqrt(frequency/110);
    }
    return chroma.reduce((sum,value)=>sum+value,0)>0?normalize(chroma):null;
  }

  // YIN-style difference function for a single sung or played note. Downsample
  // once to keep the live microphone loop inexpensive on phones.
  function detectPitch(samples,sampleRate){
    const size=Math.min(2048,Math.floor(samples.length/2));
    if(size<1024)return null;
    const values=new Float32Array(size);
    let power=0;
    for(let i=0;i<size;i++){const value=samples[i*2];values[i]=value;power+=value*value;}
    const rms=Math.sqrt(power/size);
    if(rms<.008)return null;
    const rate=sampleRate/2;
    const minLag=Math.max(2,Math.floor(rate/1000));
    const maxLag=Math.min(Math.floor(rate/75),Math.floor(size/2));
    const differences=new Float32Array(maxLag+1);
    let cumulative=0,bestLag=0,bestScore=1,belowThreshold=false;
    for(let lag=1;lag<=maxLag;lag++){
      let difference=0;
      for(let i=0;i<size-maxLag;i++){
        const delta=values[i]-values[i+lag];difference+=delta*delta;
      }
      cumulative+=difference;
      const score=cumulative?difference*lag/cumulative:1;
      differences[lag]=score;
      if(lag<minLag)continue;
      if(score<bestScore){bestScore=score;bestLag=lag;}
      if(score<.14)belowThreshold=true;
      if(belowThreshold&&score>=differences[lag-1]){bestLag=lag-1;bestScore=differences[bestLag];break;}
    }
    if(bestScore>.2||!bestLag)return null;
    const left=differences[bestLag-1],middle=differences[bestLag],right=differences[bestLag+1];
    const curve=left-2*middle+right;
    const offset=curve?Math.max(-.5,Math.min(.5,(left-right)/(2*curve))):0;
    const frequency=rate/(bestLag+offset);
    const exactMidi=69+12*Math.log2(frequency/440);
    const midi=Math.round(exactMidi);
    return {frequency,midi,pitch:((midi%12)+12)%12,cents:Math.round((exactMidi-midi)*100),clarity:Math.round((1-bestScore)*100),rms};
  }

  function estimateKey(chroma,validFrames=0){
    const weights=normalize(chroma);
    const active=weights.filter(value=>value>=.055).length;
    if(validFrames<30||active<4||Math.max(...weights)-Math.min(...weights)<.085)return [];
    const candidates=[];
    for(const [mode,profile] of [['major',MAJOR],['minor',MINOR]]){
      for(let root=0;root<12;root++){
        const rotated=normalize(profile.map((_,pitch)=>profile[(pitch-root+12)%12]));
        const distance=weights.reduce((sum,value,pitch)=>sum+Math.abs(value-rotated[pitch]),0);
        const scale=mode==='major'?MAJOR_SCALE:MINOR_SCALE;
        const scaleFit=scale.reduce((sum,step)=>sum+weights[(root+step)%12],0);
        const profileFit=Math.max(0,1-distance/1.3);
        const compatibility=Math.max(0,Math.min(100,Math.round(100*(.55*scaleFit+.45*profileFit))));
        candidates.push({key:NAMES[root]+(mode==='minor'?'m':''),compatibility});
      }
    }
    return candidates.sort((a,b)=>b.compatibility-a.compatibility).slice(0,3);
  }

  globalThis.BardoKeyDetection={frameChroma,detectPitch,estimateKey,noteNames:NAMES};
})();
