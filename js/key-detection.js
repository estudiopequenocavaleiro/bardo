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
  function frameChroma(spectrum,sampleRate,fftSize,info={}){
    const chroma=Array(12).fill(0);
    const binHz=sampleRate/fftSize;
    const low=Math.max(0,Math.floor(70/binHz)),high=Math.min(spectrum.length-2,Math.floor(1400/binHz));
    const peaks=[];
    let strongest=-Infinity;
    for(let bin=low;bin<=high;bin++)strongest=Math.max(strongest,spectrum[bin]);
    if(!Number.isFinite(strongest)||strongest<-75)return null;
    for(let bin=low+1;bin<high;bin++){
      const db=spectrum[bin];
      if(db<strongest-28||db<=spectrum[bin-1]||db<spectrum[bin+1])continue;
      const offset=(spectrum[bin-1]-spectrum[bin+1])/(2*(spectrum[bin-1]-2*db+spectrum[bin+1]));
      const frequency=(bin+(Number.isFinite(offset)?Math.max(-.5,Math.min(.5,offset)):0))*binHz;
      const midi=69+12*Math.log2(frequency/440);
      if(Math.abs(midi-Math.round(midi))>.38)continue;
      const pitch=((Math.round(midi)%12)+12)%12;
      const amplitude=Math.pow(10,(db-strongest)/20);
      // Reduce overtones of lower peaks without discarding doubled strings.
      const harmonic=peaks.some(p=>{
        const ratio=frequency/p.frequency;
        return p.amplitude>=amplitude*.6 && ratio>1.9 && ratio<6.1 && Math.abs(ratio-Math.round(ratio))<.014*ratio;
      });
      if(!harmonic){
        peaks.push({frequency,amplitude});
        if(info.bass==null&&amplitude>.22&&frequency<260)info.bass=pitch;
      }
      chroma[pitch]+=amplitude*(harmonic ? .25 : 1)/Math.sqrt(frequency/110);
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
    const start=samples.length-size*2;
    for(let i=0;i<size;i++){const value=samples[start+i*2];values[i]=value;power+=value*value;}
    const rms=Math.sqrt(power/size);
    if(rms<.003)return null;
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

  function identifyChord(frame,bass){
    let best=null;
    for(let root=0;root<12;root++){
      for(const third of [3,4]){
        const notes=[root,(root+third)%12,(root+7)%12];
        const levels=notes.map(i=>frame[i]);
        if(Math.min(...levels)<.075)continue;
        const seventh=third===4 && frame[(root+10)%12]>=.095;
        const fit=levels.reduce((s,x)=>s+x,0)+(seventh?frame[(root+10)%12]:0);
        if(fit<.69)continue;
        const score=fit+(bass===root ? .07 : 0);
        if(!best||score>best.score)best={root,minor:third===3,seventh,score};
      }
    }
    return best;
  }

  const empty=()=>Array(12).fill(0);
  function createAnalysis(){
    return {chroma:empty(),frames:0,bass:empty(),endings:empty(),resolutions:empty(),chords:new Map(),elapsed:0,
      noise:.001,votes:[],confirmed:null,lastVote:0,mass:0};
  }

  // Learn the room level from unpitched input, even if singing starts immediately.
  function analyzeAudio(data,waveform,spectrum,rate){
    const recent=waveform.subarray(-4096);
    let energy=0;
    for(const sample of recent)energy+=sample*sample;
    const rms=Math.sqrt(energy/recent.length);
    const pitch=detectPitch(recent,rate);
    const info={};
    const frame=frameChroma(spectrum,rate,spectrum.length*2,info);
    const chord=frame&&identifyChord(frame,info.bass);
    const peak=frame?Math.max(...frame):0;
    if(!pitch&&!chord&&peak<.48){
      data.noise+=(Math.min(.035,rms)-data.noise)*(rms<data.noise ? .3 : .12);
    }
    const floor=Math.max(.003,2*data.noise);
    if(rms<floor){
      addFrame(data,null);
      return null;
    }
    // A clean fundamental takes precedence over weak spectral overtones.
    const voice=(pitch?.clarity??0)/100;
    const harmony=chord?Math.min(1,chord.score):0;
    const signal=Math.min(1,.65+.2*(rms/floor-1));
    if(voice>=.85 && (!chord||voice>harmony+.12)){
      const single=empty();
      single[pitch.pitch]=1;
      addFrame(data,single,null,signal*voice);
    }else{
      addFrame(data,frame,info.bass,signal*Math.max(harmony,peak));
    }
    return pitch;
  }

  // Only confirmed changes count as transitions. A new recording never
  // creates a cadence with the last chord of the preceding recording.
  function addFrame(data,frame,bass=null,quality=1){
    if(!frame||quality<.65){
      data.pending=null;
      data.quiet=(data.quiet||0)+1;
      if(data.quiet===3){
        if(data.lastRoot!=null)data.endings[data.lastRoot]++;
        data.lastRoot=null;
        data.previous=null;
      }
      return;
    }
    data.quiet=0;
    const chord=identifyChord(frame,bass);
    const root=chord?.root??frame.indexOf(Math.max(...frame));
    const id=chord?root+(chord.minor?'m':chord.seventh?'7':'M'):'n'+root;
    if(data.pending!==id){data.pending=id;return;}
    data.frames++;
    const decay=.993,weight=quality**2;
    data.mass=data.mass*decay+weight;
    frame.forEach((v,i)=>data.chroma[i]=data.chroma[i]*decay+v*weight);
    for(const values of [data.bass,data.endings,data.resolutions]){
      for(let i=0;i<12;i++)values[i]*=decay;
    }
    for(const entry of data.chords.values())entry.count*=decay;
    data.lastRoot=root;
    if(!chord){data.previous=null;return;}
    if(bass!=null)data.bass[bass]+=weight;
    if(!data.chords.has(id))data.chords.set(id,{...chord,count:0});
    data.chords.get(id).count+=weight;
    const prev=data.previous;
    if(prev&&!prev.minor&&prev.root===(root+7)%12)data.resolutions[root]+=weight*(prev.seventh?2:1);
    data.previous=chord;
  }

  function correlation(a,b){
    let xy=0,xx=0,yy=0;
    for(let i=0;i<12;i++){
      const x=a[i]-1/12,y=b[i]-1/12;
      xy+=x*y;xx+=x*x;yy+=y*y;
    }
    return xx&&yy?xy/Math.sqrt(xx*yy):0;
  }

  function estimateKey(chroma,validFrames=0,data=null){
    const weights=normalize(chroma);
    const active=weights.filter(value=>value>=.055).length;
    if(validFrames<30||active<4||Math.max(...weights)-Math.min(...weights)<.085)return [];
    const candidates=[];
    for(const [mode,profile] of [['major',MAJOR],['minor',MINOR]]){
      for(let root=0;root<12;root++){
        const rotated=normalize(profile.map((_,pitch)=>profile[(pitch-root+12)%12]));
        const similarity=correlation(weights,rotated);
        const scale=mode==='major'?MAJOR_SCALE:MINOR_SCALE;
        const scaleFit=scale.reduce((sum,step)=>sum+weights[(root+step)%12],0);
        const degree=n=>weights[(root+n)%12];
        const third=(degree(4)-degree(3))*(mode==='major'?1:-1);
        const profileFit=Math.max(0,Math.min(1,similarity+.4*third+.18*degree(7)));
        // Count distinct scale tones too, so a short C# can distinguish D from G.
        const present=weights.map(w=>Math.min(1,w/.05));
        const coverage=scale.reduce((s,n)=>s+present[(root+n)%12],0)/present.reduce((a,b)=>a+b,0);
        let score=25*(.65*scaleFit+.35*coverage)+15*profileFit,total=40;
        if(data){
          let matches=0,count=0;
          for(const chord of data.chords.values()){
            const degree=(chord.root-root+12)%12;
            const dominant=degree===7&&!chord.minor;
            const fits=[0,chord.minor?3:4,7].every(n=>scale.includes((degree+n)%12));
            if(dominant||(fits&&!chord.seventh))matches+=chord.count;
            count+=chord.count;
          }
          if(count){
            const weight=20*Math.min(1,count/data.mass*2);
            score+=weight*matches/count;total+=weight;
          }
          for(const [values,limit] of [[data.resolutions,25],[data.endings,10],[data.bass,5]]){
            const sum=values.reduce((a,b)=>a+b,0);
            if(!sum)continue;
            const weight=limit*Math.min(1,sum/3);
            score+=weight*values[root]/Math.max(...values);total+=weight;
          }
        }
        const compatibility=Math.round(100*score/total);
        const importance=[1,.4,.7,.6,.85,.45,.35];
        const support=scale.reduce((s,n,i)=>s+importance[i]*Math.min(1,degree(n)/.055),0)/4.35;
        candidates.push({key:NAMES[root]+(mode==='minor'?'m':''),compatibility,similarity,support,
          diversity:scale.filter(n=>degree(n)>=.05).length});
      }
    }
    return candidates.sort((a,b)=>b.compatibility-a.compatibility).slice(0,3);
  }

  function liveEstimate(data){
    const results=estimateKey(data.chroma,data.frames,data);
    if(!results.length)return {results};
    const votes=data.votes;
    // A redraw, silence or pressing Stop must not cast another vote.
    if(data.frames-data.lastVote>=4){
      data.lastVote=data.frames;
      votes.push(results[0].key);
      if(votes.length>12)votes.shift();
    }
    const count=key=>votes.filter(v=>v===key).length;
    const leader=results[0];
    if(count(leader.key)>=7)data.confirmed=leader.key;
    if(data.confirmed&&count(data.confirmed)<4)data.confirmed=null;
    // Smooth close calls while keeping the visible percentages in rank order.
    for(const candidate of results){
      const stability=count(candidate.key)/12;
      const bonus=candidate.key===data.confirmed?2:0;
      candidate.compatibility=Math.min(100,Math.round(candidate.compatibility+4*stability+bonus));
    }
    results.sort((a,b)=>b.compatibility-a.compatibility);
    const best=results[0],gap=Math.max(0,best.compatibility-results[1].compatibility);
    const clamp=x=>Math.max(0,Math.min(1,x));
    const strength=.25*clamp((best.similarity-.3)/.65)+.18*clamp(gap/20)
      +.12*clamp((best.diversity-2)/5)+.20*best.support
      +.20*count(best.key)/12+.05*clamp(data.frames/100);
    const confidence=gap<4||strength<.48?'baixa':
      strength>=.75&&gap>=9&&count(best.key)>=7?'alta':'moderada';
    return {results,confidence};
  }

  globalThis.BardoKeyDetection={frameChroma,detectPitch,estimateKey,createAnalysis,addFrame,identifyChord,analyzeAudio,liveEstimate,noteNames:NAMES};
})();
