import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/key-detection.js';

const { frameChroma, detectPitch, estimateKey } = globalThis.BardoKeyDetection;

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
