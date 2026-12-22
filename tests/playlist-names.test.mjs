import test from 'node:test';
import assert from 'node:assert/strict';
await import('../js/playlist-names.js');
const {tidyName,nameTaken,availableName}=globalThis.BardoPlaylistNames;

test('nomes de playlists não se repetem apesar de acentos, espaços e maiúsculas',()=>{
  const playlists=[{id:'a',name:'Louvor da Manhã'},{id:'b',name:'Nova playlist'},{id:'c',name:'Nova playlist 2'}];
  assert.equal(nameTaken('  LOUVOR   DA MANHA ',playlists),true);
  assert.equal(nameTaken('Louvor da Manhã',playlists,'a'),false);
  assert.equal(availableName('Nova playlist',playlists),'Nova playlist 3');
  assert.equal(tidyName('  Ensaio   de   sábado  '),'Ensaio de sábado');
});

test('duplicação recebe outro nome quando já há uma cópia',()=>{
  const playlists=[{id:'a',name:'Culto'},{id:'b',name:'Culto (cópia)'}];
  assert.equal(availableName('Culto (cópia)',playlists),'Culto (cópia) 2');
});
