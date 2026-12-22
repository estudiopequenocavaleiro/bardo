(function () {
const tidyName = name => String(name || '').trim().replace(/\s+/g,' ');
const nameKey = name => tidyName(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
function nameTaken(name, playlists, exceptId=null) {
  const key=nameKey(name);
  return Boolean(key)&&playlists.some(playlist=>playlist.id!==exceptId&&nameKey(playlist.name)===key);
}
function availableName(base, playlists) {
  const clean=tidyName(base)||'Nova playlist';
  if(!nameTaken(clean,playlists))return clean;
  for(let number=2;;number++){
    const candidate=`${clean} ${number}`;
    if(!nameTaken(candidate,playlists))return candidate;
  }
}
globalThis.BardoPlaylistNames={tidyName,nameTaken,availableName};
})();
