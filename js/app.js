(function () {
const { openDatabase, listMusics, saveMusic, removeMusic, listPlaylists, savePlaylist, removePlaylist, getSetting, setSetting, replaceData, mergeData } = globalThis.CifrasStorage;
const { KEY_NAMES, makeId, now, newMusic, keyIndex, targetKeyShift, shiftKey, transposeChord, harmonicChords, parseCifra, syllableOffsets, remapChords, repeatRanges, repeatBounds, validRepeatRange, nextRepeatPair } = globalThis.CifrasMusic;
const { normalize, searchMusics, lyrics } = globalThis.BardoSearch;
const { moveItem } = globalThis.BardoOrder;
const { tidyName, nameTaken, availableName } = globalThis.BardoPlaylistNames;
const { analyzeAudio, liveEstimate, createAnalysis, noteNames } = globalThis.BardoKeyDetection;

const $ = id => document.getElementById(id);
const el = (tag, className = '', value = '') => { const node=document.createElement(tag); if(className) node.className=className; if(value) node.textContent=value; return node; };
const state = { musics: [], playlists:[], selectedPlaylistId:null, selectedSearchMusicId:null, activePlaylistId:null, playlistItemIndex:0, libraryOrder:[], libraryLayout:'cards', draft: null, view:'library', previousView:'library', readerMode:'page', readerLayout:'pages', semitones:0, detectedReadingKey:null, dirty:false, undo:[], redo:[], pages:[], page:0, fontSize:24, parsed:null, backup:null, settings:{theme:'dark'} };
const clone = value => structuredClone(value);
let pendingPlaylistPreferenceSave=Promise.resolve();
let keyDetection=null;
let keyDetectionRequest=0;
const KEY_DETECTION_INTERVAL_MS=120;
let analysis=null;
const normalizedShift=value=>((value%12)+12)%12;
const singerName=(item,playlist)=>item?.singerName===undefined?(playlist?.defaultSingerName||''):(item.singerName||'');
const singerKey=(music,name)=>music?.singerKeys?.find(entry=>normalize(entry.name)===normalize(name))?.key||null;
const basePlaylistKey=(item,music,playlist)=>singerKey(music,singerName(item,playlist))||music?.originalKey||null;
function playlistSingerLabel(playlist){const names=playlist.items.map(item=>singerName(item,playlist));if(!names.length)return playlist.defaultSingerName||'Sem cantor';const distinct=new Set(names.map(normalize));return distinct.size===1?(names[0]||'Sem cantor'):'Misto';}
function singerNames(){const names=new Map();for(const music of state.musics)for(const entry of music.singerKeys||[])names.set(normalize(entry.name),entry.name);for(const playlist of state.playlists){if(playlist.defaultSingerName)names.set(normalize(playlist.defaultSingerName),playlist.defaultSingerName);for(const item of playlist.items)if(item.singerName)names.set(normalize(item.singerName),item.singerName);}return [...names.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));}
function setPlaylistPanel(id,expanded){
  const panel=$(id),content=panel.querySelector('.playlist-collapse-panel'),toggle=panel.querySelector('.playlist-collapse-toggle');
  panel.classList.toggle('is-open',expanded);
  toggle.setAttribute('aria-expanded',String(expanded));
  content.setAttribute('aria-hidden',String(!expanded));
  content.inert=!expanded;
}
function playlistShift(item,music,playlist){
  return targetKeyShift(music?.originalKey,item?.preferredKey||basePlaylistKey(item,music,playlist));
}
function queuePlaylistPreferenceSave(playlist){
  playlist.updatedAt=now();
  const snapshot=clone(playlist);
  pendingPlaylistPreferenceSave=pendingPlaylistPreferenceSave.catch(()=>{}).then(()=>savePlaylist(snapshot));
  pendingPlaylistPreferenceSave.then(()=>status('Preferência da playlist salva'),error=>status('Erro ao salvar playlist: '+error.message,true));
}

function status(message, error=false) { $('saveStatus').textContent=message; $('saveStatus').style.color=error?'var(--danger)':''; }
function resetKeyFeedback(){
  $('keyListeningBadge').textContent='PRONTO PARA OUVIR';
  $('keyListeningBadge').classList.remove('is-listening');
  $('keyListeningTime').textContent='00:00';
  $('keyLiveNote').textContent='—';
  $('keyLiveFrequency').textContent='Aguardando áudio';
  $('keyLiveFeedback').textContent='A nota aparece aqui enquanto você canta.';
  $('keyTunerNeedle').style.left='50%';
  for(const bar of $('keyNoteBars').children)bar.style.setProperty('--note-level','4%');
}
function updateKeyFeedback(session,pitch){
  showListeningTime(session);
  if(pitch){
    $('keyLiveNote').textContent=noteNames[pitch.pitch];
    $('keyLiveFrequency').textContent=`${pitch.frequency.toFixed(1)} Hz`;
    $('keyTunerNeedle').style.left=`${50+pitch.cents*.8}%`;
    $('keyLiveFeedback').textContent=Math.abs(pitch.cents)<10?'Nota afinada':`${Math.abs(pitch.cents)} cents ${pitch.cents<0?'abaixo':'acima'} da nota`;
  }else{
    $('keyLiveNote').textContent='—';
    $('keyLiveFrequency').textContent='Buscando nota…';
    $('keyTunerNeedle').style.left='50%';
    $('keyLiveFeedback').textContent='Cante uma nota sustentada ou toque acordes claros.';
  }
  const peak=Math.max(...analysis.chroma,1);
  [...$('keyNoteBars').children].forEach((bar,index)=>bar.style.setProperty('--note-level',`${Math.max(4,Math.round(100*analysis.chroma[index]/peak))}%`));
}
function showListeningTime(session){
  const seconds=Math.floor((analysis.elapsed+Math.min(session.duration,performance.now()-session.started))/1000);
  $('keyListeningTime').textContent=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function renderKeyResults(final=false){
  const {results,confidence}=liveEstimate(analysis);
  const container=$('keyDetectionResults');
  if(!final&&container.contains(document.activeElement))return;
  container.replaceChildren();
  if(!results.length){
    $('keyDetectionStatus').textContent=final?'Ainda não foi possível estimar o tom.':'Analisando…';
    return;
  }
  $('keyDetectionStatus').textContent=`Tom provável · ${results[0].key} · Confiança ${confidence}`;
  for(const result of results){
    const button=el('button','key-detection-choice',`${result.key} · ${result.compatibility}%`);
    button.type='button';button.title=`Aplicar ${result.key} à leitura`;
    button.onclick=()=>{
      stopKeyDetection();
      const original=state.draft.originalKey;
      if(original)setSemitones(targetKeyShift(original,result.key),result.key);
      else{
        state.draft.originalKey=result.key;
        $('keyInput').value=result.key;
        state.semitones=0;
        updateKey();renderReader();markDirty();
      }
      $('keyDetectionDialog').close();
      status(original?`Tom ${result.key} aplicado à leitura`:`Tom ${result.key} aplicado. Edite e salve para guardar.`);
    };
    container.append(button);
  }
}
function keyControls(busy=false){
  $('startKeyDetection').hidden=busy;
  $('startKeyDetection').textContent=analysis?'Recomeçar':'Iniciar escuta';
  $('extendKeyDetection').hidden=busy||!analysis;
  $('stopKeyDetection').hidden=!busy;
}
function clearAnalysis(){
  stopKeyDetection();
  analysis=null;
  resetKeyFeedback();
  keyControls();
  $('keyDetectionResults').replaceChildren();
  $('keyDetectionStatus').textContent='Cante ou toque por até 20 segundos.';
}
function stopKeyDetection(showResults=false){
  keyDetectionRequest++;
  const session=keyDetection;
  keyDetection=null;
  if(session){
    clearInterval(session.timer);
    clearTimeout(session.timeout);
    session.stream?.getTracks().forEach(track=>track.stop());
    session.context?.close().catch(()=>{});
    if(session.started!=null){
      showListeningTime(session);
      analysis.elapsed+=Math.min(session.duration,performance.now()-session.started);
      $('keyListeningBadge').textContent='ESCUTA ENCERRADA';
      $('keyListeningBadge').classList.remove('is-listening');
    }
  }
  keyControls();
  if(showResults&&analysis)renderKeyResults(true);
  else if(showResults)$('keyDetectionStatus').textContent='Escuta cancelada.';
}

function sampleAudio(session){
  const {analyser,waveform,spectrum,context}=session;
  analyser.getFloatTimeDomainData(waveform);
  analyser.getFloatFrequencyData(spectrum);
  const pitch=analyzeAudio(analysis,waveform,spectrum,context.sampleRate);
  updateKeyFeedback(session,pitch);
  if(++session.ticks%6===0)renderKeyResults();
}

async function startKeyDetection(extend=false){
  if(extend&&!analysis)return;
  if(!extend)clearAnalysis();
  if(!navigator.mediaDevices?.getUserMedia||!globalThis.AudioContext){
    $('keyDetectionStatus').textContent='Microfone indisponível. Use localhost ou HTTPS.';
    return;
  }
  const request=++keyDetectionRequest;
  const session={duration:extend?10000:20000,ticks:0};
  keyDetection=session;
  keyControls(true);
  $('keyDetectionStatus').textContent='Solicitando acesso ao microfone…';
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
    if(request!==keyDetectionRequest||!$('keyDetectionDialog').open||document.hidden){
      stream.getTracks().forEach(track=>track.stop());
      if(request===keyDetectionRequest)stopKeyDetection(true);
      return;
    }
    session.stream=stream;
    const context=session.context=new AudioContext();
    await context.resume();
    if(request!==keyDetectionRequest)return;
    const analyser=session.analyser=context.createAnalyser();
    analyser.fftSize=context.sampleRate>60000?32768:16384;
    analyser.smoothingTimeConstant=.15;
    context.createMediaStreamSource(stream).connect(analyser);
    session.spectrum=new Float32Array(analyser.frequencyBinCount);
    session.waveform=new Float32Array(analyser.fftSize);
    analysis??=createAnalysis();
    Object.assign(analysis,{pending:null,previous:null,lastRoot:null,quiet:0});
    session.started=performance.now();
    stream.getAudioTracks()[0].onended=()=>{if(keyDetection===session)stopKeyDetection(true);};
    $('keyListeningBadge').textContent='ESCUTANDO';
    $('keyListeningBadge').classList.add('is-listening');
    $('keyDetectionStatus').textContent='Analisando…';
    session.timer=setInterval(()=>sampleAudio(session),KEY_DETECTION_INTERVAL_MS);
    session.timeout=setTimeout(()=>{if(keyDetection===session)stopKeyDetection(true);},session.duration);
  }catch(error){
    if(request!==keyDetectionRequest)return;
    stopKeyDetection();
    $('keyDetectionStatus').textContent=error.name==='NotAllowedError'?'Autorize o microfone e tente novamente.':'Não foi possível iniciar o microfone.';
  }
}
function clearPlaylistMusicSearch(){$('playlistMusicSearch').value='';$('playlistSearchResults').scrollTop=0;state.selectedSearchMusicId=null;}
function show(view) {
  const leavingDraft=['editor','reader'].includes(state.view)&&!['editor','reader'].includes(view);
  if(leavingDraft&&state.dirty&&!confirm('Descartar alterações não salvas?'))return false;
  if(state.view==='reader'&&view!=='reader'){
    if($('keyDetectionDialog').open)$('keyDetectionDialog').close();
    clearAnalysis();
  }
  if(leavingDraft){
    const saved=state.musics.find(music=>music.id===state.draft?.id);
    if(!saved){state.draft=null;state.activePlaylistId=null;state.previousView='library';}
    else if(state.dirty)state.draft=clone(saved);
    state.dirty=false;state.undo=[];state.redo=[];
  }
  if(view!==state.view){
    const hadLibrarySearch=Boolean($('search').value);
    $('search').value='';clearPlaylistMusicSearch();$('shareMusicSearch').value='';
    if(view==='playlists')state.selectedPlaylistId=null;
    if(hadLibrarySearch)renderLibrary();
  }
  const enteringReader=view==='reader'&&state.view!=='reader';
  state.view=view;
  if(enteringReader){$('readerBar').classList.remove('is-open');$('readerMenuPanel').setAttribute('aria-hidden','true');$('readerMenuPanel').inert=true;$('readerMenuToggle').setAttribute('aria-expanded','false');$('readerMenuToggle').setAttribute('aria-label','Abrir controles de leitura');}
  document.body.dataset.view=view;
  for (const name of ['library','editor','reader','playlists','settings']) $(name+'View').classList.toggle('hidden',name!==view);
  if(enteringReader)window.scrollTo(0,0);
  $('viewTitle').textContent={library:'Biblioteca',editor:'Editar música',reader:'Modo leitura',playlists:'Playlists',settings:'Dados e ajustes'}[view];
  document.querySelectorAll('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.view===view));
  $('newMusic').classList.toggle('hidden',view!=='library');
  $('createPlaylist').classList.toggle('hidden',view!=='playlists');
  if(view==='library') renderLibrary();
  if(view==='playlists') renderPlaylists();
  if(view==='reader') renderReader();
  if(view==='settings'){renderShareMusicList();updatePersistence();}
  return true;
}
function markDirty() { state.dirty=true; status('Alterações não salvas'); }
function remember() { state.undo.push(clone(state.draft.sections)); if(state.undo.length>50) state.undo.shift(); state.redo=[]; markDirty(); }
function setTheme(theme) { state.settings.theme=theme; document.documentElement.dataset.theme=theme; $('themeSelect').value=theme; $('themeToggle').textContent=theme==='dark'?'☀':'☾'; }
function setLibraryLayout(layout){
  state.libraryLayout=['cards','compact','tiles'].includes(layout)?layout:'cards';
  state.settings.libraryLayout=state.libraryLayout;
  $('musicList').dataset.layout=state.libraryLayout;
  document.querySelectorAll('[data-library-layout]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryLayout===state.libraryLayout)));
}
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
  renderLibrary();if(state.view==='playlists')renderPlaylists();if(state.view==='settings')renderShareMusicList();
}
function renderShareMusicList(){
  const query=$('shareMusicSearch').value.trim(),results=searchMusics(state.musics,query),container=$('shareMusicResults');container.replaceChildren();
  $('shareMusicCount').textContent=state.musics.length?`${results.length} ${results.length===1?'música encontrada':'músicas encontradas'}`:'Nenhuma música salva na Biblioteca.';
  for(const {music,match} of results){
    const row=el('div','share-music-row'),info=el('div','share-music-info');
    info.append(el('strong','',music.title),el('small','',music.originalArtist||'Artista não informado'));
    if(query&&match.excerpt)info.append(el('span','share-music-excerpt',match.excerpt));
    const share=el('button','primary share-music-button','↗ Compartilhar');share.type='button';share.setAttribute('aria-label',`Compartilhar ${music.title}`);share.onclick=()=>exportSingleMusic(music);
    row.append(info,share);container.append(row);
  }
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
    const card=el('article','music-card');card.dataset.musicId=music.id;card.title='Segure para adicionar a uma playlist';
    const read=el('button','music-open');read.type='button';read.setAttribute('aria-label',`Ler ${music.title}`);read.onclick=()=>editMusic(music.id,'reader');
    const top=el('div','card-top'),kind=el('span',music.favorite?'':'card-clef',music.favorite?'★ Favorita':'𝄞');if(!music.favorite)kind.setAttribute('aria-hidden','true');top.append(el('span','',labelKey(music.originalKey)),kind);
    read.append(top,el('h3','',music.title),el('p','',music.originalArtist||'Artista não informado'));
    const match=matches.get(music.id);
    if(query&&match?.excerpt)read.append(el('p','music-match',`${match.matchType==='letra'?'Trecho da letra':'Prévia'}: ${match.excerpt}`));
    const actions=el('div','music-card-actions');
    const readAction=el('button','music-read-button');readAction.type='button';readAction.setAttribute('aria-label',`Ler cifra de ${music.title}`);readAction.innerHTML='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg><span>Ler cifra</span>';readAction.onclick=()=>editMusic(music.id,'reader');
    const edit=el('button','music-edit');edit.type='button';edit.setAttribute('aria-label',`Editar ${music.title}`);edit.innerHTML='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m4 20 4.5-1 10.8-10.8a2.1 2.1 0 0 0-3-3L5.5 16 4 20Z"/><path d="m14.5 6.5 3 3"/></svg><span>Editar</span>';edit.onclick=()=>editMusic(music.id,'editor');
    actions.append(readAction,edit);card.append(read,actions);$('musicList').append(card);
  }
  if(state.musics.length && !items.length) $('musicList').append(el('p','helper','Nenhuma música corresponde à busca.'));
}
const selectedPlaylist=()=>state.playlists.find(item=>item.id===state.selectedPlaylistId);
const activePlaylist=()=>state.playlists.find(item=>item.id===state.activePlaylistId);
const readerReturnView=()=>activePlaylist()?'playlists':state.previousView==='editor'?'editor':'library';
function addMusicToPlaylist(music,playlist){
  if(!music||!playlist||playlist.items.some(item=>item.musicId===music.id))return false;
  const entry={id:makeId(),musicId:music.id},voice=playlistSingerLabel(playlist);
  if(voice==='Misto'||voice==='Sem cantor')entry.singerName='';
  else if(voice!==playlist.defaultSingerName)entry.singerName=voice;
  playlist.items.push(entry);persistPlaylist(playlist);
  return true;
}
function openAddToPlaylist(musicId){
  const music=state.musics.find(item=>item.id===musicId);if(!music)return;
  $('addToPlaylistMusic').textContent=music.title;
  const options=$('addToPlaylistOptions');options.replaceChildren();
  for(const playlist of state.playlists){
    const added=playlist.items.some(item=>item.musicId===music.id);
    const button=el('button','add-to-playlist-option');button.type='button';button.disabled=added;
    button.append(el('strong','',playlist.name),el('small','',added?'Música já adicionada':`${playlist.items.length} ${playlist.items.length===1?'música':'músicas'}`));
    button.onclick=()=>{if(addMusicToPlaylist(music,playlist))$('addToPlaylistDialog').close();};options.append(button);
  }
  const create=el('button','add-to-playlist-option add-to-playlist-create','+ Criar playlist com esta música');create.type='button';
  create.onclick=()=>{const playlist={id:makeId(),name:availableName('Nova playlist',state.playlists),order:nextPlaylistOrder(),items:[],createdAt:now(),updatedAt:now()};addMusicToPlaylist(music,playlist);$('addToPlaylistDialog').close();};
  options.append(create);$('addToPlaylistDialog').showModal();
}
function enableLibraryHold(){
  const container=$('musicList');let gesture=null,suppressClickUntil=0;
  container.addEventListener('click',event=>{if(Date.now()<suppressClickUntil&&event.target.closest('.music-card')){event.preventDefault();event.stopImmediatePropagation();}},true);
  container.addEventListener('contextmenu',event=>{if(event.target.closest('.music-card'))event.preventDefault();});
  container.addEventListener('pointerdown',event=>{
    if(event.button!==0||gesture||event.target.closest('.music-card-actions'))return;
    const card=event.target.closest('.music-card');if(!card||!container.contains(card))return;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,fired:false,timer:setTimeout(()=>{
      if(!gesture)return;
      const musicId=card.dataset.musicId;gesture.timer=null;gesture.fired=true;openAddToPlaylist(musicId);
    },430)};
  });
  window.addEventListener('pointermove',event=>{if(gesture?.id===event.pointerId&&!gesture.fired&&Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>10){clearTimeout(gesture.timer);gesture=null;}});
  const end=event=>{if(gesture?.id===event.pointerId){clearTimeout(gesture.timer);if(gesture.fired)suppressClickUntil=Date.now()+250;gesture=null;}};
  window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
}
function renderPlaylistMusicSearch(){
  const query=$('playlistMusicSearch').value.trim(),results=searchMusics(state.musics,query),container=$('playlistSearchResults'),scrollTop=container.scrollTop;container.replaceChildren();
  $('playlistSearchCount').textContent=state.musics.length?`${results.length} ${results.length===1?'música encontrada':'músicas encontradas'}`:'A Biblioteca está vazia. Adicione músicas primeiro.';
  for(const {music,match} of results){
    const button=el('button','playlist-search-result'+(music.id===state.selectedSearchMusicId?' active':''));button.type='button';
    button.append(el('strong','',music.title),el('small','',music.originalArtist||'Artista não informado'));
    if(match.excerpt)button.append(el('span','playlist-result-excerpt',match.excerpt));
    button.onclick=()=>{state.selectedSearchMusicId=state.selectedSearchMusicId===music.id?null:music.id;renderPlaylistMusicSearch();if(state.selectedSearchMusicId)$('playlistMusicPreview').scrollIntoView({behavior:'smooth',block:'nearest'});};container.append(button);
  }
  container.scrollTop=scrollTop;
  renderPlaylistMusicPreview(results);
}
function renderPlaylistMusicPreview(results){
  const container=$('playlistMusicPreview');container.replaceChildren();
  const result=results.find(({music})=>music.id===state.selectedSearchMusicId);
  container.classList.toggle('hidden',!result);if(!result)return;
  const {music,match}=result,playlist=selectedPlaylist(),alreadyAdded=playlist?.items.some(item=>item.musicId===music.id);
  container.append(el('span','eyebrow','PRÉVIA DA MÚSICA'),el('h4','',music.title),el('p','helper',`${music.originalArtist||'Artista não informado'} · Tom ${labelKey(music.originalKey)}`));
  const playlistVoice=playlist?playlistSingerLabel(playlist):'Sem cantor';
  if(playlistVoice!=='Misto'&&playlistVoice!=='Sem cantor'){const key=singerKey(music,playlistVoice);container.append(el('p',key?'helper':'helper missing-key-text',`${playlistVoice} · Tom ${key||labelKey(music.originalKey)}`));}
  const lines=lyrics(music),query=$('playlistMusicSearch').value.trim();
  let selected=lines.findIndex(line=>query&&normalize(line.text).includes(normalize(query)));
  if(selected<0&&query)selected=lines.findIndex(line=>normalize(query).split(' ').some(word=>normalize(line.text).includes(word)));
  const start=Math.max(0,selected-2),preview=lines.slice(start,start+8);
  if(preview.length){let section='';for(const line of preview){if(line.section!==section){section=line.section;container.append(el('strong','playlist-preview-section',section));}container.append(el('p','playlist-preview-line',line.text));}}
  else container.append(el('p','helper','Esta música ainda não tem versos.'));
  const add=el('button','primary',alreadyAdded?'Já está na playlist':'+ Adicionar à playlist');add.type='button';add.disabled=alreadyAdded;
  add.onclick=()=>{if(state.musics.some(entry=>entry.id===music.id))addMusicToPlaylist(music,playlist);};container.append(add);
}
function renderPlaylists(){
  const list=$('playlistList');list.replaceChildren();
  state.playlists.sort((a,b)=>Number.isFinite(a.order)&&Number.isFinite(b.order)?a.order-b.order:Number.isFinite(a.order)?-1:Number.isFinite(b.order)?1:a.name.localeCompare(b.name,'pt-BR'));
  $('playlistListCount').textContent=`${state.playlists.length} ${state.playlists.length===1?'playlist':'playlists'}`;
  $('playlistListEmpty').classList.toggle('hidden',state.playlists.length>0);
  for(const playlist of state.playlists){
    const button=el('button','playlist-choice'+(playlist.id===state.selectedPlaylistId?' active':''));
    button.type='button';button.dataset.dragId=playlist.id;button.setAttribute('aria-expanded',String(playlist.id===state.selectedPlaylistId));button.setAttribute('aria-controls','playlistDetail');button.title='Segure e arraste pela alça para mudar a ordem';button.append(el('strong','',playlist.name),el('small','',`${playlist.items.length} ${playlist.items.length===1?'música':'músicas'} · Cantor: ${playlistSingerLabel(playlist)}`),el('span','drag-handle','⠿'));
    button.onclick=()=>{state.selectedPlaylistId=state.selectedPlaylistId===playlist.id?null:playlist.id;clearPlaylistMusicSearch();renderPlaylists();if(matchMedia('(max-width: 850px)').matches&&state.selectedPlaylistId)setPlaylistPanel('playlistPicker',false);};list.append(button);
  }
  const playlist=selectedPlaylist();
  $('playlistPlaceholder').classList.toggle('hidden',!!playlist);$('playlistDetail').classList.toggle('hidden',!playlist);
  $('playlistPlaceholder').querySelector('h2').textContent=state.playlists.length?'Escolha uma playlist':'Monte seu repertório';
  $('playlistPlaceholder').querySelector('p').textContent=state.playlists.length?'Toque em uma playlist para ver as músicas. Toque novamente para fechar.':'Crie uma playlist e escolha músicas da Biblioteca.';
  if(!playlist)return;
  $('playlistNameInput').value=playlist.name;
  showPlaylistNameError('');
  $('playlistSummary').textContent=`${playlist.items.length} ${playlist.items.length===1?'música':'músicas'} na ordem de apresentação.`;
  const defaultSinger=$('playlistDefaultSinger');defaultSinger.replaceChildren();
  const currentVoice=playlistSingerLabel(playlist);
  if(currentVoice==='Misto'){const mixed=el('option','','Misto');mixed.value='__mixed';mixed.disabled=true;defaultSinger.append(mixed);}
  const noDefault=el('option','','Sem cantor');noDefault.value='';defaultSinger.append(noDefault);
  for(const name of singerNames()){const option=el('option','',name);option.value=name;defaultSinger.append(option);}
  defaultSinger.value=currentVoice==='Misto'?'__mixed':currentVoice==='Sem cantor'?'':currentVoice;
  defaultSinger.onchange=()=>{const name=defaultSinger.value;if(name==='__mixed')return;playlist.defaultSingerName=name||null;for(const item of playlist.items){delete item.singerName;item.preferredKey=null;}persistPlaylist(playlist);};
  $('readPlaylist').disabled=!playlist.items.length;
  renderPlaylistMusicSearch();
  const rows=$('playlistItems');rows.replaceChildren();$('playlistItemsEmpty').classList.toggle('hidden',playlist.items.length>0);
  playlist.items.forEach((item,index)=>{
    const music=state.musics.find(entry=>entry.id===item.musicId);
    const row=el('div','playlist-item');row.dataset.dragId=item.id;row.title='Segure e arraste para mudar a ordem';
    const info=el('div','playlist-item-info');
    const handle=el('span','drag-handle');handle.append(el('span','playlist-number',String(index+1)),el('span','','⠿'));handle.title='Segure e arraste para ordenar';handle.setAttribute('role','img');handle.setAttribute('aria-label',`Música ${index+1}. Segure e arraste para ordenar`);
    const remove=el('button','playlist-item-remove danger','×');remove.type='button';remove.title=`Remover ${music?.title||'música'} da playlist`;remove.setAttribute('aria-label',remove.title);remove.onclick=()=>{playlist.items.splice(index,1);persistPlaylist(playlist);};
    info.append(handle,el('strong','',music?.title||'Música indisponível'),el('small','',music?.originalArtist||''),remove);
    const performer=el('label','playlist-singer');performer.append(el('span','','Cantor'));
    const singerSelect=el('select');singerSelect.setAttribute('aria-label',`Cantor de ${music?.title||'música'} nesta playlist`);
    const byDefault=el('option','',playlist.defaultSingerName?`Padrão: ${playlist.defaultSingerName}`:'Padrão da playlist');byDefault.value='__default';singerSelect.append(byDefault);
    const noSinger=el('option','','Sem cantor');noSinger.value='';singerSelect.append(noSinger);
    for(const name of singerNames()){const option=el('option','',name);option.value=name;singerSelect.append(option);}
    singerSelect.value=item.singerName===undefined?'__default':item.singerName||'';
    singerSelect.onchange=()=>{if(singerSelect.value==='__default')delete item.singerName;else item.singerName=singerSelect.value;item.preferredKey=null;persistPlaylist(playlist);};
    performer.append(singerSelect);
    const assignedName=singerName(item,playlist),assignedKey=singerKey(music,assignedName);
    if(assignedName&&!assignedKey){singerSelect.classList.add('missing-key');singerSelect.title=`${assignedName} ainda não tem tom cadastrado nesta música`;}
    const tone=el('label','playlist-tone');tone.append(el('span','','Tom ao tocar'));
    const select=el('select');select.setAttribute('aria-label',`Tom de ${music?.title||'música'} nesta playlist`);
    const original=el('option','',assignedKey?`${assignedKey} · ${assignedName}`:`${labelKey(music?.originalKey)} · Original`);original.value='';select.append(original);
    if(assignedKey&&assignedKey!==music?.originalKey){const raw=el('option','',`${labelKey(music?.originalKey)} · Original`);raw.value='__original';select.append(raw);}
    if(music?.originalKey){for(let shift=1;shift<12;shift++){const option=el('option','',shiftKey(music.originalKey,shift));option.value=String(shift);select.append(option);}}
    const savedShift=playlistShift(item,music,playlist);
    select.value=item.preferredKey?(savedShift?String(savedShift):assignedKey&&assignedKey!==music?.originalKey?'__original':''):'';select.disabled=!music?.originalKey;
    select.onchange=()=>{
      item.preferredKey=select.value==='__original'?music.originalKey:select.value?shiftKey(music.originalKey,Number(select.value)):null;
      if(state.activePlaylistId===playlist.id&&playlist.items[state.playlistItemIndex]?.id===item.id&&state.draft?.id===music.id){state.semitones=playlistShift(item,music,playlist);updateKey();}
      persistPlaylist(playlist);
    };
    tone.append(select);
    if(assignedName&&!assignedKey){select.classList.add('missing-key');select.title=`Usando o tom original; cadastre o tom de ${assignedName} na música`;}
    const actions=el('div','playlist-item-actions');
    const up=el('button','','↑');up.type='button';up.disabled=index===0;up.setAttribute('aria-label',`Subir ${music?.title||'música'}`);up.onclick=()=>movePlaylistItem(index,-1);
    const down=el('button','','↓');down.type='button';down.disabled=index===playlist.items.length-1;down.setAttribute('aria-label',`Descer ${music?.title||'música'}`);down.onclick=()=>movePlaylistItem(index,1);
    actions.append(up,down);row.append(info,performer,tone,actions);rows.append(row);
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
  clearAnalysis();
  const source=state.musics.find(music=>music.id===id);
  state.draft=source?clone(source):newMusic();
  state.detectedReadingKey=null;
  state.draft.singerKeys ||= [];
  state.semitones=sourceView==='playlists'?playlistShift(activePlaylist()?.items[state.playlistItemIndex],state.draft,activePlaylist()):0;
  if(sourceView==='playlists')state.fontSize=playlistFontSize(activePlaylist());
  state.dirty=false; state.undo=[]; state.redo=[];
  $('quickLyrics').value='';$('importText').value='';$('importPreview').replaceChildren();$('applyImport').disabled=true;state.parsed=null;
  $('singerNameInput').value='';$('singerKeyError').textContent='';
  $('titleInput').value=state.draft.title; $('artistInput').value=state.draft.originalArtist; $('keyInput').value=state.draft.originalKey;
  $('genresInput').value=state.draft.genres.join(', '); $('tagsInput').value=state.draft.tags.join(', ');
  $('bpmInput').value=state.draft.bpm||''; $('favoriteInput').checked=state.draft.favorite;
  state.page=0;state.previousView=sourceView;
  if(sourceView!=='playlists')state.activePlaylistId=null;
  if(destination==='reader'&&!preserveReaderMode){state.readerMode='page';setReaderMenu(false);}
  updateKey();
  if(destination==='editor'){renderSingerKeys();renderSections();}
  show(destination);status(destination==='reader'?'Pronto para leitura':'Pronto para editar');
}
function collectFields() {
  state.draft.title=$('titleInput').value.trim(); state.draft.originalArtist=$('artistInput').value.trim(); state.draft.originalKey=$('keyInput').value;
  state.draft.genres=$('genresInput').value.split(',').map(x=>x.trim()).filter(Boolean); state.draft.tags=$('tagsInput').value.split(',').map(x=>x.trim()).filter(Boolean);
  state.draft.bpm=$('bpmInput').value?Number($('bpmInput').value):null; state.draft.favorite=$('favoriteInput').checked;
}
async function persistDraft() {
  collectFields(); if(!state.draft.title){alert('Informe o título da música.');$('titleInput').focus();return false;}
  if(state.draft.singerKeys.some(entry=>entry.key.endsWith('m')!==state.draft.originalKey.endsWith('m'))){alert('Confira os tons por cantor após alterar o tom original.');return false;}
  state.draft.updatedAt=now();
  try { await saveMusic(state.draft); state.dirty=false; status('Salvo neste navegador'); await refresh(); return true; }
  catch(error){status('Erro ao salvar: '+error.message,true);alert('Não foi possível salvar a música. Exporte um backup se o problema continuar.');return false;}
}
function currentReadingKey(){const original=state.draft?.originalKey||'',shifted=shiftKey(original,state.semitones),playlist=activePlaylist(),item=playlist?.items[state.playlistItemIndex];const chosen=item?.musicId===state.draft?.id?(item.preferredKey||basePlaylistKey(item,state.draft,playlist)):null;return state.detectedReadingKey||(chosen&&targetKeyShift(original,chosen)===normalizedShift(state.semitones)?chosen:shifted);}
function updateKey() { const key=state.draft?.originalKey||''; $('currentKey').textContent=labelKey(shiftKey(key,state.semitones)); $('readerKey').textContent=labelKey(currentReadingKey());$('readerOriginalKey').textContent=`Original: ${labelKey(key)}`;$('readerUseOriginal').disabled=!key||normalizedShift(state.semitones)===0; }
function fillSingerKeyOptions(select,current=''){
  select.replaceChildren();const original=$('keyInput').value;
  if(!original){select.append(el('option','','Defina o tom original'));select.disabled=true;return;}
  select.disabled=false;
  for(let shift=0;shift<12;shift++){const key=shiftKey(original,shift),option=el('option','',key);option.value=key;select.append(option);}
  if(current&&!Array.from(select.options).some(option=>option.value===current)){const option=el('option','',current);option.value=current;select.append(option);}
  select.value=current||original;
}
function renderSingerKeys(){
  const list=$('singerKeysList');list.replaceChildren();
  const suggestions=$('singerNameSuggestions');suggestions.replaceChildren();for(const name of singerNames()){const option=el('option');option.value=name;suggestions.append(option);}
  for(const entry of state.draft.singerKeys){
    const row=el('div','singer-key-row');row.append(el('strong','',entry.name));
    const select=el('select');select.setAttribute('aria-label',`Tom de ${entry.name}`);fillSingerKeyOptions(select,entry.key);select.onchange=()=>{entry.key=select.value;markDirty();};
    const remove=el('button','danger','×');remove.type='button';remove.title=`Remover ${entry.name}`;remove.setAttribute('aria-label',`Remover cantor ${entry.name} desta música`);remove.onclick=()=>{state.draft.singerKeys=state.draft.singerKeys.filter(item=>item!==entry);markDirty();renderSingerKeys();};
    row.append(select,remove);list.append(row);
  }
  if(!state.draft.singerKeys.length)list.append(el('p','helper','Nenhum tom por cantor cadastrado nesta música.'));
  fillSingerKeyOptions($('singerKeyInput'));
}
function offsetLabel(text,offset) { return text ? `Posição ${offset+1} · ${text.slice(Math.max(0,offset-8),offset+12)}` : 'Linha instrumental'; }

function makeChordLine(line,group=null) {
  const row=el('div','reader-line');
  if(group){row.classList.add('reader-repeat-group');if(group.start)row.classList.add('reader-repeat-start');if(group.end)row.classList.add('reader-repeat-end');}
  const finish=()=>{if(line.repeatCount>=2)row.append(el('span','reader-repeat',`${line.repeatCount}×`));if(group?.end)row.append(el('span','reader-repeat reader-repeat-range-label',`Trecho ${group.number?group.number+' · ':''}${group.count}×`));return row;};
  const key=currentReadingKey();
  const chordText=chords=>chords.map(chord=>transposeChord(chord.symbol,state.semitones,key)).join(' ');
  if(!line.text.trim()){
    if(!line.chords.length){row.classList.add('reader-blank');row.append(el('span','','\u00a0'));return finish();}
    row.classList.add('reader-instrumental');
    for(const chord of line.chords){const cell=el('span','chord-cell');cell.append(el('span','chord-symbol',chordText([chord])));row.append(cell);}
    return finish();
  }
  const addCell=(text,chords,free=false)=>{const cell=el('span',free?'chord-cell reader-gap-cell':'chord-cell');cell.append(el('span','chord-symbol',chordText(chords)||'\u00a0'),el('span','',text||'\u00a0'));row.append(cell);return cell;};
  let lastWord=null;
  for(const match of line.text.matchAll(/\S+|\s+/g)){
    const start=match.index,end=start+match[0].length;
    if(!/^\s/.test(match[0])){
      lastWord=addCell(match[0],line.chords.filter(chord=>chord.offset>=start&&chord.offset<end));
      continue;
    }
    const gapChords=line.chords.filter(chord=>chord.offset>=start&&(chord.offset<end||end===line.text.length&&chord.offset===end));
    if(!gapChords.length){if(lastWord)lastWord.lastChild.textContent+=match[0];else addCell(match[0],[],true);continue;}
    const positions=[...new Set([start,...gapChords.map(chord=>chord.offset),end])].sort((a,b)=>a-b);
    for(let i=0;i<positions.length;i++){
      const offset=positions[i],next=positions[i+1]??offset;
      if(offset===end&&!gapChords.some(chord=>chord.offset===end))continue;
      addCell(line.text.slice(offset,next),gapChords.filter(chord=>chord.offset===offset),true);
    }
    lastWord=null;
  }
  if(!line.text.endsWith(' ')&&line.chords.some(chord=>chord.offset===line.text.length))addCell('\u00a0',line.chords.filter(chord=>chord.offset===line.text.length),true);
  return finish();
}
function editableRepeatRanges(section){
  if(!section.repeatRanges){section.repeatRanges=section.repeatRange?[section.repeatRange]:[];delete section.repeatRange;}
  return section.repeatRanges;
}
function removeLineFromRepeats(section,lineIndex){
  const kept=[];
  for(const range of editableRepeatRanges(section)){
    const [from,to]=repeatBounds(section,range);
    if(lineIndex>=from&&lineIndex<=to){
      if(to-from<2)continue;
      if(lineIndex===from)range.fromLineId=section.lines[from+1].id;
      if(lineIndex===to)range.toLineId=section.lines[to-1].id;
    }
    kept.push(range);
  }
  section.repeatRanges=kept;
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
    const wholeRepeat=el('div','section-repeat-editor section-whole-repeat');
    if(!section.repeatCount){
      const addWhole=el('button','','↻ Repetir seção');addWhole.type='button';addWhole.onclick=()=>{remember();section.repeatCount=2;delete section.repeatRange;delete section.repeatRanges;renderSections();};wholeRepeat.append(addWhole);
    }else{
      const control=el('div','section-repeat-count');
      const down=el('button','','−');down.type='button';down.disabled=section.repeatCount<=2;down.setAttribute('aria-label',`Diminuir repetições de ${section.title}`);down.onclick=()=>{remember();section.repeatCount--;renderSections();};
      const count=el('strong','',`${section.repeatCount}×`);
      const up=el('button','','+');up.type='button';up.disabled=section.repeatCount>=99;up.setAttribute('aria-label',`Aumentar repetições de ${section.title}`);up.onclick=()=>{remember();section.repeatCount++;renderSections();};
      const removeWhole=el('button','danger repeat-remove','× Remover repetição');removeWhole.type='button';removeWhole.onclick=()=>{remember();delete section.repeatCount;renderSections();};
      control.append(down,count,up);wholeRepeat.append(el('strong','section-repeat-title','↻ Seção inteira'),control,removeWhole);
    }
    body.append(wholeRepeat);
    if(section.lines.length>1){
      const repeatEditor=el('div','section-repeat-editor section-range-editor'),ranges=repeatRanges(section);
      if(!ranges.length){
        const addRepeat=el('button','','↻ Repetir trecho');addRepeat.type='button';addRepeat.onclick=()=>{remember();delete section.repeatCount;editableRepeatRanges(section).push(nextRepeatPair(section));renderSections();};repeatEditor.append(addRepeat);
      }else{
        repeatEditor.append(el('strong','section-repeat-title','↻ Trechos repetidos'));
        const lineOption=(line,index)=>`${index+1}. ${(line.text.trim()||'Linha instrumental').slice(0,34)}`;
        ranges.forEach((range,rangeIndex)=>{
          const card=el('div','repeat-range-card');card.append(el('strong','repeat-range-heading',`Trecho ${rangeIndex+1}`));
          const startLabel=el('label','','De'),startSelect=el('select');startSelect.setAttribute('aria-label',`Início do trecho ${rangeIndex+1} em ${section.title}`);
          const endLabel=el('label','','Até'),endSelect=el('select');endSelect.setAttribute('aria-label',`Fim do trecho ${rangeIndex+1} em ${section.title}`);
          section.lines.forEach((line,index)=>{if(index<section.lines.length-1){const option=el('option','',lineOption(line,index));option.value=line.id;startSelect.append(option);}if(index>0){const option=el('option','',lineOption(line,index));option.value=line.id;endSelect.append(option);}});
          startSelect.value=range.fromLineId;endSelect.value=range.toLineId;
          const changeRange=(field,value,select)=>{const candidate={...range,[field]:value};if(!validRepeatRange(section,candidate,rangeIndex)){select.value=range[field];status('Escolha pelo menos dois versos sem sobrepor outro trecho.',true);return;}remember();Object.assign(range,candidate);renderSections();};
          startSelect.onchange=()=>changeRange('fromLineId',startSelect.value,startSelect);
          endSelect.onchange=()=>changeRange('toLineId',endSelect.value,endSelect);
          startLabel.append(startSelect);endLabel.append(endSelect);
          const countControl=el('div','section-repeat-count');
          const down=el('button','','−');down.type='button';down.setAttribute('aria-label',`Diminuir repetições do trecho ${rangeIndex+1}`);down.disabled=range.count<=2;down.onclick=()=>{remember();range.count--;renderSections();};
          const count=el('strong','',`${range.count}×`);
          const up=el('button','','+');up.type='button';up.setAttribute('aria-label',`Aumentar repetições do trecho ${rangeIndex+1}`);up.disabled=range.count>=99;up.onclick=()=>{remember();range.count++;renderSections();};
          countControl.append(down,count,up);
          const removeRepeat=el('button','danger repeat-remove','× Remover repetição');removeRepeat.type='button';removeRepeat.setAttribute('aria-label',`Remover repetição do trecho ${rangeIndex+1} em ${section.title}`);removeRepeat.onclick=()=>{remember();editableRepeatRanges(section).splice(rangeIndex,1);renderSections();};
          card.append(startLabel,endLabel,countControl,removeRepeat);repeatEditor.append(card);
        });
        const addAnother=el('button','repeat-add','+ Outro trecho');addAnother.type='button';addAnother.disabled=!nextRepeatPair(section);addAnother.onclick=()=>{remember();editableRepeatRanges(section).push(nextRepeatPair(section));renderSections();};repeatEditor.append(addAnother);
      }
      body.append(repeatEditor);
    }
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
      const actions=el('div','line-actions'),repeat=el('div','line-repeat-controls');
      const repeatCount=line.repeatCount||1;
      const decrease=el('button','','−');decrease.type='button';decrease.title='Diminuir repetições';decrease.setAttribute('aria-label',`Diminuir repetições do verso ${lineIndex+1}`);decrease.disabled=repeatCount<=1;decrease.onclick=()=>{remember();if(repeatCount===2)delete line.repeatCount;else line.repeatCount=repeatCount-1;renderSections();};
      const count=el('span','line-repeat-count',`${repeatCount}×`);count.title='Vezes que o verso é tocado';
      const increase=el('button','','+');increase.type='button';increase.title='Aumentar repetições';increase.setAttribute('aria-label',`Aumentar repetições do verso ${lineIndex+1}`);increase.disabled=repeatCount>=99;increase.onclick=()=>{remember();line.repeatCount=repeatCount+1;renderSections();};
      repeat.append(decrease,count,increase);
      const addSpace=el('button','','+ Espaço');addSpace.type='button';addSpace.title='Adicionar espaços para acorde de passagem';addSpace.setAttribute('aria-label',`Adicionar quatro espaços ao final do verso ${lineIndex+1}`);addSpace.onclick=()=>{remember();line.text+='    ';renderSections();status('Espaço livre adicionado ao verso');};
      const add=el('button','','+ Verso');add.setAttribute('aria-label',`Adicionar verso após linha ${lineIndex+1}`);add.onclick=()=>{remember();section.lines.splice(lineIndex+1,0,{id:makeId(),text:'',chords:[]});renderSections();};
      const del=el('button','danger','×');del.title='Excluir verso';del.setAttribute('aria-label',`Excluir verso ${lineIndex+1}`);del.onclick=()=>{if(line.text||line.chords.length)if(!confirm('Excluir este verso e seus acordes?'))return;remember();removeLineFromRepeats(section,lineIndex);section.lines.splice(lineIndex,1);renderSections();};actions.append(repeat,addSpace,add,del);item.append(actions);body.append(item);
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
function setSemitones(value,detectedKey=null) {
  state.semitones=value;state.detectedReadingKey=detectedKey;updateKey();
  if(state.view==='editor')renderSections();
  if(state.view==='reader'){
    const playlist=activePlaylist(),item=playlist?.items[state.playlistItemIndex];
    if(item?.musicId===state.draft?.id&&state.draft.originalKey){
      const targetKey=detectedKey||shiftKey(state.draft.originalKey,normalizedShift(value));
      const baseKey=basePlaylistKey(item,state.draft,playlist);
      const preferredKey=detectedKey?(targetKey===baseKey?null:targetKey):targetKeyShift(state.draft.originalKey,targetKey)===targetKeyShift(state.draft.originalKey,baseKey)?null:targetKey;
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
  $('readerBar').classList.toggle('is-open',expanded);
  $('readerMenuPanel').setAttribute('aria-hidden',String(!expanded));
  $('readerMenuPanel').inert=!expanded;
  $('readerMenuToggle').setAttribute('aria-expanded',String(expanded));
  $('readerMenuToggle').setAttribute('aria-label',expanded?'Fechar controles de leitura':'Abrir controles de leitura');
}
function readerMusicOrder(){
  const playlist=activePlaylist();
  if(playlist)return playlist.items.map(item=>item.musicId).filter(id=>state.musics.some(music=>music.id===id));
  if(state.draft&&state.libraryOrder.includes(state.draft.id))return state.libraryOrder;
  return [...state.musics].sort((a,b)=>a.title.localeCompare(b.title,'pt-BR')).map(music=>music.id);
}
function readerMusicIndex(order){return activePlaylist()?state.playlistItemIndex:order.indexOf(state.draft?.id);}
function updateTransport(){
  const scrolling=state.readerLayout==='scroll';
  const modes={page:scrolling?['Rolagem','↑ Tela','Tela ↓']:['Páginas','← Página','Página →'],music:['Músicas','← Música','Música →'],key:['Tom','− Semitom','+ Semitom'],font:['Fonte','A−','A+']};
  const [label,left,right]=modes[state.readerMode];
  const order=readerMusicOrder(),musicIndex=readerMusicIndex(order);
  const previousMusic=Boolean(activePlaylist()&&musicIndex>0),nextMusic=Boolean(activePlaylist()&&musicIndex>=0&&musicIndex<order.length-1);
  const atStart=scrolling?window.scrollY<=2:state.page===0;
  const atEnd=scrolling?window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-12:state.page>=state.pages.length-1;
  $('readerModeLabel').textContent=label;
  $('transportLeft').textContent=state.readerMode==='page'&&atStart&&previousMusic?'← Música':left;
  $('transportRight').textContent=state.readerMode==='page'&&atEnd&&nextMusic?'Música →':right;
  $('transportLeft').disabled=!state.draft||(state.readerMode==='page'&&atStart&&!previousMusic)||(state.readerMode==='music'&&musicIndex<=0)||(state.readerMode==='font'&&state.fontSize<=16);
  $('transportRight').disabled=!state.draft||(state.readerMode==='page'&&atEnd&&!nextMusic)||(state.readerMode==='music'&&(musicIndex<0||musicIndex>=order.length-1))||(state.readerMode==='font'&&state.fontSize>=40);
  const labels={page:scrolling?['Rolar para cima','Rolar para baixo']:['Página anterior','Próxima página'],music:['Música anterior','Próxima música'],key:['Descer semitom','Subir semitom'],font:['Diminuir fonte','Aumentar fonte']};
  $('transportLeft').setAttribute('aria-label',state.readerMode==='page'&&atStart&&previousMusic?'Música anterior':labels[state.readerMode][0]);
  $('transportRight').setAttribute('aria-label',state.readerMode==='page'&&atEnd&&nextMusic?'Próxima música':labels[state.readerMode][1]);
  $('transportMode').setAttribute('aria-label',`Modo atual: ${label}. Alternar modo`);
}
function cycleReaderMode(){state.readerMode=READER_MODES[(READER_MODES.indexOf(state.readerMode)+1)%READER_MODES.length];updateTransport();}
function toggleReaderLayout(){
  const sectionId=state.readerLayout==='pages'?state.pages[state.page]?.sectionId:[...document.querySelectorAll('.reader-scroll-section')].filter(section=>section.getBoundingClientRect().top<window.innerHeight*.4).at(-1)?.dataset.sectionId;
  state.readerLayout=state.readerLayout==='pages'?'scroll':'pages';state.settings.readerLayout=state.readerLayout;
  setSetting('readerLayout',state.readerLayout).catch(error=>status('Erro ao salvar modo de leitura: '+error.message,true));
  if(state.readerLayout==='pages')window.scrollTo(0,0);
  state.page=0;renderReader();
  if(sectionId&&state.readerLayout==='scroll')requestAnimationFrame(()=>{[...document.querySelectorAll('.reader-scroll-section')].find(section=>section.dataset.sectionId===sectionId)?.scrollIntoView({block:'start'});updateTransport();});
  else if(sectionId&&state.readerLayout==='pages'){const index=state.pages.findIndex(page=>page.sectionId===sectionId);if(index>=0){state.page=index;showPage();}}
}
function transportAction(delta){
  if(!state.draft)return;
  if(state.readerMode==='page'){
    if(state.readerLayout==='scroll'){
      const atEdge=delta>0?window.scrollY+window.innerHeight>=document.documentElement.scrollHeight-12:window.scrollY<=2;
      if(atEdge&&activePlaylist())changeReaderMusic(delta,delta<0);
      else window.scrollBy({top:delta*Math.max(180,Math.round((window.innerHeight-$('readerTransport').offsetHeight)*.78)),behavior:'smooth'});
    }else if((delta>0&&state.page===state.pages.length-1||delta<0&&state.page===0)&&activePlaylist())changeReaderMusic(delta,delta<0);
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
  if(state.readerLayout==='scroll')requestAnimationFrame(()=>{window.scrollTo({top:lastPage?document.documentElement.scrollHeight:0});updateTransport();});
  else if(lastPage){state.page=state.pages.length-1;showPage();}
}

const hasReaderContent=line=>Boolean(line.text.trim()||line.chords.length);
function trimReaderLines(lines){
  const first=lines.findIndex(hasReaderContent);
  if(first<0)return [];
  let last=lines.length-1;
  while(last>first&&!hasReaderContent(lines[last]))last--;
  return lines.slice(first,last+1);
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
  const returnLabel=returnView==='editor'?'Editor':returnView==='playlists'?'Playlists':'Biblioteca';
  $('readerBack').title=`Voltar a ${returnLabel}`;$('readerBack').setAttribute('aria-label',`Voltar a ${returnLabel}`);
  const mobileDestination=activePlaylist()?'Playlists':'Biblioteca';
  $('mobileReaderBack').textContent=`← ${mobileDestination}`;
  $('mobileReaderBack').setAttribute('aria-label',`Voltar para ${mobileDestination}`);
  const playlist=activePlaylist(),title=state.draft.title||'Música sem título';
  $('readerTitle').replaceChildren(document.createTextNode(title));
  if(playlist)$('readerTitle').append(el('span','reader-playlist-name',` · ${playlist.name}`));
  const activeSinger=playlist?singerName(playlist.items[state.playlistItemIndex],playlist):'';
  $('readerArtist').textContent=playlist?`${state.draft.originalArtist||'Artista não informado'} · Música ${state.playlistItemIndex+1} de ${playlist.items.length}${activeSinger?` · Voz: ${activeSinger}`:''}`:state.draft.originalArtist||'';
  const scrolling=state.readerLayout==='scroll',layoutToggle=$('readerLayoutToggle');
  layoutToggle.classList.toggle('is-active',scrolling);layoutToggle.setAttribute('aria-pressed',String(scrolling));
  layoutToggle.title=scrolling?'Voltar à leitura por páginas':'Ativar rolagem contínua';layoutToggle.setAttribute('aria-label',layoutToggle.title);
  updateKey();
  const page=$('readerPage');page.style.fontSize=state.fontSize+'px';page.style.minHeight='180px';page.replaceChildren();
  page.classList.toggle('reader-scroll-page',scrolling);
  if(scrolling){
    page.classList.remove('reader-intro-page');page.style.height='auto';state.pages=[];state.page=0;
    for(const section of state.draft.sections){const block=el('section','reader-scroll-section');block.dataset.sectionId=section.id;block.append(...pageContents({sectionId:section.id,title:section.title,lines:section.lines,continuation:0}));page.append(block);}
    if(!state.draft.sections.length)page.append(el('p','helper','Esta música ainda não tem versos.'));
    const original=state.draft.originalKey;
    $('readerPageMeta').textContent=`Rolagem contínua${playlist&&original?` · Tom ${currentReadingKey()} (original ${original})`:''}`;
    updateTransport();return;
  }
  const transportTop=$('readerTransport').getBoundingClientRect().top;
  const closedPageTop=page.getBoundingClientRect().top-$('readerMenuPanel').getBoundingClientRect().height;
  page.style.height=Math.max(180,transportTop-closedPageTop-20)+'px';
  const previousSection=state.pages[state.page]?.sectionId;
  state.pages=[];
  for(const section of state.draft.sections){
    const readableLines=trimReaderLines(section.lines);
    if(!readableLines.length)continue;
    let current={sectionId:section.id,title:section.title,lines:[],continuation:0};
    for(const line of readableLines){
      const trial=[...current.lines,line];
      if(current.lines.length && !fitsPage(page,current,trial)){
        if(!hasReaderContent(line))continue;
        if(current.lines.some(hasReaderContent))state.pages.push(current);
        current={sectionId:section.id,title:section.title,lines:[line],continuation:state.pages.at(-1)?.sectionId===section.id?state.pages.at(-1).continuation+1:0};
      }
      else current.lines=trial;
    }
    if(current.lines.some(hasReaderContent))state.pages.push(current);
  }
  if(!state.pages.length)state.pages=[{sectionId:'empty',title:'Sem seção',lines:[],continuation:0}];
  if(previousSection && !state.pages[state.page])state.page=Math.max(0,state.pages.findIndex(p=>p.sectionId===previousSection));
  state.page=Math.min(state.page,state.pages.length-1);showPage();
}
function isIntroPage(item){return item.continuation===0&&/^(intro|introducao)(\b|$)/.test(normalize(item.title));}
function pageContents(item,lines=item.lines){
  const section=state.draft.sections.find(section=>section.id===item.sectionId),ranges=section?repeatRanges(section):[];
  let heading;
  if(isIntroPage(item)){
    heading=el('div','reader-intro-heading');
    heading.append(el('span','eyebrow','CIFRA'),el('h2','reader-intro-song',state.draft.title||'Música sem título'));
    if(state.draft.originalArtist)heading.append(el('p','reader-intro-artist',state.draft.originalArtist));
    heading.append(el('span','reader-intro-label',item.title));
  }else heading=el('h2','',item.title+(item.continuation?` · continuação ${item.continuation+1}`:''));
  if(section?.repeatCount>=2)heading.append(el('span','reader-repeat reader-section-repeat',`Trecho ${section.repeatCount}×`));
  return [heading,...lines.map(line=>{const index=section?.lines.findIndex(entry=>entry.id===line.id)??-1;const rangeIndex=ranges.findIndex(range=>{const [from,to]=repeatBounds(section,range);return index>=from&&index<=to;});if(rangeIndex<0)return makeChordLine(line);const range=ranges[rangeIndex],[from,to]=repeatBounds(section,range);return makeChordLine(line,{start:index===from,end:index===to,count:range.count,number:ranges.length>1?rangeIndex+1:null});})];
}
function fitsPage(container,item,lines){
  container.classList.toggle('reader-intro-page',isIntroPage(item));
  container.replaceChildren(...pageContents(item,lines));
  return container.scrollHeight<=container.clientHeight;
}
function showPage(){
  const item=state.pages[state.page], page=$('readerPage');page.classList.toggle('reader-intro-page',isIntroPage(item));page.replaceChildren(...pageContents(item));
  const original=state.draft.originalKey;
  $('readerPageMeta').textContent=`Página ${state.page+1} de ${state.pages.length}${activePlaylist()&&original?` · Tom ${currentReadingKey()} (original ${original})`:''}`;
  updateTransport();
}
function movePage(delta){state.page=Math.max(0,Math.min(state.pages.length-1,state.page+delta));showPage();}

function downloadJson(payload,filename){
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function exportBackup(){
  const payload={schemaVersion:1,exportType:'full',exportedAt:now(),data:{musics:state.musics,arrangements:[],singers:[],interpretations:[],playlists:state.playlists,annotations:[],settings:state.settings}};
  downloadJson(payload,`bardo-backup-${new Date().toISOString().slice(0,10)}.json`);
  state.settings.lastBackup=now();setSetting('lastBackup',state.settings.lastBackup).catch(error=>status(error.message,true));updateBackupDate();
}
async function exportSingleMusic(selected){
  const music=clone(selected),safeTitle=music.title.replace(/[\\/:*?"<>|]/g,'').trim()||'musica';
  const payload={schemaVersion:1,exportType:'music',exportedAt:now(),music},filename=`bardo-musica-${safeTitle}.json`;
  const file=new File([JSON.stringify(payload,null,2)],filename,{type:'application/json'});
  if(navigator.canShare?.({files:[file]})){
    try{await navigator.share({title:music.title,files:[file]});status(`Música “${music.title}” compartilhada`);return;}
    catch(error){if(error.name==='AbortError')return;}
  }
  downloadJson(payload,filename);status(`Arquivo de “${music.title}” baixado para compartilhar`);
}
function validSingleMusic(payload){
  if(payload?.schemaVersion!==1||payload.exportType!=='music'||!payload.music)throw new Error('Selecione um arquivo de música compartilhada pelo Bardo.');
  validBackup({schemaVersion:1,exportType:'full',data:{musics:[payload.music],settings:{},playlists:[]}});
  return payload.music;
}
async function importSingleMusic(file){
  if(file.size>5_000_000)throw new Error('Arquivo grande demais (máximo 5 MB).');
  const received=validSingleMusic(JSON.parse(await file.text())),music=clone(received),timestamp=now();
  const base=music.title;
  if(state.musics.some(item=>normalize(item.title)===normalize(base))){
    let number=1,title;
    do{title=`${base} (recebida${number>1?' '+number:''})`;number++;}while(state.musics.some(item=>normalize(item.title)===normalize(title)));
    music.title=title;
  }
  music.id=makeId();music.createdAt=timestamp;music.updatedAt=timestamp;
  for(const section of music.sections){
    section.id=makeId();const lineIds=new Map();
    for(const line of section.lines){const oldId=line.id;line.id=makeId();lineIds.set(oldId,line.id);for(const chord of line.chords)chord.id=makeId();}
    for(const range of repeatRanges(section)){range.fromLineId=lineIds.get(range.fromLineId);range.toLineId=lineIds.get(range.toLineId);}
  }
  await saveMusic(music);await refresh();show('library');status(`Música “${music.title}” adicionada à Biblioteca`);
}
function validBackup(data){
  if(!data||data.schemaVersion!==1||data.exportType!=='full'||!Array.isArray(data.data?.musics)||!data.data.settings||typeof data.data.settings!=='object'||Array.isArray(data.data.settings))throw new Error('Formato ou versão de backup não reconhecidos.');
  const ids=new Set();
  for(const music of data.data.musics){
    if(!music||typeof music.id!=='string'||typeof music.title!=='string'||typeof music.originalArtist!=='string'||typeof music.originalKey!=='string'||!Array.isArray(music.genres)||!music.genres.every(x=>typeof x==='string')||!Array.isArray(music.tags)||!music.tags.every(x=>typeof x==='string')||typeof music.favorite!=='boolean'||typeof music.createdAt!=='string'||typeof music.updatedAt!=='string'||!Array.isArray(music.sections)||ids.has(music.id))throw new Error('Música inválida ou ID duplicado.');
    ids.add(music.id);
    if(music.singerKeys!==undefined){if(!Array.isArray(music.singerKeys))throw new Error('Tons por cantor inválidos.');const names=new Set();for(const entry of music.singerKeys){if(!entry||typeof entry.name!=='string'||!entry.name.trim()||typeof entry.key!=='string'||keyIndex(entry.key)===null||!music.originalKey||entry.key.endsWith('m')!==music.originalKey.endsWith('m')||names.has(normalize(entry.name)))throw new Error('Tom por cantor inválido ou duplicado.');names.add(normalize(entry.name));}}
    for(const section of music.sections){if(typeof section.id!=='string'||typeof section.title!=='string'||!Array.isArray(section.lines)||section.repeatCount!==undefined&&(!Number.isInteger(section.repeatCount)||section.repeatCount<2||section.repeatCount>99))throw new Error('Seção inválida.');for(const line of section.lines){if(typeof line.id!=='string'||typeof line.text!=='string'||!Array.isArray(line.chords)||line.repeatCount!==undefined&&(!Number.isInteger(line.repeatCount)||line.repeatCount<2||line.repeatCount>99))throw new Error('Linha inválida.');for(const chord of line.chords)if(typeof chord.id!=='string'||typeof chord.symbol!=='string'||!Number.isInteger(chord.offset)||chord.offset<0||chord.offset>line.text.length)throw new Error('Acorde inválido.');}if(section.repeatRanges!==undefined&&!Array.isArray(section.repeatRanges))throw new Error('Trechos repetidos inválidos.');if(section.repeatRange!==undefined&&section.repeatRanges!==undefined)throw new Error('Trechos repetidos duplicados.');repeatRanges(section).forEach((range,index)=>{if(!range||!Number.isInteger(range.count)||range.count<2||range.count>99||!validRepeatRange(section,range,index))throw new Error('Trecho repetido inválido.');});}
  }
  if(data.data.playlists===undefined)data.data.playlists=[];
  if(!Array.isArray(data.data.playlists))throw new Error('Playlists inválidas.');
  const playlistIds=new Set();
  for(const playlist of data.data.playlists){
    if(!playlist||typeof playlist.id!=='string'||typeof playlist.name!=='string'||!Array.isArray(playlist.items)||playlistIds.has(playlist.id))throw new Error('Playlist inválida ou ID duplicado.');
    if(playlist.fontSize!==undefined&&(!Number.isInteger(playlist.fontSize)||playlist.fontSize<16||playlist.fontSize>40))throw new Error('Tamanho de fonte inválido na playlist.');
    if(playlist.defaultSingerName!=null&&typeof playlist.defaultSingerName!=='string')throw new Error('Cantor padrão inválido na playlist.');
    playlistIds.add(playlist.id);
    for(const item of playlist.items)if(!item||typeof item.id!=='string'||typeof item.musicId!=='string'||!ids.has(item.musicId)||item.preferredKey!=null&&(typeof item.preferredKey!=='string'||keyIndex(item.preferredKey)===null)||item.singerName!==undefined&&typeof item.singerName!=='string')throw new Error('Playlist contém música, cantor ou tom inválido.');
  }
  return data;
}
function updateBackupDate(){ $('lastBackup').textContent=state.settings.lastBackup?`Última exportação: ${new Date(state.settings.lastBackup).toLocaleString('pt-BR')}`:'Nenhum backup exportado neste navegador.'; }
let checkingPersistence=false;
async function updatePersistence(action='check'){
  if(checkingPersistence)return;
  const label=$('persistenceStatus'),button=$('requestPersistence');
  const marker='bardo-persistence-requested-v1';
  checkingPersistence=true;
  button.disabled=true;
  try{
    const storage=navigator.storage;
    const canRequest=typeof storage?.persist==='function';
    const canCheck=typeof storage?.persisted==='function';
    if(!canRequest&&!canCheck){
      label.textContent='Armazenamento persistente indisponível neste navegador.';
      button.hidden=true;
      return;
    }
    let active;
    if(action!=='manual'&&canCheck)active=await storage.persisted();
    // Keep the one-time request local to this browser, outside exported backups.
    if(canRequest&&(action==='manual'||(action==='first'&&!active&&!localStorage.getItem(marker)))){
      if(action==='first')localStorage.setItem(marker,'1');
      label.textContent='Solicitando armazenamento persistente…';
      active=await storage.persist();
    }
    label.textContent=active===true?'Armazenamento persistente ativo':
      active===false?'Armazenamento persistente inativo':'Não foi possível verificar o armazenamento persistente.';
    label.classList.toggle('is-active',active===true);
    button.hidden=active===true||!canRequest;
  }catch{
    label.textContent='Não foi possível confirmar a proteção. Verifique as permissões do navegador.';
    label.classList.remove('is-active');
    button.hidden=typeof navigator.storage?.persist!=='function';
  }finally{
    checkingPersistence=false;
    button.disabled=false;
  }
}
function bind(){
  for(const name of noteNames){const bar=el('div','key-note-bar');bar.append(el('span','key-note-bar-fill'),el('small','',name));$('keyNoteBars').append(bar);}
  resetKeyFeedback();
  for(const key of ['',...KEY_NAMES,...KEY_NAMES.map(name=>name+'m')]){const option=el('option','',key||'Indefinido');option.value=key;$('keyInput').append(option);}
  const compactPlaylists=matchMedia('(max-width: 850px)');
  const syncPlaylistPanels=()=>{const expanded=!compactPlaylists.matches;setPlaylistPanel('playlistPicker',expanded);setPlaylistPanel('playlistSearchPanel',expanded);};
  syncPlaylistPanels();compactPlaylists.addEventListener('change',syncPlaylistPanels);
  for(const id of ['playlistPicker','playlistSearchPanel'])$(id).querySelector('.playlist-collapse-toggle').onclick=()=>setPlaylistPanel(id,!$(id).classList.contains('is-open'));
  document.querySelectorAll('.nav-item').forEach(button=>button.onclick=()=>show(button.dataset.view));
  $('mobileReaderBack').onclick=()=>show(activePlaylist()?'playlists':'library');
  $('newMusic').onclick=$('emptyAdd').onclick=()=>editMusic();$('backLibrary').onclick=()=>show('library');
  $('search').oninput=$('filter').onchange=$('sort').onchange=renderLibrary;
  enableLibraryHold();
  $('closeAddToPlaylist').onclick=$('cancelAddToPlaylist').onclick=()=>$('addToPlaylistDialog').close();
  document.querySelectorAll('[data-library-layout]').forEach(button=>button.onclick=()=>{setLibraryLayout(button.dataset.libraryLayout);setSetting('libraryLayout',state.libraryLayout).catch(error=>status('Erro ao salvar visualização: '+error.message,true));});
  $('createPlaylist').onclick=async()=>{
    const button=$('createPlaylist');button.disabled=true;
    try{
      const playlist={id:makeId(),name:availableName('Nova playlist',state.playlists),order:nextPlaylistOrder(),items:[],createdAt:now(),updatedAt:now()};
      state.selectedPlaylistId=playlist.id;clearPlaylistMusicSearch();await persistPlaylist(playlist);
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
    try{const copy={...clone(playlist),id:makeId(),name:availableName(playlist.name+' (cópia)',state.playlists),order:nextPlaylistOrder(),createdAt:now(),updatedAt:now(),items:playlist.items.map(item=>({...item,id:makeId()}))};state.selectedPlaylistId=copy.id;clearPlaylistMusicSearch();await persistPlaylist(copy);}finally{button.disabled=false;}
  };
  $('deletePlaylist').onclick=async()=>{const playlist=selectedPlaylist();if(!playlist||!confirm(`Excluir playlist “${playlist.name}”?`))return;try{await pendingPlaylistPreferenceSave.catch(()=>{});await removePlaylist(playlist.id);if(state.activePlaylistId===playlist.id)state.activePlaylistId=null;state.selectedPlaylistId=null;clearPlaylistMusicSearch();await refresh();status('Playlist excluída');}catch(error){status('Erro ao excluir playlist: '+error.message,true);}};
  $('playlistMusicSearch').oninput=()=>{state.selectedSearchMusicId=null;$('playlistSearchResults').scrollTop=0;renderPlaylistMusicSearch();};
  $('readPlaylist').onclick=()=>openPlaylistItem(0);
  enableHoldDrag($('playlistList'),'.playlist-choice',reorderPlaylists);
  enableHoldDrag($('playlistItems'),'.playlist-item',reorderPlaylistItems);
  $('saveMusic').onclick=persistDraft;$('shareMusicSearch').oninput=()=>{$('shareMusicResults').scrollTop=0;renderShareMusicList();};
  for(const id of ['titleInput','artistInput','genresInput','tagsInput','bpmInput','favoriteInput','keyInput'])$(id).onchange=()=>{markDirty();if(id==='keyInput'){collectFields();updateKey();renderSingerKeys();renderSections();}};
  $('startKeyDetection').onclick=()=>startKeyDetection();
  $('extendKeyDetection').onclick=()=>startKeyDetection(true);
  $('stopKeyDetection').onclick=()=>stopKeyDetection(true);
  $('readerDetectKey').onclick=()=>$('keyDetectionDialog').showModal();
  $('closeKeyDetection').onclick=()=>$('keyDetectionDialog').close();
  $('keyDetectionDialog').onclose=()=>{
    if(keyDetection&&!$('keyDetectionDialog').open)stopKeyDetection(true);
  };
  $('keyDetectionDialog').addEventListener('keydown',event=>event.stopPropagation());
  $('addSingerKey').onclick=()=>{const name=$('singerNameInput').value.trim().replace(/\s+/g,' '),key=$('singerKeyInput').value;
    const error=!name?'Informe o nome do cantor.':!$('keyInput').value?'Defina o tom original da música primeiro.':state.draft.singerKeys.some(entry=>normalize(entry.name)===normalize(name))?'Este cantor já tem um tom nesta música.':'';
    $('singerKeyError').textContent=error;if(error){$('singerNameInput').focus();return;}
    state.draft.singerKeys.push({name,key});$('singerNameInput').value='';markDirty();renderSingerKeys();};
  $('addSection').onclick=()=>{remember();state.draft.sections.push({id:makeId(),title:'Nova seção',lines:[{id:makeId(),text:'',chords:[]}]});renderSections();};
  $('quickImport').onclick=()=>$('importDialog').showModal();
  $('createFromLyrics').onclick=()=>{const source=$('quickLyrics').value.trim();if(!source){$('quickLyrics').focus();return;}remember();state.draft.sections=parseCifra(source).sections;renderSections();};
  $('deleteMusic').onclick=async()=>{if(!state.musics.some(m=>m.id===state.draft.id))return;if(!confirm(`Excluir “${state.draft.title}”?`))return;try{await pendingPlaylistPreferenceSave.catch(()=>{});await removeMusic(state.draft.id);state.dirty=false;await refresh();show('library');status('Música excluída');}catch(error){status(error.message,true);}};
  $('duplicateMusic').onclick=()=>{const copy=clone(state.draft);copy.id=makeId();copy.title+=' (cópia)';copy.createdAt=now();copy.sections.forEach(section=>{section.id=makeId();const lineIds=new Map();section.lines.forEach(line=>{const oldId=line.id;line.id=makeId();lineIds.set(oldId,line.id);line.chords.forEach(chord=>chord.id=makeId());});for(const range of repeatRanges(section)){range.fromLineId=lineIds.get(range.fromLineId);range.toLineId=lineIds.get(range.toLineId);}});state.draft=copy;state.dirty=true;$('titleInput').value=copy.title;status('Cópia ainda não salva');};
  $('transposeDown').onclick=$('readerDown').onclick=()=>setSemitones(state.semitones-1);$('transposeUp').onclick=$('readerUp').onclick=()=>setSemitones(state.semitones+1);
  $('readerUseOriginal').onclick=()=>setSemitones(0);
  $('openReader').onclick=()=>{collectFields();state.previousView='editor';state.page=0;state.readerMode='page';setReaderMenu(false);show('reader');setSemitones(state.semitones);};$('readerBack').onclick=()=>show(readerReturnView());
  $('readerEdit').onclick=()=>{renderSingerKeys();renderSections();show('editor');};
  $('readerLayoutToggle').onclick=toggleReaderLayout;
  $('readerMenuToggle').onclick=()=>setReaderMenu(!$('readerBar').classList.contains('is-open'));
  $('transportLeft').onclick=()=>transportAction(-1);$('transportRight').onclick=()=>transportAction(1);$('transportMode').onclick=cycleReaderMode;
  $('fontDown').onclick=()=>setFontSize(state.fontSize-2);$('fontUp').onclick=()=>setFontSize(state.fontSize+2);
  $('fullScreen').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('readerView').requestFullscreen?.();
  $('showImport').onclick=()=>{$('importDialog').showModal();};
  $('previewImport').onclick=()=>{state.parsed=parseCifra($('importText').value);const preview=$('importPreview');preview.replaceChildren();for(const section of state.parsed.sections){preview.append(el('strong','',`[${section.title}]${section.repeatCount?` ${section.repeatCount}X`:''}`));for(const line of section.lines)preview.append(el('div','preview-line',(line.chords.map(c=>c.symbol).join('  ')||'')+'\n'+line.text));}for(const warning of state.parsed.warnings)preview.append(el('p','warning',warning));$('applyImport').disabled=false;};
  $('applyImport').onclick=()=>{if(!state.parsed)return;if(!confirm('Substituir as seções atuais pelo texto importado?'))return;remember();state.draft.sections=state.parsed.sections;renderSections();$('importDialog').close();};
  $('applyChord').onclick=()=>applyChord();$('removeChord').onclick=()=>applyChord(true);
  $('moveChord').onclick=moveChord;
  $('exportBackup').onclick=exportBackup;
  $('importMusicFile').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{await importSingleMusic(file);}catch(error){status('Erro ao importar música: '+error.message,true);alert('Não foi possível importar a música: '+error.message);}finally{event.target.value='';}};
  $('importFile').onchange=async event=>{const file=event.target.files[0];if(!file)return;try{if(file.size>25_000_000)throw new Error('Arquivo grande demais (máximo 25 MB).');state.backup=validBackup(JSON.parse(await file.text()));const duplicates=state.backup.data.musics.filter(m=>state.musics.some(x=>x.id===m.id)).length,playlistCount=state.backup.data.playlists.length;$('backupPreview').textContent=`${state.backup.data.musics.length} músicas e ${playlistCount} ${playlistCount===1?'playlist':'playlists'} no arquivo; ${duplicates} músicas com ID já existente. Exportado em ${new Date(state.backup.exportedAt).toLocaleString('pt-BR')}.`;$('backupDialog').showModal();}catch(error){alert('Não foi possível importar: '+error.message);}finally{event.target.value='';}};
  $('applyBackup').onclick=async()=>{if(!state.backup)return;try{await pendingPlaylistPreferenceSave.catch(()=>{});if($('replaceAll').checked){if(!confirm('Substituir TODOS os dados locais? Esta ação não pode ser desfeita sem backup.'))return;await replaceData(state.backup.data.musics,state.backup.data.settings,state.backup.data.playlists);state.settings=state.backup.data.settings;state.readerLayout=state.settings.readerLayout==='scroll'?'scroll':'pages';setLibraryLayout(state.settings.libraryLayout);setTheme(state.settings.theme||'dark');}else await mergeData(state.backup.data.musics,state.backup.data.playlists,$('duplicateChoice').value==='replace');await refresh();updateBackupDate();$('backupDialog').close();state.dirty=false;status('Backup importado');show('library');}catch(error){status('Erro na importação: '+error.message,true);alert('Importação não concluída: '+error.message);}};
  $('themeToggle').onclick=()=>{$('themeSelect').value=state.settings.theme==='dark'?'light':'dark';$('themeSelect').dispatchEvent(new Event('change'));};
  $('themeSelect').onchange=async()=>{setTheme($('themeSelect').value);try{await setSetting('theme',state.settings.theme);}catch(error){status(error.message,true);}};
  $('requestPersistence').onclick=()=>updatePersistence('manual');
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&state.view==='settings')updatePersistence();
  });
  window.addEventListener('keydown',event=>{if(state.view==='editor'&&event.ctrlKey&&event.key.toLowerCase()==='z'&&event.target.tagName!=='INPUT'&&event.target.tagName!=='TEXTAREA'){event.preventDefault();if(state.undo.length){state.redo.push(clone(state.draft.sections));state.draft.sections=state.undo.pop();markDirty();renderSections();}}else if(state.view==='editor'&&event.ctrlKey&&event.key.toLowerCase()==='y'){event.preventDefault();if(state.redo.length){state.undo.push(clone(state.draft.sections));state.draft.sections=state.redo.pop();markDirty();renderSections();}}else if(state.view==='reader'&&!['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName)&&!event.ctrlKey&&!event.altKey&&!event.metaKey){if(['ArrowRight','PageDown'].includes(event.key)){event.preventDefault();transportAction(1);}else if(['ArrowLeft','PageUp'].includes(event.key)){event.preventDefault();transportAction(-1);}else if(event.key.toLowerCase()==='m'||(event.key===' '&&event.target.tagName!=='BUTTON')){event.preventDefault();cycleReaderMode();}}});
  window.addEventListener('resize',()=>{if(state.view==='reader')renderReader();});
  window.addEventListener('scroll',()=>{if(state.view==='reader'&&state.readerLayout==='scroll'&&state.readerMode==='page')updateTransport();},{passive:true});
  document.addEventListener('fullscreenchange',()=>{if(state.view==='reader')renderReader();});
  window.addEventListener('beforeunload',event=>{if(state.dirty){event.preventDefault();event.returnValue='';}});
  window.addEventListener('pagehide',clearAnalysis);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&keyDetection)stopKeyDetection(true);});
}

async function start(){bind();try{await openDatabase();state.settings.theme=await getSetting('theme')||'dark';state.settings.lastBackup=await getSetting('lastBackup');state.readerLayout=await getSetting('readerLayout')==='scroll'?'scroll':'pages';state.settings.readerLayout=state.readerLayout;setLibraryLayout(await getSetting('libraryLayout'));setTheme(state.settings.theme);updateBackupDate();await refresh();status('Dados locais carregados');}catch(error){status('Falha ao abrir IndexedDB: '+error.message,true);alert('O armazenamento local não está disponível neste navegador.');}}
start();
updatePersistence('first');
})();
