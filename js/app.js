(function () {
const { openDatabase, listMusics, saveMusic, removeMusic, listPlaylists, savePlaylist, removePlaylist, getSetting, setSetting, replaceData, mergeData } = globalThis.CifrasStorage;
const { KEY_NAMES, makeId, now, newMusic, keyIndex, targetKeyShift, shiftKey, transposeChord, harmonicChords, parseCifra, syllableOffsets, remapChords } = globalThis.CifrasMusic;
const { normalize, searchMusics, lyrics } = globalThis.BardoSearch;
const { moveItem } = globalThis.BardoOrder;
const { tidyName, nameTaken, availableName } = globalThis.BardoPlaylistNames;

const $ = id => document.getElementById(id);
const el = (tag, className = '', value = '') => { const node=document.createElement(tag); if(className) node.className=className; if(value) node.textContent=value; return node; };
const state = { musics: [], playlists:[], selectedPlaylistId:null, selectedSearchMusicId:null, activePlaylistId:null, playlistItemIndex:0, libraryOrder:[], draft: null, view:'library', previousView:'library', readerMode:'page', semitones:0, dirty:false, undo:[], redo:[], pages:[], page:0, fontSize:24, parsed:null, backup:null, settings:{theme:'dark'} };
const clone = value => structuredClone(value);
let pendingPlaylistPreferenceSave=Promise.resolve();
const normalizedShift=value=>((value%12)+12)%12;
function playlistShift(item,music){
  return targetKeyShift(music?.originalKey,item?.preferredKey);
}
function queuePlaylistPreferenceSave(playlist){
  playlist.updatedAt=now();
  const snapshot=clone(playlist);
  pendingPlaylistPreferenceSave=pendingPlaylistPreferenceSave.catch(()=>{}).then(()=>savePlaylist(snapshot));
  pendingPlaylistPreferenceSave.then(()=>status('Preferência da playlist salva'),error=>status('Erro ao salvar playlist: '+error.message,true));
}

function status(message, error=false) { $('saveStatus').textContent=message; $('saveStatus').style.color=error?'var(--danger)':''; }
function show(view) {
  if (state.view==='editor' && !['editor','reader'].includes(view) && state.dirty && !confirm('Descartar alterações não salvas?')) return false;
  if(view!==state.view){
    const hadLibrarySearch=Boolean($('search').value);
    $('search').value='';$('playlistMusicSearch').value='';state.selectedSearchMusicId=null;
    if(view==='playlists')state.selectedPlaylistId=null;
    if(hadLibrarySearch)renderLibrary();
  }
  const enteringReader=view==='reader'&&state.view!=='reader';
  state.view=view;
  if(enteringReader){$('readerMenuPanel').classList.add('hidden');$('readerMenuToggle').setAttribute('aria-expanded','false');$('readerMenuChevron').textContent='⌄';}
  document.body.dataset.view=view;
  for (const name of ['library','editor','reader','playlists','settings']) $(name+'View').classList.toggle('hidden',name!==view);
  $('viewTitle').textContent={library:'Biblioteca',editor:'Editar música',reader:'Modo leitura',playlists:'Playlists',settings:'Dados e ajustes'}[view];
  document.querySelectorAll('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.view===view));
  $('newMusic').classList.toggle('hidden',view==='reader');
  if(view==='library') renderLibrary();
  if(view==='playlists') renderPlaylists();
  if(view==='reader') renderReader();
  return true;
}
function markDirty() { state.dirty=true; status('Alterações não salvas'); }
function remember() { state.undo.push(clone(state.draft.sections)); if(state.undo.length>50) state.undo.shift(); state.redo=[]; markDirty(); }
function setTheme(theme) { state.settings.theme=theme; document.documentElement.dataset.theme=theme; $('themeSelect').value=theme; $('themeToggle').textContent=theme==='dark'?'☀':'☾'; }
function labelKey(key) { return key || 'Indefinido'; }

async function refresh() {
  await pendingPlaylistPreferenceSave.catch(()=>{});
  [state.musics,state.playlists]=await Promise.all([listMusics(),listPlaylists()]);
  const missing=state.playlists.filter(playlist=>!Number.isFinite(playlist.order)).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  let next=Math.max(-1,...state.playlists.filter(playlist=>Number.isFinite(playlist.order)).map(playlist=>playlist.order))+1;
  for(const playlist of missing){playlist.order=next++;await savePlaylist(playlist);}
  const named=[];
  for(const playlist of [...state.playlists].sort((a,b)=>a.order-b.order)){
    const unique=availableName(playlist.name,named);
    if(unique!==playlist.name){playlist.name=unique;await savePlaylist(playlist);}
    named.push(playlist);
  }
  renderLibrary();if(state.view==='playlists')renderPlaylists();
}
const nextPlaylistOrder=()=>Math.max(-1,...state.playlists.map(playlist=>Number.isFinite(playlist.order)?playlist.order:-1))+1;
function renderLibrary() {
  const query=$('search').value.trim();
  let results=searchMusics(state.musics,query).filter(({music})=>$('filter').value!=='favorites'||music.favorite);
  if($('sort').value==='updated')results.sort((a,b)=>b.music.updatedAt.localeCompare(a.music.updatedAt));
  else if($('sort').value==='title'||!query)results.sort((a,b)=>a.music.title.localeCompare(b.music.title,'pt-BR'));
  const items=results.map(result=>result.music),matches=new Map(results.map(result=>[result.music.id,result.match]));
  state.libraryOrder=items.map(music=>music.id);
  $('musicCount').textContent=`${items.length} ${items.length===1?'música':'músicas'}`;
  $('musicList').replaceChildren(); $('emptyLibrary').classList.toggle('hidden',state.musics.length>0);
  for(const music of items){
    const card=el('article','music-card');
    const read=el('button','music-open');read.type='button';read.setAttribute('aria-label',`Ler ${music.title}`);read.onclick=()=>editMusic(music.id,'reader');
    const top=el('div','card-top');top.append(el('span','',labelKey(music.originalKey)),el('span','',music.favorite?'★ Favorita':'♫ Música'));
    read.append(top,el('h3','',music.title),el('p','',music.originalArtist||'Artista não informado'));
    const tags=el('div','tags');for(const tag of [...music.genres,...music.tags].slice(0,3))tags.append(el('span','tag',tag));read.append(tags);
    const match=matches.get(music.id);
    if(query&&match?.excerpt)read.append(el('p','music-match',`${match.matchType==='letra'?'Trecho da letra':'Prévia'}: ${match.excerpt}`));
    const actions=el('div','music-card-actions');
    const readAction=el('button','music-read-button','👁 Ler cifra');readAction.type='button';readAction.setAttribute('aria-label',`Ler cifra de ${music.title}`);readAction.onclick=()=>editMusic(music.id,'reader');
    const edit=el('button','music-edit','✎ Editar');edit.type='button';edit.setAttribute('aria-label',`Editar ${music.title}`);edit.onclick=()=>editMusic(music.id,'editor');
    actions.append(readAction,edit);card.append(read,actions);$('musicList').append(card);
  }
  if(state.musics.length && !items.length) $('musicList').append(el('p','helper','Nenhuma música corresponde à busca.'));
}
const selectedPlaylist=()=>state.playlists.find(item=>item.id===state.selectedPlaylistId);
const activePlaylist=()=>state.playlists.find(item=>item.id===state.activePlaylistId);
const readerReturnView=()=>activePlaylist()?'playlists':state.previousView==='editor'?'editor':'library';
function renderPlaylistMusicSearch(){
  const query=$('playlistMusicSearch').value.trim(),results=searchMusics(state.musics,query),container=$('playlistSearchResults');container.replaceChildren();
  $('playlistSearchCount').textContent=state.musics.length?`${results.length} ${results.length===1?'música encontrada':'músicas encontradas'}${results.length>12?' · refine a busca para ver mais':''}`:'A Biblioteca está vazia. Adicione músicas primeiro.';
  for(const {music,match} of results.slice(0,12)){
    const button=el('button','playlist-search-result'+(music.id===state.selectedSearchMusicId?' active':''));button.type='button';
    button.append(el('strong','',music.title),el('small','',music.originalArtist||'Artista não informado'));
    if(match.excerpt)button.append(el('span','playlist-result-excerpt',match.excerpt));
    button.onclick=()=>{state.selectedSearchMusicId=state.selectedSearchMusicId===music.id?null:music.id;renderPlaylistMusicSearch();if(state.selectedSearchMusicId)$('playlistMusicPreview').scrollIntoView({behavior:'smooth',block:'nearest'});};container.append(button);
  }
  renderPlaylistMusicPreview(results);
}
function renderPlaylistMusicPreview(results){
  const container=$('playlistMusicPreview');container.replaceChildren();
  const result=results.find(({music})=>music.id===state.selectedSearchMusicId);
  container.classList.toggle('hidden',!result);if(!result)return;
  const {music,match}=result,playlist=selectedPlaylist(),alreadyAdded=playlist?.items.some(item=>item.musicId===music.id);
  container.append(el('span','eyebrow','PRÉVIA DA MÚSICA'),el('h4','',music.title),el('p','helper',`${music.originalArtist||'Artista não informado'} · Tom ${labelKey(music.originalKey)}`));
  const lines=lyrics(music),query=$('playlistMusicSearch').value.trim();
  let selected=lines.findIndex(line=>query&&normalize(line.text).includes(normalize(query)));
  if(selected<0&&query)selected=lines.findIndex(line=>normalize(query).split(' ').some(word=>normalize(line.text).includes(word)));
  const start=Math.max(0,selected-2),preview=lines.slice(start,start+8);
  if(preview.length){let section='';for(const line of preview){if(line.section!==section){section=line.section;container.append(el('strong','playlist-preview-section',section));}container.append(el('p','playlist-preview-line',line.text));}}
  else container.append(el('p','helper','Esta música ainda não tem versos.'));
  const add=el('button','primary',alreadyAdded?'Já está na playlist':'+ Adicionar à playlist');add.type='button';add.disabled=alreadyAdded;
  add.onclick=()=>{if(!playlist||!state.musics.some(entry=>entry.id===music.id)||playlist.items.some(item=>item.musicId===music.id))return;playlist.items.push({id:makeId(),musicId:music.id});persistPlaylist(playlist);};container.append(add);
}
function renderPlaylists(){
  const list=$('playlistList');list.replaceChildren();
  state.playlists.sort((a,b)=>Number.isFinite(a.order)&&Number.isFinite(b.order)?a.order-b.order:Number.isFinite(a.order)?-1:Number.isFinite(b.order)?1:a.name.localeCompare(b.name,'pt-BR'));
  $('playlistListCount').textContent=`${state.playlists.length} ${state.playlists.length===1?'playlist':'playlists'}`;
  $('playlistListEmpty').classList.toggle('hidden',state.playlists.length>0);
  for(const playlist of state.playlists){
    const button=el('button','playlist-choice'+(playlist.id===state.selectedPlaylistId?' active':''));
    button.type='button';button.dataset.dragId=playlist.id;button.setAttribute('aria-expanded',String(playlist.id===state.selectedPlaylistId));button.setAttribute('aria-controls','playlistDetail');button.title='Segure e arraste pela alça para mudar a ordem';button.append(el('strong','',playlist.name),el('small','',`${playlist.items.length} ${playlist.items.length===1?'música':'músicas'}`),el('span','drag-handle','⠿'));
    button.onclick=()=>{state.selectedPlaylistId=state.selectedPlaylistId===playlist.id?null:playlist.id;state.selectedSearchMusicId=null;renderPlaylists();if(matchMedia('(max-width: 850px)').matches&&state.selectedPlaylistId)$('playlistPicker').open=false;};list.append(button);
  }
  const playlist=selectedPlaylist();
  $('playlistPlaceholder').classList.toggle('hidden',!!playlist);$('playlistDetail').classList.toggle('hidden',!playlist);
  $('playlistPlaceholder').querySelector('h2').textContent=state.playlists.length?'Escolha uma playlist':'Monte seu repertório';
  $('playlistPlaceholder').querySelector('p').textContent=state.playlists.length?'Toque em uma playlist para ver as músicas. Toque novamente para fechar.':'Crie uma playlist e escolha músicas da Biblioteca.';
  if(!playlist)return;
  $('playlistNameInput').value=playlist.name;
  showPlaylistNameError('');
  $('playlistSummary').textContent=`${playlist.items.length} ${playlist.items.length===1?'música':'músicas'} na ordem de apresentação.`;
  $('readPlaylist').disabled=!playlist.items.length;
  renderPlaylistMusicSearch();
  const rows=$('playlistItems');rows.replaceChildren();$('playlistItemsEmpty').classList.toggle('hidden',playlist.items.length>0);
  playlist.items.forEach((item,index)=>{
    const music=state.musics.find(entry=>entry.id===item.musicId);
    const row=el('div','playlist-item');row.dataset.dragId=item.id;row.title='Segure e arraste para mudar a ordem';
    const info=el('div','playlist-item-info');info.append(el('span','playlist-number',String(index+1)),el('strong','',music?.title||'Música indisponível'),el('small','',music?.originalArtist||''),el('span','drag-handle','⠿ Segure para mover'));
    const tone=el('label','playlist-tone');tone.append(el('span','','Tom ao tocar'));
    const select=el('select');select.setAttribute('aria-label',`Tom de ${music?.title||'música'} nesta playlist`);
    const original=el('option','',`Original (${labelKey(music?.originalKey)})`);original.value='';select.append(original);
    if(music?.originalKey){for(let shift=1;shift<12;shift++){const option=el('option','',shiftKey(music.originalKey,shift));option.value=String(shift);select.append(option);}}
    const savedShift=playlistShift(item,music);
    select.value=item.preferredKey&&savedShift?String(savedShift):'';select.disabled=!music?.originalKey;
    select.onchange=()=>{
      item.preferredKey=select.value?shiftKey(music.originalKey,Number(select.value)):null;
      if(state.activePlaylistId===playlist.id&&playlist.items[state.playlistItemIndex]?.id===item.id&&state.draft?.id===music.id){state.semitones=playlistShift(item,music);updateKey();}
      persistPlaylist(playlist);
    };
    tone.append(select);
    const actions=el('div','playlist-item-actions');
    const up=el('button','','↑');up.type='button';up.disabled=index===0;up.setAttribute('aria-label',`Subir ${music?.title||'música'}`);up.onclick=()=>movePlaylistItem(index,-1);
    const down=el('button','','↓');down.type='button';down.disabled=index===playlist.items.length-1;down.setAttribute('aria-label',`Descer ${music?.title||'música'}`);down.onclick=()=>movePlaylistItem(index,1);
    const remove=el('button','danger','×');remove.type='button';remove.setAttribute('aria-label',`Remover ${music?.title||'música'} da playlist`);remove.onclick=()=>{playlist.items.splice(index,1);persistPlaylist(playlist);};
    actions.append(up,down,remove);row.append(info,tone,actions);rows.append(row);
  });
}
function showPlaylistNameError(message){$('playlistNameError').textContent=message;$('playlistNameInput').setAttribute('aria-invalid',String(Boolean(message)));}
async function persistPlaylist(playlist){
  playlist.updatedAt=now();
  try{await pendingPlaylistPreferenceSave.catch(()=>{});await savePlaylist(playlist);await refresh();status('Playlist salva neste navegador');}
  catch(error){status('Erro ao salvar playlist: '+error.message,true);await refresh();}
}
function movePlaylistItem(index,delta){
  const playlist=selectedPlaylist(),next=index+delta;if(!playlist||next<0||next>=playlist.items.length)return;
  reorderPlaylistItems(playlist.items[index].id,playlist.items[next].id,delta>0);
}
function reorderPlaylistItems(sourceId,targetId,after){
  const playlist=selectedPlaylist();if(!playlist)return;
  const current=state.activePlaylistId===playlist.id?playlist.items[state.playlistItemIndex]?.id:null;
  const reordered=moveItem(playlist.items,sourceId,targetId,after);
  if(reordered===playlist.items)return;
  playlist.items=reordered;
  if(current)state.playlistItemIndex=playlist.items.findIndex(item=>item.id===current);
  renderPlaylists();persistPlaylist(playlist);
}
async function reorderPlaylists(sourceId,targetId,after){
  const reordered=moveItem(state.playlists,sourceId,targetId,after);
  if(reordered===state.playlists)return;
  state.playlists=reordered;
  const changed=state.playlists.map((playlist,index)=>({...playlist,order:index,updatedAt:now()}));
  state.playlists=changed;renderPlaylists();
  try{await pendingPlaylistPreferenceSave.catch(()=>{});for(const playlist of changed)await savePlaylist(playlist);await refresh();status('Ordem das playlists salva');}
  catch(error){status('Erro ao ordenar playlists: '+error.message,true);await refresh();}
}
function enableHoldDrag(container,itemSelector,onDrop){
  let gesture=null,suppressClickUntil=0;
  container.addEventListener('click',event=>{if(Date.now()<suppressClickUntil){event.preventDefault();event.stopPropagation();}},true);
  container.addEventListener('pointerdown',event=>{
    if(event.button!==0||gesture)return;
    const item=event.target.closest(itemSelector);
    if(!item||!container.contains(item)||event.target.closest('.playlist-item-actions')||item.matches('.playlist-item')&&event.target.closest('select,input,button')||event.pointerType!=='mouse'&&!event.target.closest('.drag-handle'))return;
    const rect=item.getBoundingClientRect();
    gesture={pointerId:event.pointerId,source:item,sourceId:item.dataset.dragId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,rect,active:false,moved:false,ghost:null,target:null,after:false,timer:null};
    gesture.timer=setTimeout(()=>{
      if(!gesture)return;
      gesture.active=true;gesture.source.classList.add('drag-source');
      gesture.ghost=gesture.source.cloneNode(true);gesture.ghost.classList.add('drag-ghost');
      gesture.ghost.style.width=gesture.rect.width+'px';document.body.append(gesture.ghost);
      gesture.ghost.style.left=gesture.x+'px';gesture.ghost.style.top=gesture.y+'px';
      window.getSelection()?.removeAllRanges();
    },event.pointerType==='mouse'?160:230);
  });
  window.addEventListener('pointermove',event=>{
    const current=gesture;if(!current||event.pointerId!==current.pointerId)return;
    current.x=event.clientX;current.y=event.clientY;
    if(!current.active){if(Math.hypot(event.clientX-current.startX,event.clientY-current.startY)>8){clearTimeout(current.timer);gesture=null;}return;}
    current.moved=current.moved||Math.hypot(event.clientX-current.startX,event.clientY-current.startY)>8;
    event.preventDefault();current.ghost.style.left=event.clientX+'px';current.ghost.style.top=event.clientY+'px';
    current.target?.classList.remove('drop-before','drop-after');current.target=null;
    const target=document.elementFromPoint(event.clientX,event.clientY)?.closest(itemSelector);
    if(target&&container.contains(target)&&target!==current.source){current.target=target;current.after=event.clientY>target.getBoundingClientRect().top+target.getBoundingClientRect().height/2;target.classList.add(current.after?'drop-after':'drop-before');}
    if(event.clientY<75)window.scrollBy(0,-16);else if(event.clientY>innerHeight-75)window.scrollBy(0,16);
  });
  const finish=event=>{
    const current=gesture;if(!current||event.pointerId!==current.pointerId)return;
    clearTimeout(current.timer);current.source.classList.remove('drag-source');current.target?.classList.remove('drop-before','drop-after');
    if(current.ghost){const ghost=current.ghost;ghost.classList.add('drag-ghost-exit');setTimeout(()=>ghost.remove(),140);}
    gesture=null;
    if(current.active&&current.moved){suppressClickUntil=Date.now()+350;if(event.type==='pointerup'&&current.target)onDrop(current.sourceId,current.target.dataset.dragId,current.after);}
  };
  window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);
}
function openPlaylistItem(index){
  const playlist=selectedPlaylist(),item=playlist?.items[index];if(!item||!state.musics.some(music=>music.id===item.musicId))return;
  state.activePlaylistId=playlist.id;state.playlistItemIndex=index;editMusic(item.musicId,'reader',false,'playlists');
}
function editMusic(id,destination='editor',preserveReaderMode=false,sourceView='library') {
  if(state.view==='editor' && state.dirty && !confirm('Descartar alterações não salvas?'))return;
  const source=state.musics.find(music=>music.id===id);
  state.draft=source?clone(source):newMusic();
  state.semitones=sourceView==='playlists'?playlistShift(activePlaylist()?.items[state.playlistItemIndex],state.draft):0;
  if(sourceView==='playlists')state.fontSize=playlistFontSize(activePlaylist());
  state.dirty=false; state.undo=[]; state.redo=[];
  $('titleInput').value=state.draft.title; $('artistInput').value=state.draft.originalArtist; $('keyInput').value=state.draft.originalKey;
  $('genresInput').value=state.draft.genres.join(', '); $('tagsInput').value=state.draft.tags.join(', ');
  $('bpmInput').value=state.draft.bpm||''; $('favoriteInput').checked=state.draft.favorite;
  state.page=0;state.previousView=sourceView;
  if(sourceView!=='playlists')state.activePlaylistId=null;
  if(destination==='reader'&&!preserveReaderMode){state.readerMode='page';setReaderMenu(false);}
  updateKey();
  if(destination==='editor')renderSections();
  show(destination);status(destination==='reader'?'Pronto para leitura':'Pronto para editar');
}
function collectFields() {
  state.draft.title=$('titleInput').value.trim(); state.draft.originalArtist=$('artistInput').value.trim(); state.draft.originalKey=$('keyInput').value;
  state.draft.genres=$('genresInput').value.split(',').map(x=>x.trim()).filter(Boolean); state.draft.tags=$('tagsInput').value.split(',').map(x=>x.trim()).filter(Boolean);
  state.draft.bpm=$('bpmInput').value?Number($('bpmInput').value):null; state.draft.favorite=$('favoriteInput').checked;
}
async function persistDraft() {
  collectFields(); if(!state.draft.title){alert('Informe o título da música.');$('titleInput').focus();return;}
  state.draft.updatedAt=now();
  try { await saveMusic(state.draft); state.dirty=false; status('Salvo neste navegador'); await refresh(); }
  catch(error){status('Erro ao salvar: '+error.message,true);alert('Não foi possível salvar a música. Exporte um backup se o problema continuar.');}
}
function updateKey() { const key=state.draft?.originalKey||''; $('currentKey').textContent=labelKey(shiftKey(key,state.semitones)); $('readerKey').textContent=labelKey(shiftKey(key,state.semitones));$('readerOriginalKey').textContent=`Original: ${labelKey(key)}`;$('readerUseOriginal').disabled=!key||normalizedShift(state.semitones)===0; }
function offsetLabel(text,offset) { return text ? `Posição ${offset+1} · ${text.slice(Math.max(0,offset-8),offset+12)}` : 'Linha instrumental'; }

function makeChordLine(line) {
  const row=el('div','reader-line');
  const key=shiftKey(state.draft.originalKey,state.semitones);
  const chordText=chords=>chords.map(chord=>transposeChord(chord.symbol,state.semitones,key)).join(' ');
  if(!line.text.trim()){
    if(!line.chords.length){row.classList.add('reader-blank');row.append(el('span','','\u00a0'));return row;}
    row.classList.add('reader-instrumental');
    for(const chord of line.chords){const cell=el('span','chord-cell');cell.append(el('span','chord-symbol',chordText([chord])));row.append(cell);}
    return row;
  }
  const words=[...line.text.matchAll(/\S+\s*/g)].map(match=>({start:match.index,text:match[0],chords:[]}));
  for(const chord of line.chords){
    let nearest=0;
    for(let i=1;i<words.length;i++)if(Math.abs(words[i].start-chord.offset)<Math.abs(words[nearest].start-chord.offset))nearest=i;
    words[nearest].chords.push(chord);
  }
  for(const word of words){const cell=el('span','chord-cell');cell.append(el('span','chord-symbol',chordText(word.chords)||'\u00a0'),el('span','',word.text));row.append(cell);}
  return row;
}
function renderSections() {
  const container=$('sectionsEditor'); container.replaceChildren();
  $('quickStart').classList.toggle('hidden',state.draft.sections.some(section=>section.lines.some(line=>line.text.trim()||line.chords.length)));
  state.draft.sections.forEach((section,sectionIndex)=>{
    const wrapper=el('div','section-editor'),head=el('div','section-editor-head');
    head.append(el('span','section-icon','§'));
    const title=el('input');title.value=section.title;title.setAttribute('aria-label','Nome da seção');title.placeholder='Nome da seção';title.onchange=()=>{remember();section.title=title.value.trim()||'Sem seção';};
    const remove=el('button','section-remove','×');remove.title='Remover seção';remove.setAttribute('aria-label','Remover seção');remove.onclick=()=>{if(!confirm('Remover esta seção?'))return;remember();state.draft.sections.splice(sectionIndex,1);renderSections();};
    head.append(title,remove);wrapper.append(head);
    const body=el('div','section-editor-body');
    section.lines.forEach((line,lineIndex)=>{
      const item=el('div','line-editor');item.dataset.lineId=line.id;
      const gutter=el('span','line-number',String(lineIndex+1).padStart(2,'0'));item.append(gutter);
      const scroller=el('div','line-scroll'),canvas=el('div','line-canvas'),anchors=el('div','anchor-row');
      const lyric=el('div','lyric-edit',line.text);lyric.contentEditable='plaintext-only';lyric.spellcheck=false;lyric.dataset.lineId=line.id;lyric.dataset.placeholder='Escreva um verso…';lyric.setAttribute('role','textbox');lyric.setAttribute('aria-label',`Letra da linha ${lineIndex+1}`);
      let editStarted=false;
      lyric.onfocus=()=>{editStarted=false;};
      lyric.onkeydown=event=>{
        if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
          event.preventDefault();const selection=getSelection();let offset=0;
          if(selection.rangeCount){const range=selection.getRangeAt(0).cloneRange();range.selectNodeContents(lyric);range.setEnd(selection.anchorNode,selection.anchorOffset);offset=range.toString().length;}
          openChord(line.id,Math.min(offset,line.text.length));
        }else if(event.key==='Enter'){event.preventDefault();remember();const next={id:makeId(),text:'',chords:[]};section.lines.splice(lineIndex+1,0,next);renderSections();container.querySelector(`[data-line-id="${next.id}"]`)?.focus();}
      };
      lyric.onpaste=event=>{event.preventDefault();const text=event.clipboardData.getData('text/plain').replace(/\r?\n/g,' ');const selection=getSelection();if(!selection.rangeCount)return;const range=selection.getRangeAt(0);range.deleteContents();range.insertNode(document.createTextNode(text));range.collapse(false);selection.removeAllRanges();selection.addRange(range);lyric.dispatchEvent(new Event('input'));};
      lyric.oninput=()=>{
        if(!editStarted){remember();editStarted=true;}
        const value=lyric.textContent.replace(/[\r\n]/g,'');const remapped=remapChords(line.text,value,line.chords);
        line.text=value;line.chords=remapped.chords;markDirty();
        if(remapped.changed)status('A letra mudou perto de um acorde; confira a posição.');
        renderAnchorRow(anchors,lyric,line);
        if(value.trim())$('quickStart').classList.add('hidden');
      };
      canvas.append(anchors,lyric);scroller.append(canvas);item.append(scroller);
      const actions=el('div','line-actions');const add=el('button','','+ Verso');add.setAttribute('aria-label',`Adicionar verso após linha ${lineIndex+1}`);add.onclick=()=>{remember();section.lines.splice(lineIndex+1,0,{id:makeId(),text:'',chords:[]});renderSections();};
      const del=el('button','','×');del.title='Excluir verso';del.setAttribute('aria-label',`Excluir verso ${lineIndex+1}`);del.onclick=()=>{if(line.text||line.chords.length)if(!confirm('Excluir este verso e seus acordes?'))return;remember();section.lines.splice(lineIndex,1);renderSections();};actions.append(add,del);item.append(actions);body.append(item);
      requestAnimationFrame(()=>{if(anchors.isConnected)renderAnchorRow(anchors,lyric,line);});
    });
    if(!section.lines.length){const add=el('button','','+ Adicionar verso');add.onclick=()=>{remember();section.lines.push({id:makeId(),text:'',chords:[]});renderSections();};body.append(add);}
    wrapper.append(body);container.append(wrapper);
  });
}
function renderAnchorRow(row,lyric,line){
  row.replaceChildren();lyric.normalize();
  const textNode=lyric.firstChild;
  const positions=[...new Set([0,...syllableOffsets(line.text),...line.chords.map(chord=>chord.offset)])].filter(offset=>offset<=line.text.length).sort((a,b)=>a-b);
  let rightEdge=-5;
  for(const offset of positions){
    const range=document.createRange();if(textNode){range.setStart(textNode,Math.min(offset,textNode.textContent.length));range.collapse(true);}
    const rect=textNode?range.getBoundingClientRect():lyric.getBoundingClientRect();
    const actualLeft=Math.max(0,rect.left-lyric.getBoundingClientRect().left);
    const current=line.chords.filter(chord=>chord.offset===offset);
    const entries=current.length?current:[null];
    if(!line.text && current.length)entries.push(null);
    for(const chord of entries){
      const button=el('button',chord?'anchor-button has-chord':'anchor-button',chord?transposeChord(chord.symbol,state.semitones,shiftKey(state.draft.originalKey,state.semitones)):'+');
      button.type='button';button.dataset.lineId=line.id;button.dataset.offset=String(offset);
      button.setAttribute('aria-label',chord?`Editar acorde ${chord.symbol} na posição ${offset+1}`:`Adicionar acorde na posição ${offset+1}`);
      button.onclick=()=>{if(button.dataset.skipClick){delete button.dataset.skipClick;return;}openChord(line.id,offset,chord?.id||null,!chord);};
      if(chord)bindChordDrag(button,line,chord);
      row.append(button);
      const left=Math.max(actualLeft,rightEdge+3);rightEdge=left+button.offsetWidth;
      button.style.left=left+'px';button.style.setProperty('--stem-x',(actualLeft-left)+'px');
    }
  }
  row.style.height='38px';row.style.width=Math.max(lyric.clientWidth,rightEdge+12)+'px';
}
function findDropTarget(x,y){
  const lineElement=document.elementFromPoint(x,y)?.closest('.line-editor');
  if(!lineElement)return null;
  const anchors=[...lineElement.querySelectorAll('.anchor-button')];
  if(!anchors.length)return null;
  const anchor=anchors.reduce((best,item)=>Math.abs(item.getBoundingClientRect().left-x)<Math.abs(best.getBoundingClientRect().left-x)?item:best);
  const line=state.draft.sections.flatMap(section=>section.lines).find(item=>item.id===lineElement.dataset.lineId);
  return line?{line,offset:Number(anchor.dataset.offset),anchor,lineElement}:null;
}
function commitChordMove(sourceLine,chord,targetLine,offset){
  if(sourceLine===targetLine&&chord.offset===offset)return false;
  const existing=targetLine.chords.filter(item=>item.offset===offset&&item.id!==chord.id);
  if(existing.length&&!confirm('Já existe acorde nessa posição. Substituir pelo acorde movido?'))return false;
  remember();sourceLine.chords=sourceLine.chords.filter(item=>item.id!==chord.id);
  targetLine.chords=targetLine.chords.filter(item=>item.offset!==offset);
  targetLine.chords.push({...chord,offset});renderSections();status(`Acorde ${chord.symbol} movido`);return true;
}
function bindChordDrag(button,line,chord){
  button.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    const pointerId=event.pointerId,startX=event.clientX,startY=event.clientY;
    let active=false,ghost=null,target=null;
    button.setPointerCapture(pointerId);
    const clearTarget=()=>{target?.anchor.classList.remove('drop-target');target?.lineElement.classList.remove('drop-line');target=null;};
    const cleanup=()=>{clearTarget();ghost?.remove();button.classList.remove('drag-source');button.removeEventListener('pointermove',move);button.removeEventListener('pointerup',end);button.removeEventListener('pointercancel',cancel);};
    const move=next=>{
      if(next.pointerId!==pointerId)return;
      if(!active&&Math.hypot(next.clientX-startX,next.clientY-startY)<7)return;
      if(!active){active=true;button.dataset.skipClick='1';button.classList.add('drag-source');ghost=el('div','chord-drag-ghost',chord.symbol);document.body.append(ghost);}
      next.preventDefault();ghost.style.left=next.clientX+'px';ghost.style.top=next.clientY+'px';
      clearTarget();target=findDropTarget(next.clientX,next.clientY);
      target?.anchor.classList.add('drop-target');target?.lineElement.classList.add('drop-line');
      if(next.clientY<55)window.scrollBy(0,-18);else if(next.clientY>innerHeight-55)window.scrollBy(0,18);
    };
    const end=next=>{if(next.pointerId!==pointerId)return;const destination=target;cleanup();if(active){setTimeout(()=>delete button.dataset.skipClick,0);if(destination)commitChordMove(line,chord,destination.line,destination.offset);}};
    const cancel=next=>{if(next.pointerId===pointerId)cleanup();};
    button.addEventListener('pointermove',move);button.addEventListener('pointerup',end);button.addEventListener('pointercancel',cancel);
  });
}
let chordTarget=null;
function openChord(lineId,offset,chordId=null,forceNew=false) {
  const line=state.draft.sections.flatMap(section=>section.lines).find(item=>item.id===lineId);if(!line)return;
  const current=forceNew?null:(chordId?line.chords.find(chord=>chord.id===chordId):line.chords.find(chord=>chord.offset===offset));
  chordTarget={line,offset,chordId:current?.id||null};
  $('chordInput').value=current?.symbol||''; $('chordLocation').textContent=offsetLabel(line.text,offset);
  $('removeChord').disabled=!current;
  $('moveChord').disabled=!current;
  const destination=$('chordDestination');destination.replaceChildren();
  for(const section of state.draft.sections)for(const [lineIndex,targetLine] of section.lines.entries()){
    const positions=targetLine.text?syllableOffsets(targetLine.text):[0];
    for(const targetOffset of positions){const option=el('option','',`${section.title} · verso ${lineIndex+1} · ${offsetLabel(targetLine.text,targetOffset)}`);option.value=`${targetLine.id}:${targetOffset}`;destination.append(option);}
  }
  destination.value=`${lineId}:${offset}`;
  const suggestions=$('chordSuggestions');suggestions.replaceChildren();
  for(const chord of harmonicChords(shiftKey(state.draft.originalKey,state.semitones))){const button=el('button','',chord);button.type='button';button.onclick=()=>{$('chordInput').value=chord;};suggestions.append(button);}
  $('chordDialog').showModal();$('chordInput').focus();
}
function applyChord(remove=false) {
  if(!chordTarget)return;const {line,offset,chordId}=chordTarget;const value=$('chordInput').value.trim();
  if(!remove&&!value){$('chordInput').focus();return;}
  remember();if(remove)line.chords=line.chords.filter(chord=>chord.id!==chordId);
  else if(chordId){const current=line.chords.find(chord=>chord.id===chordId);if(current)current.symbol=value;}
  else line.chords.push({id:makeId(),offset,symbol:value});
  $('chordDialog').close();renderSections();
}
function moveChord(){
  if(!chordTarget)return;
  const chord=chordTarget.line.chords.find(item=>item.id===chordTarget.chordId);if(!chord)return;
  const [lineId,rawOffset]=$('chordDestination').value.split(':');
  const targetLine=state.draft.sections.flatMap(section=>section.lines).find(item=>item.id===lineId);if(!targetLine)return;
  if(commitChordMove(chordTarget.line,chord,targetLine,Number(rawOffset)))$('chordDialog').close();
}
function setSemitones(value) {
  state.semitones=value;updateKey();
  if(state.view==='editor')renderSections();
  if(state.view==='reader'){
    const playlist=activePlaylist(),item=playlist?.items[state.playlistItemIndex];
    if(item?.musicId===state.draft?.id&&state.draft.originalKey){
      const shift=normalizedShift(value),preferredKey=shift?shiftKey(state.draft.originalKey,shift):null;
      if(item.preferredKey!==preferredKey){item.preferredKey=preferredKey;queuePlaylistPreferenceSave(playlist);}
    }
    renderReader();
  }
}
function playlistFontSize(playlist){return Number.isInteger(playlist?.fontSize)&&playlist.fontSize>=16&&playlist.fontSize<=40?playlist.fontSize:24;}
function setFontSize(value){
  const fontSize=Math.max(16,Math.min(40,value));
  if(fontSize===state.fontSize)return;
  state.fontSize=fontSize;
  const playlist=state.view==='reader'?activePlaylist():null;
  if(playlist){playlist.fontSize=fontSize;queuePlaylistPreferenceSave(playlist);}
  renderReader();
}
const READER_MODES=['page','music','key','font'];
function setReaderMenu(expanded){
  $('readerMenuPanel').classList.toggle('hidden',!expanded);
  $('readerMenuToggle').setAttribute('aria-expanded',String(expanded));
  $('readerMenuChevron').textContent=expanded?'⌃':'⌄';
  if(state.view==='reader')renderReader();
}
function readerMusicOrder(){
  const playlist=activePlaylist();
  if(playlist)return playlist.items.map(item=>item.musicId).filter(id=>state.musics.some(music=>music.id===id));
  if(state.draft&&state.libraryOrder.includes(state.draft.id))return state.libraryOrder;
  return [...state.musics].sort((a,b)=>a.title.localeCompare(b.title,'pt-BR')).map(music=>music.id);
}
function readerMusicIndex(order){return activePlaylist()?state.playlistItemIndex:order.indexOf(state.draft?.id);}
function updateTransport(){
  const modes={page:['Páginas','← Página','Página →'],music:['Músicas','← Música','Música →'],key:['Tom','− Semitom','+ Semitom'],font:['Fonte','A−','A+']};
  const [label,left,right]=modes[state.readerMode];
  const order=readerMusicOrder(),musicIndex=readerMusicIndex(order);
  const previousMusic=Boolean(activePlaylist()&&musicIndex>0),nextMusic=Boolean(activePlaylist()&&musicIndex>=0&&musicIndex<order.length-1);
  $('readerModeLabel').textContent=label;
  $('transportLeft').textContent=state.readerMode==='page'&&state.page===0&&previousMusic?'← Música':left;
  $('transportRight').textContent=state.readerMode==='page'&&state.page>=state.pages.length-1&&nextMusic?'Música →':right;
  $('transportLeft').disabled=!state.draft||(state.readerMode==='page'&&state.page===0&&!previousMusic)||(state.readerMode==='music'&&musicIndex<=0)||(state.readerMode==='font'&&state.fontSize<=16);
  $('transportRight').disabled=!state.draft||(state.readerMode==='page'&&state.page>=state.pages.length-1&&!nextMusic)||(state.readerMode==='music'&&(musicIndex<0||musicIndex>=order.length-1))||(state.readerMode==='font'&&state.fontSize>=40);
  const labels={page:['Página anterior','Próxima página'],music:['Música anterior','Próxima música'],key:['Descer semitom','Subir semitom'],font:['Diminuir fonte','Aumentar fonte']};
  $('transportLeft').setAttribute('aria-label',labels[state.readerMode][0]);
  $('transportRight').setAttribute('aria-label',labels[state.readerMode][1]);
  $('transportMode').setAttribute('aria-label',`Modo atual: ${label}. Alternar modo`);
}
function cycleReaderMode(){state.readerMode=READER_MODES[(READER_MODES.indexOf(state.readerMode)+1)%READER_MODES.length];updateTransport();}
function transportAction(delta){
  if(!state.draft)return;
  if(state.readerMode==='page'){
    if((delta>0&&state.page===state.pages.length-1||delta<0&&state.page===0)&&activePlaylist())changeReaderMusic(delta,delta<0);
    else movePage(delta);
  }
  else if(state.readerMode==='music'){
    changeReaderMusic(delta);
  }
  else if(state.readerMode==='key')setSemitones(state.semitones+delta);
  else if(state.readerMode==='font')setFontSize(state.fontSize+2*delta);
}
function changeReaderMusic(delta,lastPage=false){
  const order=readerMusicOrder(),index=readerMusicIndex(order),next=order[index+delta];
  if(index<0||!next)return;
  if(activePlaylist())state.playlistItemIndex=index+delta;
  editMusic(next,'reader',true,activePlaylist()?'playlists':'library');
  if(lastPage){state.page=state.pages.length-1;showPage();}
}

function renderReader() {
  const actions=document.querySelector('#readerView .reader-actions');
  if(!state.draft){
    document.body.classList.add('reader-empty');$('readerTransport').classList.add('hidden');
    actions.classList.add('hidden');
    $('readerTitle').textContent='Leitura';$('readerArtist').textContent='';
    $('readerPageMeta').textContent='Escolha uma música';
    const page=$('readerPage');page.style.height='';page.replaceChildren();
    page.append(el('h2','','Nenhuma música aberta'),el('p','helper','Escolha uma música na Biblioteca para começar a leitura.'));
    const choose=el('button','primary','Abrir Biblioteca');choose.onclick=()=>show('library');page.append(choose);
    updateTransport();
    return;
  }
  document.body.classList.remove('reader-empty');$('readerTransport').classList.remove('hidden');
  actions.classList.remove('hidden');
  const returnView=readerReturnView();
  $('readerBack').textContent=returnView==='editor'?'← Editor':returnView==='playlists'?'← Playlists':'← Biblioteca';
  const mobileDestination=activePlaylist()?'Playlists':'Biblioteca';
  $('mobileReaderBack').textContent=`← ${mobileDestination}`;
  $('mobileReaderBack').setAttribute('aria-label',`Voltar para ${mobileDestination}`);
  const playlist=activePlaylist(),title=state.draft.title||'Música sem título';
  $('readerTitle').replaceChildren(document.createTextNode(title));
  if(playlist)$('readerTitle').append(el('span','reader-playlist-name',` · ${playlist.name}`));
  $('readerArtist').textContent=playlist?`${state.draft.originalArtist||'Artista não informado'} · Música ${state.playlistItemIndex+1} de ${playlist.items.length}`:state.draft.originalArtist||'';
  updateKey();
  const page=$('readerPage');page.style.fontSize=state.fontSize+'px';page.style.minHeight='180px';page.replaceChildren();
  const transportTop=$('readerTransport').getBoundingClientRect().top;
  page.style.height=Math.max(180,transportTop-page.getBoundingClientRect().top-20)+'px';
  const previousSection=state.pages[state.page]?.sectionId;
  state.pages=[];
  for(const section of state.draft.sections){
    let current={sectionId:section.id,title:section.title,lines:[],continuation:0};
    for(const line of section.lines){
      const trial=[...current.lines,line];
      if(current.lines.length && !fitsPage(page,current,trial)){state.pages.push(current);current={sectionId:section.id,title:section.title,lines:[line],continuation:current.continuation+1};}
      else current.lines=trial;
    }
    state.pages.push(current);
  }
  if(!state.pages.length)state.pages=[{sectionId:'empty',title:'Sem seção',lines:[],continuation:0}];
  if(previousSection && !state.pages[state.page])state.page=Math.max(0,state.pages.findIndex(p=>p.sectionId===previousSection));
  state.page=Math.min(state.page,state.pages.length-1);showPage();
}
function isIntroPage(item){return item.continuation===0&&/^(intro|introducao)(\b|$)/.test(normalize(item.title));}
function pageContents(item,lines=item.lines){
  let heading;
  if(isIntroPage(item)){
    heading=el('div','reader-intro-heading');
    heading.append(el('span','eyebrow','CIFRA'),el('h2','reader-intro-song',state.draft.title||'Música sem título'));
    if(state.draft.originalArtist)heading.append(el('p','reader-intro-artist',state.draft.originalArtist));
    heading.append(el('span','reader-intro-label',item.title));
  }else heading=el('h2','',item.title+(item.continuation?` · continuação ${item.continuation+1}`:''));
  return [heading,...lines.map(line=>makeChordLine(line))];
}
function fitsPage(container,item,lines){
  container.classList.toggle('reader-intro-page',isIntroPage(item));
  container.replaceChildren(...pageContents(item,lines));
  return container.scrollHeight<=container.clientHeight;
}
function showPage(){
  const item=state.pages[state.page], page=$('readerPage');page.classList.toggle('reader-intro-page',isIntroPage(item));page.replaceChildren(...pageContents(item));
  const original=state.draft.originalKey;
  $('readerPageMeta').textContent=`Página ${state.page+1} de ${state.pages.length}${activePlaylist()&&original?` · Tom ${shiftKey(original,state.semitones)} (original ${original})`:''}`;
  updateTransport();
}
function movePage(delta){state.page=Math.max(0,Math.min(state.pages.length-1,state.page+delta));showPage();}

function exportBackup(){
  const payload={schemaVersion:1,exportType:'full',exportedAt:now(),data:{musics:state.musics,arrangements:[],singers:[],interpretations:[],playlists:state.playlists,annotations:[],settings:state.settings}};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`bardo-backup-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
  state.settings.lastBackup=now();setSetting('lastBackup',state.settings.lastBackup).catch(error=>status(error.message,true));updateBackupDate();
}
function validBackup(data){
  if(!data||data.schemaVersion!==1||data.exportType!=='full'||!Array.isArray(data.data?.musics)||!data.data.settings||typeof data.data.settings!=='object'||Array.isArray(data.data.settings))throw new Error('Formato ou versão de backup não reconhecidos.');
  const ids=new Set();
  for(const music of data.data.musics){
    if(!music||typeof music.id!=='string'||typeof music.title!=='string'||typeof music.originalArtist!=='string'||typeof music.originalKey!=='string'||!Array.isArray(music.genres)||!music.genres.every(x=>typeof x==='string')||!Array.isArray(music.tags)||!music.tags.every(x=>typeof x==='string')||typeof music.favorite!=='boolean'||typeof music.createdAt!=='string'||typeof music.updatedAt!=='string'||!Array.isArray(music.sections)||ids.has(music.id))throw new Error('Música inválida ou ID duplicado.');
    ids.add(music.id);
    for(const section of music.sections){if(typeof section.id!=='string'||typeof section.title!=='string'||!Array.isArray(section.lines))throw new Error('Seção inválida.');for(const line of section.lines){if(typeof line.id!=='string'||typeof line.text!=='string'||!Array.isArray(line.chords))throw new Error('Linha inválida.');for(const chord of line.chords)if(typeof chord.id!=='string'||typeof chord.symbol!=='string'||!Number.isInteger(chord.offset)||chord.offset<0||chord.offset>line.text.length)throw new Error('Acorde inválido.');}}
  }
  if(data.data.playlists===undefined)data.data.playlists=[];
  if(!Array.isArray(data.data.playlists))throw new Error('Playlists inválidas.');
  const playlistIds=new Set();
  for(const playlist of data.data.playlists){
    if(!playlist||typeof playlist.id!=='string'||typeof playlist.name!=='string'||!Array.isArray(playlist.items)||playlistIds.has(playlist.id))throw new Error('Playlist inválida ou ID duplicado.');
    if(playlist.fontSize!==undefined&&(!Number.isInteger(playlist.fontSize)||playlist.fontSize<16||playlist.fontSize>40))throw new Error('Tamanho de fonte inválido na playlist.');
    playlistIds.add(playlist.id);
    for(const item of playlist.items)if(!item||typeof item.id!=='string'||typeof item.musicId!=='string'||!ids.has(item.musicId)||item.preferredKey!=null&&(typeof item.preferredKey!=='string'||keyIndex(item.preferredKey)===null))throw new Error('Playlist contém música ou tom inválido.');
  }
  return data;
}
function updateBackupDate(){ $('lastBackup').textContent=state.settings.lastBackup?`Última exportação: ${new Date(state.settings.lastBackup).toLocaleString('pt-BR')}`:'Nenhum backup exportado neste navegador.'; }
function bind(){
  for(const key of ['',...KEY_NAMES,...KEY_NAMES.map(name=>name+'m')]){const option=el('option','',key||'Indefinido');option.value=key;$('keyInput').append(option);}
  const compactPlaylists=matchMedia('(max-width: 850px)');
  const syncPlaylistPanels=()=>{const expanded=!compactPlaylists.matches;$('playlistPicker').open=expanded;$('playlistSearchPanel').open=expanded;};
  syncPlaylistPanels();compactPlaylists.addEventListener('change',syncPlaylistPanels);
  document.querySelectorAll('.nav-item').forEach(button=>button.onclick=()=>show(button.dataset.view));
  $('mobileReaderBack').onclick=()=>show(activePlaylist()?'playlists':'library');
  $('newMusic').onclick=$('emptyAdd').onclick=()=>editMusic();$('backLibrary').onclick=()=>show('library');
  $('search').oninput=$('filter').onchange=$('sort').onchange=renderLibrary;
  $('createPlaylist').onclick=async()=>{
    const button=$('createPlaylist');button.disabled=true;
    try{
      const playlist={id:makeId(),name:availableName('Nova playlist',state.playlists),order:nextPlaylistOrder(),items:[],createdAt:now(),updatedAt:now()};
      state.selectedPlaylistId=playlist.id;state.selectedSearchMusicId=null;await persistPlaylist(playlist);
      if(selectedPlaylist()){$('playlistNameInput').focus();$('playlistNameInput').select();}
    }finally{button.disabled=false;}
  };
  $('playlistNameInput').oninput=()=>{const playlist=selectedPlaylist();if(!playlist)return;showPlaylistNameError(nameTaken($('playlistNameInput').value,state.playlists,playlist.id)?'Já existe uma playlist com esse nome.':'');};
  $('playlistNameInput').onchange=()=>{
    const playlist=selectedPlaylist();if(!playlist)return;
    const name=tidyName($('playlistNameInput').value);
    const error=!name?'Informe um nome para a playlist.':nameTaken(name,state.playlists,playlist.id)?'Já existe uma playlist com esse nome.':'';
    if(error){$('playlistNameInput').value=playlist.name;showPlaylistNameError(error);status(error,true);return;}
    showPlaylistNameError('');$('playlistNameInput').value=name;
    if(name!==playlist.name){playlist.name=name;persistPlaylist(playlist);}
  };
  $('duplicatePlaylist').onclick=async()=>{
    const playlist=selectedPlaylist();if(!playlist)return;
    const button=$('duplicatePlaylist');button.disabled=true;
    try{const copy={...clone(playlist),id:makeId(),name:availableName(playlist.name+' (cópia)',state.playlists),order:nextPlaylistOrder(),createdAt:now(),updatedAt:now(),items:playlist.items.map(item=>({...item,id:makeId()}))};state.selectedPlaylistId=copy.id;await persistPlaylist(copy);}finally{button.disabled=false;}
  };
  $('deletePlaylist').onclick=async()=>{const playlist=selectedPlaylist();if(!playlist||!confirm(`Excluir playlist “${playlist.name}”?`))return;try{await pendingPlaylistPreferenceSave.catch(()=>{});await removePlaylist(playlist.id);if(state.activePlaylistId===playlist.id)state.activePlaylistId=null;state.selectedPlaylistId=null;await refresh();status('Playlist excluída');}catch(error){status('Erro ao excluir playlist: '+error.message,true);}};
  $('playlistMusicSearch').oninput=()=>{state.selectedSearchMusicId=null;renderPlaylistMusicSearch();};
  $('readPlaylist').onclick=()=>openPlaylistItem(0);
  enableHoldDrag($('playlistList'),'.playlist-choice',reorderPlaylists);
  enableHoldDrag($('playlistItems'),'.playlist-item',reorderPlaylistItems);
  $('saveMusic').onclick=persistDraft;
  for(const id of ['titleInput','artistInput','genresInput','tagsInput','bpmInput','favoriteInput','keyInput'])$(id).onchange=()=>{markDirty();if(id==='keyInput'){collectFields();updateKey();renderSections();}};
  $('addSection').onclick=()=>{remember();state.draft.sections.push({id:makeId(),title:'Nova seção',lines:[{id:makeId(),text:'',chords:[]}]});renderSections();};
  $('quickImport').onclick=()=>$('importDialog').showModal();
  $('createFromLyrics').onclick=()=>{const source=$('quickLyrics').value.trim();if(!source){$('quickLyrics').focus();return;}remember();state.draft.sections=parseCifra(source).sections;renderSections();};
  $('deleteMusic').onclick=async()=>{if(!state.musics.some(m=>m.id===state.draft.id))return;if(!confirm(`Excluir “${state.draft.title}”?`))return;try{await pendingPlaylistPreferenceSave.catch(()=>{});await removeMusic(state.draft.id);state.dirty=false;await refresh();show('library');status('Música excluída');}catch(error){status(error.message,true);}};
  $('duplicateMusic').onclick=()=>{const copy=clone(state.draft);copy.id=makeId();copy.title+=' (cópia)';copy.createdAt=now();copy.sections.forEach(section=>{section.id=makeId();section.lines.forEach(line=>{line.id=makeId();line.chords.forEach(chord=>chord.id=makeId());});});state.draft=copy;state.dirty=true;$('titleInput').value=copy.title;status('Cópia ainda não salva');};
  $('transposeDown').onclick=$('readerDown').onclick=()=>setSemitones(state.semitones-1);$('transposeUp').onclick=$('readerUp').onclick=()=>setSemitones(state.semitones+1);
  $('readerUseOriginal').onclick=()=>setSemitones(0);
  $('openReader').onclick=()=>{collectFields();state.previousView='editor';state.page=0;state.readerMode='page';setReaderMenu(false);show('reader');setSemitones(state.semitones);};$('readerBack').onclick=()=>show(readerReturnView());
  $('readerEdit').onclick=()=>{renderSections();show('editor');};
  $('readerMenuToggle').onclick=()=>setReaderMenu($('readerMenuPanel').classList.contains('hidden'));
  $('transportLeft').onclick=()=>transportAction(-1);$('transportRight').onclick=()=>transportAction(1);$('transportMode').onclick=cycleReaderMode;
  $('fontDown').onclick=()=>setFontSize(state.fontSize-2);$('fontUp').onclick=()=>setFontSize(state.fontSize+2);
  $('fullScreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('readerView').requestFullscreen?.();
  $('showImport').onclick=()=>{$('importDialog').showModal();};
  $('previewImport').onclick=()=>{state.parsed=parseCifra($('importText').value);const preview=$('importPreview');preview.replaceChildren();for(const section of state.parsed.sections){preview.append(el('strong','',`[${section.title}]`));for(const line of section.lines)preview.append(el('div','preview-line',(line.chords.map(c=>c.symbol).join('  ')||'')+'\n'+line.text));}for(const warning of state.parsed.warnings)preview.append(el('p','warning',warning));$('applyImport').disabled=false;};
  $('applyImport').onclick=()=>{if(!state.parsed)return;if(!confirm('Substituir as seções atuais pelo texto importado?'))return;remember();state.draft.sections=state.parsed.sections;renderSections();$('importDialog').close();};
  $('applyChord').onclick=()=>applyChord();$('removeChord').onclick=()=>applyChord(true);
  $('moveChord').onclick=moveChord;
  $('exportBackup').onclick=exportBackup;
  $('importFile').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{if(file.size>25_000_000)throw new Error('Arquivo grande demais (máximo 25 MB).');state.backup=validBackup(JSON.parse(await file.text()));const duplicates=state.backup.data.musics.filter(m=>state.musics.some(x=>x.id===m.id)).length,playlistCount=state.backup.data.playlists.length;$('backupPreview').textContent=`${state.backup.data.musics.length} músicas e ${playlistCount} ${playlistCount===1?'playlist':'playlists'} no arquivo; ${duplicates} músicas com ID já existente. Exportado em ${new Date(state.backup.exportedAt).toLocaleString('pt-BR')}.`;$('backupDialog').showModal();}catch(error){alert('Não foi possível importar: '+error.message);}finally{event.target.value='';}};
  $('applyBackup').onclick=async()=>{if(!state.backup)return;try{await pendingPlaylistPreferenceSave.catch(()=>{});if($('replaceAll').checked){if(!confirm('Substituir TODOS os dados locais? Esta ação não pode ser desfeita sem backup.'))return;await replaceData(state.backup.data.musics,state.backup.data.settings,state.backup.data.playlists);state.settings=state.backup.data.settings;setTheme(state.settings.theme||'dark');}else await mergeData(state.backup.data.musics,state.backup.data.playlists,$('duplicateChoice').value==='replace');await refresh();updateBackupDate();$('backupDialog').close();state.dirty=false;status('Backup importado');show('library');}catch(error){status('Erro na importação: '+error.message,true);alert('Importação não concluída: '+error.message);}};
  $('themeToggle').onclick=()=>{$('themeSelect').value=state.settings.theme==='dark'?'light':'dark';$('themeSelect').dispatchEvent(new Event('change'));};
  $('themeSelect').onchange=async()=>{setTheme($('themeSelect').value);try{await setSetting('theme',state.settings.theme);}catch(error){status(error.message,true);}};
  $('requestPersistence').onclick=async()=>{const result=await navigator.storage?.persist?.();$('persistenceStatus').textContent=result?'Armazenamento persistente concedido.':'O navegador não concedeu armazenamento persistente.';};
  window.addEventListener('keydown',event=>{if(state.view==='editor'&&event.ctrlKey&&event.key.toLowerCase()==='z'&&event.target.tagName!=='INPUT'&&event.target.tagName!=='TEXTAREA'){event.preventDefault();if(state.undo.length){state.redo.push(clone(state.draft.sections));state.draft.sections=state.undo.pop();markDirty();renderSections();}}else if(state.view==='editor'&&event.ctrlKey&&event.key.toLowerCase()==='y'){event.preventDefault();if(state.redo.length){state.undo.push(clone(state.draft.sections));state.draft.sections=state.redo.pop();markDirty();renderSections();}}else if(state.view==='reader'&&!['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)&&!event.ctrlKey&&!event.altKey&&!event.metaKey){if(['ArrowRight','PageDown'].includes(event.key)){event.preventDefault();transportAction(1);}else if(['ArrowLeft','PageUp'].includes(event.key)){event.preventDefault();transportAction(-1);}else if(event.key.toLowerCase()==='m'||(event.key===' '&&event.target.tagName!=='BUTTON')){event.preventDefault();cycleReaderMode();}}});
  window.addEventListener('resize',()=>{if(state.view==='reader')renderReader();});
  document.addEventListener('fullscreenchange',()=>{if(state.view==='reader')renderReader();});
  window.addEventListener('beforeunload',event=>{if(state.dirty){event.preventDefault();event.returnValue='';}});
}

async function start(){bind();try{await openDatabase();state.settings.theme=await getSetting('theme')||'dark';state.settings.lastBackup=await getSetting('lastBackup');setTheme(state.settings.theme);updateBackupDate();await refresh();status('Dados locais carregados');}catch(error){status('Falha ao abrir IndexedDB: '+error.message,true);alert('O armazenamento local não está disponível neste navegador.');}}
start();
})();
