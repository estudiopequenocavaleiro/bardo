(function () {
const DB_NAME = 'cifras-local';
const DB_VERSION = 2;
const STORES = ['musics', 'settings', 'playlists'];
const FILE_MODE = location.protocol === 'file:';
const FILE_KEY = 'cifras-local-v1';
let database;
function readFileStore() { const data=JSON.parse(localStorage.getItem(FILE_KEY) || '{"musics":[],"settings":{}}');data.playlists ||= [];return data; }
function writeFileStore(data) { localStorage.setItem(FILE_KEY, JSON.stringify(data)); }

function openDatabase() {
  if (FILE_MODE) {
    try { localStorage.setItem(FILE_KEY, localStorage.getItem(FILE_KEY) || '{"musics":[],"settings":{}}'); return Promise.resolve(null); }
    catch (error) { return Promise.reject(new Error('Armazenamento local indisponível: '+error.message)); }
  }
  if (database) return Promise.resolve(database);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('musics')) db.createObjectStore('musics', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
    };
    request.onsuccess = () => { database = request.result; database.onversionchange = () => { database.close();database=null; }; resolve(database); };
    request.onerror = () => reject(request.error);
  });
}

function operation(storeName, mode, work) {
  return openDatabase().then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = work(transaction.objectStore(storeName));
    let value;
    request.onsuccess = () => { value = request.result; };
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Transação cancelada'));
  }));
}

const listMusics = () => FILE_MODE ? Promise.resolve(readFileStore().musics) : operation('musics', 'readonly', store => store.getAll());
const saveMusic = music => FILE_MODE ? Promise.resolve().then(() => { const data=readFileStore(); data.musics=data.musics.filter(item=>item.id!==music.id); data.musics.push(music); writeFileStore(data); }) : operation('musics', 'readwrite', store => store.put(music));
const listPlaylists = () => FILE_MODE ? Promise.resolve(readFileStore().playlists) : operation('playlists','readonly',store=>store.getAll());
const savePlaylist = playlist => FILE_MODE ? Promise.resolve().then(() => { const data=readFileStore();data.playlists=data.playlists.filter(item=>item.id!==playlist.id);data.playlists.push(playlist);writeFileStore(data); }) : operation('playlists','readwrite',store=>store.put(playlist));
const removePlaylist = id => FILE_MODE ? Promise.resolve().then(() => {const data=readFileStore();data.playlists=data.playlists.filter(item=>item.id!==id);writeFileStore(data);}) : operation('playlists','readwrite',store=>store.delete(id));
async function removeMusic(id){
  if(FILE_MODE){const data=readFileStore();data.musics=data.musics.filter(item=>item.id!==id);for(const playlist of data.playlists)playlist.items=playlist.items.filter(item=>item.musicId!==id);writeFileStore(data);return;}
  const db=await openDatabase();return new Promise((resolve,reject)=>{
    const tx=db.transaction(['musics','playlists'],'readwrite');tx.objectStore('musics').delete(id);
    const store=tx.objectStore('playlists');const request=store.getAll();
    request.onsuccess=()=>{for(const playlist of request.result){const items=playlist.items.filter(item=>item.musicId!==id);if(items.length!==playlist.items.length)store.put({...playlist,items});}};
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Exclusão cancelada'));
  });
}
const getSetting = key => FILE_MODE ? Promise.resolve(readFileStore().settings[key]) : operation('settings', 'readonly', store => store.get(key)).then(row => row?.value);
const setSetting = (key, value) => FILE_MODE ? Promise.resolve().then(() => { const data=readFileStore(); data.settings[key]=value; writeFileStore(data); }) : operation('settings', 'readwrite', store => store.put({ key, value }));

async function replaceData(musics, settings = {}, playlists = []) {
  if (FILE_MODE) { writeFileStore({ musics, settings, playlists }); return; }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    tx.objectStore('musics').clear();
    tx.objectStore('settings').clear();
    tx.objectStore('playlists').clear();
    for (const music of musics) tx.objectStore('musics').put(music);
    for (const playlist of playlists) tx.objectStore('playlists').put(playlist);
    for (const [key, value] of Object.entries(settings)) tx.objectStore('settings').put({ key, value });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Importação cancelada'));
  });
}

async function mergeData(musics, playlists = [], replaceDuplicates = false) {
  if (FILE_MODE) { const data=readFileStore(); const map=new Map(data.musics.map(music=>[music.id,music])); for(const music of musics)if(!map.has(music.id)||replaceDuplicates)map.set(music.id,music); data.musics=[...map.values()];const lists=new Map(data.playlists.map(item=>[item.id,item]));for(const playlist of playlists)if(!lists.has(playlist.id)||replaceDuplicates)lists.set(playlist.id,playlist);data.playlists=[...lists.values()];writeFileStore(data); return; }
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['musics','playlists'], 'readwrite');
    for(const [name,rows] of [['musics',musics],['playlists',playlists]]){
      const store=tx.objectStore(name);
      for(const row of rows){const request=store.get(row.id);request.onsuccess=()=>{if(!request.result||replaceDuplicates)store.put(row);};}
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Importação cancelada'));
  });
}
globalThis.CifrasStorage = { openDatabase, listMusics, saveMusic, removeMusic, listPlaylists, savePlaylist, removePlaylist, getSetting, setSetting, replaceData, mergeData };
})();
