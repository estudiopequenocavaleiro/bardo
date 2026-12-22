(function () {
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ').trim();
const lyrics = music => (music.sections || []).flatMap(section => (section.lines || []).map(line => ({section:section.title,text:line.text || ''}))).filter(line => line.text.trim());

function findMusic(music, query) {
  const phrase=normalize(query),lines=lyrics(music);
  if(!phrase)return {score:0,section:lines[0]?.section || '',excerpt:lines.slice(0,2).map(line=>line.text.trim()).join(' · '),matchType:''};
  const fields=[music.title,music.originalArtist,...(music.tags || []),...(music.genres || [])];
  const metadata=fields.map(normalize);
  const fullLyrics=normalize(lines.map(line=>line.text).join(' '));
  const words=phrase.split(' ').filter(Boolean);
  const metadataMatch=metadata.some(value=>value.includes(phrase));
  const lyricMatch=fullLyrics.includes(phrase);
  const allText=metadata.join(' ')+' '+fullLyrics;
  if(!metadataMatch&&!lyricMatch&&!words.every(word=>allText.includes(word)))return null;
  const lineIndex=lines.findIndex(line=>normalize(line.text).includes(phrase));
  const tokenIndex=lineIndex<0?lines.findIndex(line=>words.some(word=>normalize(line.text).includes(word))):lineIndex;
  const index=Math.max(0,tokenIndex);
  const excerpt=lines.slice(Math.max(0,index-1),Math.min(lines.length,index+2)).map(line=>line.text.trim()).join(' · ');
  const score=normalize(music.title).includes(phrase)?4:metadataMatch?3:lyricMatch?2:1;
  return {score,section:lines[index]?.section || '',excerpt,matchType:metadataMatch?'dados':'letra'};
}

function searchMusics(musics,query){
  return musics.map(music=>({music,match:findMusic(music,query)})).filter(result=>result.match).sort((a,b)=>b.match.score-a.match.score||a.music.title.localeCompare(b.music.title,'pt-BR'));
}
globalThis.BardoSearch={normalize,findMusic,searchMusics,lyrics};
})();
