import test from 'node:test';
import assert from 'node:assert/strict';
await import('../js/search.js');
const {findMusic,searchMusics}=globalThis.BardoSearch;

const songs=[
  {id:'1',title:'Manhã de Paz',originalArtist:'Ana',tags:['louvor'],genres:[],sections:[{title:'Verso',lines:[{text:'Quando chega a manhã'},{text:'A cidade volta a cantar'}]}]},
  {id:'2',title:'Canção da Noite',originalArtist:'Beto',tags:[],genres:[],sections:[{title:'Refrão',lines:[{text:'O céu se abre sobre nós'}]}]}
];

test('busca encontra fragmentos de letra sem depender de acentos ou maiúsculas',()=>{
  const result=findMusic(songs[0],'CHEGA A MANHA');
  assert.equal(result.matchType,'letra');
  assert.match(result.excerpt,/Quando chega a manhã/);
  assert.deepEqual(searchMusics(songs,'cidade cantar').map(result=>result.music.id),['1']);
});

test('busca prioriza título e aceita artista e tags',()=>{
  assert.deepEqual(searchMusics(songs,'can').map(result=>result.music.id),['2','1']);
  assert.equal(findMusic(songs[0],'ana').matchType,'dados');
  assert.equal(findMusic(songs[0],'louvor').matchType,'dados');
  assert.equal(findMusic(songs[1],'cidade'),null);
});
