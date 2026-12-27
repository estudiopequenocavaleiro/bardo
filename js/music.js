(function () {
const KEY_NAMES = ['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'];
const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const FLAT = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const NOTE_INDEX = { C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11 };
const CHORD = /^([A-G](?:#|b)?)(.*?)(?:\/([A-G](?:#|b)?))?$/;
const VALID_SUFFIX = /^(?:m(?!aj)|maj|M|dim|°|aug|\+|sus|add|[0-9]|\(|\)|#|b|\/|\-|\+|Δ|ø)*$/i;

const makeId = () => crypto.randomUUID?.() || 'id-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const now = () => new Date().toISOString();
function newMusic() {
  const time = now();
  return { id: makeId(), title: '', originalArtist: '', originalKey: '', genres: [], tags: [], bpm: null, favorite: false, singerKeys: [], createdAt: time, updatedAt: time, sections: [{ id: makeId(), title: 'Primeira Parte', lines: [{ id: makeId(), text: '', chords: [] }] }] };
}
function keyIndex(key) { if (!key) return null; const minor = key.endsWith('m'); return (NOTE_INDEX[minor ? key.slice(0,-1) : key] ?? null); }
function targetKeyShift(originalKey,preferredKey) { const original=keyIndex(originalKey),target=keyIndex(preferredKey);return original===null||target===null?0:(target-original+12)%12; }
function shiftKey(key, semitones) {
  const index = keyIndex(key); if (index === null) return '';
  if(semitones % 12 === 0)return key;
  const palette=key.includes('#')?SHARP:FLAT;
  return palette[(index + semitones % 12 + 12) % 12] + (key.endsWith('m') ? 'm' : '');
}
function transposeChord(symbol, semitones, targetKey = '') {
  if (semitones % 12 === 0) return symbol;
  const match = symbol.trim().match(CHORD);
  if (!match || !VALID_SUFFIX.test(match[2])) return symbol;
  const palette = /b/.test(targetKey) || ['F','Bb','Eb','Ab','Db','Gb'].includes(targetKey.replace(/m$/,'')) ? FLAT : SHARP;
  const move = note => palette[(NOTE_INDEX[note] + semitones % 12 + 12) % 12];
  return move(match[1]) + match[2] + (match[3] ? '/' + move(match[3]) : '');
}
function harmonicChords(key) {
  const root = keyIndex(key); if (root === null) return [];
  const minor = key.endsWith('m');
  const palette=key.includes('#')?SHARP:FLAT;
  const degrees = minor ? [0,2,3,5,7,8,10] : [0,2,4,5,7,9,11];
  const qualities = minor ? ['m','dim','','m','m','',''] : ['','m','m','','','m','dim'];
  return degrees.map((step,i) => palette[(root+step)%12] + qualities[i]);
}

function isChordToken(token) { const match = token.match(CHORD); return Boolean(match && VALID_SUFFIX.test(match[2])); }
function chordToken(token) {
  if(/^\((?:riff|solo)\)$/i.test(token)||/^[()]+$/.test(token))return '';
  let value=token;
  while(value&&!isChordToken(value)&&(value.startsWith('(')||value.endsWith(')'))){
    if(value.startsWith('('))value=value.slice(1);
    else value=value.slice(0,-1);
  }
  return isChordToken(value)?value:null;
}
function detectChordLine(line, nextLine = '') {
  const tokens = [...line.matchAll(/\S+/g)];
  if (!tokens.length) return false;
  const parsed=tokens.map(match=>chordToken(match[0])),count=parsed.filter(Boolean).length;
  return count>0&&parsed.every(value=>value!==null)&&(tokens.length>1 || /[#bm0-9/()+°]/.test(tokens[0][0]) || (nextLine.trim() && /^[A-G](?:#|b)?$/.test(tokens[0][0])));
}
function makeLine(text, chordLine = '') {
  let tail=0;
  const chords = [...chordLine.matchAll(/\S+/g)].flatMap(match => {
    const symbol=chordToken(match[0]);if(!symbol)return [];
    let offset=Math.min(match.index,text.length);
    if(text.trim()&&match.index>=text.length){tail=Math.max(tail+3,Math.min(match.index-text.length,24));offset=text.length+tail;}
    return [{ id: makeId(), offset, symbol }];
  });
  if(text.trim()&&tail)text=text.padEnd(text.length+tail+1,' ');
  return { id: makeId(), text, chords };
}
function parseCifra(source) {
  const lines = source.replace(/\r\n?/g,'\n').split('\n');
  const sections = [];
  const warnings = [];
  let section = { id: makeId(), title: 'Sem seção', lines: [] };
  let pendingChord = '';
  for (let i=0;i<lines.length;i++) {
    const line = lines[i];
    const heading = line.trim().match(/^\[([^\]]+)\](?:\s*(.+))?$/);
    if (heading) {
      if (pendingChord) { section.lines.push(makeLine('',pendingChord)); pendingChord=''; }
      if (section.lines.length) sections.push(section);
      section = { id: makeId(), title: heading[1].trim(), lines: [] };
      let rest=heading[2]?.trim()||'';
      const repeat=rest.match(/^\(?([2-9]\d?)\s*[x×]\)?(?=\s|$)/i);
      if(repeat){section.repeatCount=Number(repeat[1]);rest=rest.slice(repeat[0].length).trim();}
      if(rest){
        if(detectChordLine(rest,lines[i+1]||''))pendingChord=rest;
        else section.lines.push(makeLine(rest));
      }
    } else if (detectChordLine(line,lines[i+1]||'')) {
      if (pendingChord) section.lines.push(makeLine('',pendingChord));
      pendingChord = line;
    } else if (line.trim() === '') {
      if (pendingChord) { section.lines.push(makeLine('',pendingChord)); pendingChord=''; }
      if (section.lines.length && section.lines.at(-1).text !== '') section.lines.push(makeLine(''));
    } else {
      if (/^\s*[A-G](?:#|b)?(?:m|\d|\/)[^\s]*\s{2,}/.test(line) && !pendingChord) warnings.push(`Linha ${i+1}: confira se é letra ou acordes.`);
      section.lines.push(makeLine(line,pendingChord)); pendingChord='';
    }
  }
  if (pendingChord) section.lines.push(makeLine('',pendingChord));
  if (section.lines.length) sections.push(section);
  return { sections: sections.length ? sections : [{ id: makeId(), title: 'Primeira Parte', lines: [makeLine('')] }], warnings };
}

// Keeps every original character. The heuristic only proposes clickable anchor offsets.
function syllableOffsets(text) {
  const offsets = new Set([0]);
  for (const word of text.matchAll(/[A-Za-zÀ-ÿ]+/g)) {
    offsets.add(word.index);
    const value = word[0];
    for (let i=1;i<value.length-1;i++) {
      if (/[aeiouáéíóúâêôãõàü]/i.test(value[i-1]) && /[^aeiouáéíóúâêôãõàü]/i.test(value[i]) && /[aeiouáéíóúâêôãõàü]/i.test(value[i+1])) offsets.add(word.index+i);
    }
  }
  for(const gap of text.matchAll(/ {2,}/g))for(let i=2;i<=gap[0].length;i+=2)offsets.add(gap.index+i);
  if(text.endsWith(' '))offsets.add(text.length);
  return [...offsets].filter(offset => offset <= text.length).sort((a,b)=>a-b);
}

function remapChords(oldText, newText, chords) {
  if (oldText === newText) return { chords, changed: false };
  let start=0; while (start < oldText.length && start < newText.length && oldText[start]===newText[start]) start++;
  let end=0; while (end < oldText.length-start && end < newText.length-start && oldText.at(-1-end)===newText.at(-1-end)) end++;
  const oldEnd=oldText.length-end, newEnd=newText.length-end, delta=newEnd-oldEnd;
  let changed=false;
  const moved=chords.map(chord => {
    if (chord.offset < start) return chord;
    if (chord.offset >= oldEnd) return { ...chord, offset: Math.max(0,chord.offset+delta) };
    changed=true;
    return { ...chord, offset: Math.min(start,newText.length) };
  });
  return { chords:moved, changed };
}
function repeatRanges(section){return section.repeatRanges|| (section.repeatRange?[section.repeatRange]:[]);}
function repeatBounds(section,range){return [section.lines.findIndex(line=>line.id===range.fromLineId),section.lines.findIndex(line=>line.id===range.toLineId)];}
function validRepeatRange(section,range,except=-1){
  const [from,to]=repeatBounds(section,range);
  if(from<0||to<=from)return false;
  return repeatRanges(section).every((other,index)=>{if(index===except)return true;const [start,end]=repeatBounds(section,other);return to<start||from>end;});
}
function nextRepeatPair(section){
  for(let index=0;index<section.lines.length-1;index++){
    const candidate={fromLineId:section.lines[index].id,toLineId:section.lines[index+1].id,count:2};
    if(validRepeatRange(section,candidate))return candidate;
  }
  return null;
}
globalThis.CifrasMusic = { KEY_NAMES, makeId, now, newMusic, keyIndex, targetKeyShift, shiftKey, transposeChord, harmonicChords, parseCifra, syllableOffsets, remapChords, repeatRanges, repeatBounds, validRepeatRange, nextRepeatPair };
})();
