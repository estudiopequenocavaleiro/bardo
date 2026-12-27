import test from 'node:test';
import assert from 'node:assert/strict';
import '../js/music.js';
const { parseCifra, transposeChord, shiftKey, targetKeyShift, remapChords, syllableOffsets, nextRepeatPair, validRepeatRange, repeatRanges } = globalThis.CifrasMusic;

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
test('2X depois do cabeçalho repete a seção inteira', () => {
  const result=parseCifra('[Refrão] 2X\nC       G\nPrimeiro verso\nAm\nSegundo verso\n[Final] F C');
  assert.equal(result.sections[0].title,'Refrão');
  assert.equal(result.sections[0].repeatCount,2);
  assert.equal(result.sections[0].lines.length,2);
  assert.equal(result.sections[1].repeatCount,undefined);
  assert.deepEqual(result.sections[1].lines[0].chords.map(chord=>chord.symbol),['F','C']);
});
test('dois pares de versos podem repetir sem se sobrepor',()=>{
  const section={lines:['a','b','c','d'].map(id=>({id})),repeatRanges:[]};
  const first=nextRepeatPair(section);section.repeatRanges.push(first);
  assert.deepEqual([first.fromLineId,first.toLineId],['a','b']);
  const second=nextRepeatPair(section);section.repeatRanges.push(second);
  assert.deepEqual([second.fromLineId,second.toLineId],['c','d']);
  assert.equal(nextRepeatPair(section),null);
  assert.equal(validRepeatRange(section,{fromLineId:'b',toLineId:'c',count:2},1),false);
  assert.equal(repeatRanges({repeatRange:first})[0],first);
});
test('acordes entre parênteses e marca de riff continuam alinhados', () => {
  const result=parseCifra('[Parte]\nE/G#   A   (D E )\nVerso de teste\nB9 (Riff)\nOutro verso');
  assert.deepEqual(result.sections[0].lines[0].chords.map(chord=>chord.symbol),['E/G#','A','D','E']);
  assert.deepEqual(result.sections[0].lines[1].chords.map(chord=>chord.symbol),['B9']);
  assert.deepEqual(result.warnings,[]);
});
test('edição de texto não apaga acordes', () => {
  const chord={id:'a',offset:6,symbol:'C'};
  assert.deepEqual(remapChords('Olá mundo','Olá grande mundo',[chord]).chords[0].symbol,'C');
});
test('espaços vazios do verso oferecem pontos para acordes livres', () => {
  assert.ok(syllableOffsets('A    B').includes(3));
  assert.ok(syllableOffsets('Verso    ').includes(9));
  const result=parseCifra('[Parte]\n      C\nAbre    caminho');
  assert.equal(result.sections[0].lines[0].chords[0].offset,6);
  const outside=parseCifra('[Parte]\nC       G       A\nUma frase');
  const line=outside.sections[0].lines[0];
  assert.deepEqual(line.chords.map(chord=>chord.symbol),['C','G','A']);
  assert.equal(new Set(line.chords.map(chord=>chord.offset)).size,3);
  assert.ok(line.chords[2].offset>'Uma frase'.length);
  assert.ok(line.text.endsWith(' '));
});
