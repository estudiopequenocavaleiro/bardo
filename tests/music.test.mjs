import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/music.js';
const { parseCifra, transposeChord, shiftKey, targetKeyShift, remapChords } = globalThis.CifrasMusic;

test('transposição preserva sufixos e baixo invertido', () => {
  assert.equal(transposeChord('C/E',2,'D'),'D/F#');
  assert.equal(transposeChord('F#m7',2,'D'),'G#m7');
  assert.equal(transposeChord('Bbmaj7',2,'C'),'Cmaj7');
  assert.equal(transposeChord('G7(9)',2,'A'),'A7(9)');
  for (const symbol of ['C/E','F#m7','Bbmaj7','G7(9)']) assert.equal(transposeChord(symbol,0,''),symbol);
  assert.equal(shiftKey('C',2),'D');
});
test('tom escolhido na playlist volta ao mesmo destino ao reabrir',()=>{
  assert.equal(targetKeyShift('C','D'),2);
  assert.equal(shiftKey('C',targetKeyShift('C','D')),'D');
  assert.equal(targetKeyShift('G','D'),7);
  assert.equal(shiftKey('G',targetKeyShift('G','D')),'D');
  assert.equal(targetKeyShift('Am',null),0);
});
test('importação cria seções, versos e acordes', () => {
  const result=parseCifra('[Primeira Parte]\nC           Am\nQuando chega a noite\n\n[Refrão]\nG7(9)\nVamos seguir');
  assert.equal(result.sections.length,2);
  assert.equal(result.sections[0].lines[0].chords.length,2);
  assert.equal(result.sections[1].lines[0].text,'Vamos seguir');
});
test('introdução com acordes na linha do cabeçalho', () => {
  const result=parseCifra('[Intro] F C Am\nDm G\n[Primeira Parte]\nC\nVamos seguir');
  assert.equal(result.sections[0].title,'Intro');
  assert.deepEqual(result.sections[0].lines.flatMap(line=>line.chords.map(chord=>chord.symbol)),['F','C','Am','Dm','G']);
  assert.equal(result.sections[1].lines[0].chords[0].symbol,'C');
  assert.equal(shiftKey('F#m',0),'F#m');
});
test('edição de texto não apaga acordes', () => {
  const chord={id:'a',offset:6,symbol:'C'};
  assert.deepEqual(remapChords('Olá mundo','Olá grande mundo',[chord]).chords[0].symbol,'C');
});
