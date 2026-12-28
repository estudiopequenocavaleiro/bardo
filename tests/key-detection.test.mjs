import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/key-detection.js';

const { frameChroma, detectPitch, estimateKey } = globalThis.BardoKeyDetection;
const {createAnalysis,addFrame,identifyChord}=globalThis.BardoKeyDetection;
const {analyzeAudio,liveEstimate}=globalThis.BardoKeyDetection;

test('a mesma escuta distingue voz, ruído ambiente e acordes',()=>{
  const data=createAnalysis();
  const spectrum=new Float32Array(8192).fill(-100);
  let seed=27;
  const noise=Float32Array.from({length:4096},()=>((seed=seed*16807%2147483647)/2147483647-.5)*.04);
  for(let i=0;i<16;i++)analyzeAudio(data,noise,spectrum,48000);
  assert.equal(data.frames,0);
  assert.ok(data.noise>.005);
  function capture(notes){
    spectrum.fill(-100);
    for(const hz of notes)spectrum[Math.round(hz*16384/48000)]=-22;
    const samples=noise.map((v,i)=>v+notes.reduce((s,hz)=>s+.12*Math.sin(2*Math.PI*hz*i/48000),0));
    for(let i=0;i<12;i++)analyzeAudio(data,samples,spectrum,48000);
  }
  capture([440]);
  assert.ok(data.chroma[9]>8);
  capture([110,164.81,196,277.18,329.63]);
  capture([146.83,220,293.66,369.99]);
  assert.ok(data.resolutions[2]>0);
  assert.equal(liveEstimate(data).results[0].key,'D');
});

test('votos dependem de novas amostras e a influência das antigas diminui',()=>{
  const data=createAnalysis();
  for(let i=0;i<12;i++){
    for(const notes of [[9,1,4,7],[2,6,9]]){
      for(let j=0;j<7;j++)addFrame(data,chordFrame(notes),notes[0]);
      liveEstimate(data);
    }
  }
  assert.equal(data.confirmed,'D');
  const votes=[...data.votes],before=data.chroma[1];
  for(let i=0;i<15;i++){
    addFrame(data,null);
    liveEstimate(data);
  }
  assert.deepEqual(data.votes,votes);
  for(let i=0;i<30;i++)addFrame(data,chordFrame([7,11,2]),7);
  assert.ok(data.chroma[1]<before);
  const {results}=liveEstimate(data);
  assert.equal(results[0].key,'D');
  assert.equal(data.confirmed,'D');
});

function chordFrame(notes){
  return Array.from({length:12},(_,i)=>notes.includes(i)?1/notes.length:0);
}
test('a ordem dos mesmos acordes diferencia resoluções em Ré e Sol',()=>{
  const D=[2,6,9],G=[7,11,2],A=[9,1,4];
  function analyze(sequence){
    const data=createAnalysis();
    for(const notes of sequence){
      for(let i=0;i<15;i++)addFrame(data,chordFrame(notes),notes[0]);
    }
    return estimateKey(data.chroma,data.frames,data);
  }
  // A maior contém C#. A passagem D → G deve favorecer G sem forçar a troca.
  const first=analyze([G,A,D]),second=analyze([D,G,A]);
  assert.equal(first[0].key,'D');
  assert.ok(first[0].compatibility>second.find(r=>r.key==='D').compatibility);
  assert.equal(analyze([[2,6,9,0],G,D])[0].key,'G');
});

test('acordes do violão com harmônicos e pausas entre frases',()=>{
  const data=createAnalysis();
  for(const frequencies of [[110,164.81,196,277.18,329.63],[146.83,220,293.66,369.99]]){
    const spectrum=new Float32Array(8192).fill(-110);
    for(const hz of frequencies){
      for(const n of [1,2,3])spectrum[Math.round(hz*n/48000*16384)]=n===1?-20:-32;
    }
    const info={};
    const frame=frameChroma(spectrum,48000,16384,info);
    const chord=identifyChord(frame,info.bass);
    assert.equal(chord.root,frequencies[0]===110?9:2);
    assert.equal(chord.seventh,frequencies[0]===110);
    for(let i=0;i<20;i++)addFrame(data,frame,info.bass);
  }
  for(let i=0;i<10;i++)addFrame(data,null);
  assert.equal(data.endings[2],1);
  assert.ok(data.resolutions[2]>1&&data.resolutions[2]<2);
  assert.equal(estimateKey(data.chroma,data.frames,data)[0].key,'D');
});

test('sustained voice pitch reports note, frequency and tuning offset',()=>{
  const sampleRate=44100;
  const sine=frequency=>Float32Array.from({length:8192},(_,i)=>.25*Math.sin(2*Math.PI*frequency*i/sampleRate));
  const a=detectPitch(sine(440),sampleRate);
  assert.equal(a.pitch,9);
  assert.ok(Math.abs(a.frequency-440)<2);
  assert.ok(Math.abs(a.cents)<5);
  const low=detectPitch(sine(428),sampleRate);
  assert.equal(low.pitch,9);
  assert.ok(low.cents<0);
  assert.equal(detectPitch(new Float32Array(8192),sampleRate),null);
});

test('FFT peaks contribute their corresponding pitch classes',()=>{
  const spectrum=new Float32Array(4096).fill(-100);
  spectrum[440]=-20; // A4 at one hertz per bin
  spectrum[523]=-26; // C5
  const chroma=frameChroma(spectrum,8192,8192);
  assert.ok(chroma[9]>chroma[0]);
  assert.ok(chroma[0]>0);
  assert.equal(chroma.reduce((sum,value)=>sum+value,0),1);
  assert.equal(frameChroma(new Float32Array(4096).fill(-100),8192,8192),null);
});

test('key estimate needs enough musical evidence and ranks matching modes',()=>{
  const major=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
  const minor=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  assert.deepEqual(estimateKey(major,29),[]);
  assert.deepEqual(estimateKey([1,0,0,0,0,0,0,0,0,0,0,0],50),[]);
  assert.deepEqual(estimateKey(Array(12).fill(1),50),[]);
  assert.equal(estimateKey(major,50)[0].key,'C');
  assert.equal(estimateKey(minor,50)[0].key,'Cm');
  assert.equal(estimateKey([3,0,1,0,2,1,0,3,0,1,0,2],50)[0].key,'C');
});
