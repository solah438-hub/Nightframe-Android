'use strict';

let updateTransfer=null,updateTimer;
function openUpdates(){
  if(current().group!=='About & Updates'){
    if(current().page!=='Settings')go('Settings');
    go('Settings',{group:'About & Updates'});
  }
  watchUpdate();
}
function updateProgress(bytes,total){
  const bar=$('#update-progress');
  if(!bar)return;
  const percent=total?Math.min(100,bytes*100/total):0;
  bar.style.width=percent+'%';
  bar.parentNode.setAttribute('aria-valuenow',Math.floor(percent));
  $('#update-progress-text').textContent=bytes===total?'Verifying APK…':
    Math.floor(percent)+'% · '+(bytes/1048576).toFixed(1)+' of '+(total/1048576).toFixed(1)+' MB';
}

function watchUpdate(){
  clearTimeout(updateTimer);
  const old=updateTransfer;
  updateTransfer=JSON.parse(Device.updateState?.()||'null');
  if(old?.state!==updateTransfer?.state&&current().page==='Settings'&&current().group==='About & Updates')rerender();
  if(updateTransfer?.state==='busy'){
    updateProgress(updateTransfer.bytes,updateTransfer.total);
    updateTimer=setTimeout(watchUpdate,300);
  }else if(old?.state==='busy'&&updateTransfer?.state==='ready')toast('Update ready to install in Settings.');
}

async function installLatest(){
  if(updateTransfer?.state==='busy')return;
  await call('updateInstall');
  watchUpdate();
}

function updateSettings(){
  const state=updateTransfer?.state;
  const available=updateInfo?.state==='available';
  const size=updateTransfer?.total||updateInfo?.size;
  const version=updateTransfer?.version||updateInfo?.version;
  const status=state==='ready'?'Ready to install':state==='busy'?'Downloading in the background':
    available?'Update available':updateInfo?.state==='current'?'You’re up to date.':
    updateInfo?.state==='none'?'No release is published yet.':'Check GitHub for a new version.';
  return `<div class="panel"><div class="setting-heading"><h2>App updates</h2><span class="connection">Installed v${esc(appVersion)}</span></div>
    <p class="muted">Last successful check · ${read('lastUpdateCheck',0)?esc(new Date(read('lastUpdateCheck',0)).toLocaleString()):'Never'}</p>
    <p>${status}${version?' · v'+esc(version):''}${size?' · '+(size/1048576).toFixed(1)+' MB':''}</p>
    ${available&&updateInfo.notes?'<p class="release-notes">'+esc(updateInfo.notes)+'</p>':''}
    ${state==='busy'?'<div class="update-track" role="progressbar" aria-label="Update download" aria-valuemin="0" aria-valuemax="100"><span id="update-progress"></span></div><p id="update-progress-text" role="status">Starting download…</p>':''}
    ${state==='error'?'<p role="alert">'+esc(updateTransfer.error)+'</p>':''}
    <div class="actions">
    ${state==='ready'?btn('Install update',async()=>{try{await call('installReady')}catch(error){updateTransfer={state:'error',error:error.message};rerender();throw error}},'gold','03'):''}
    ${available&&state!=='busy'&&state!=='ready'?btn(state==='error'?'Retry download':'Download update',installLatest,'gold','0a'):''}
    ${state!=='busy'?btn('Check for updates',()=>checkUpdates(true),'','1c'):''}</div></div>`;
}

async function testConnection(service){
  await call(service==='tmdb'?'testTmdb':'jf',{path:service==='tmdb'?'configuration':'Users/Me'});
  toast(service==='tmdb'?'TMDB connection verified':'Jellyfin connection verified');
}

function jellyfinSettings(){
  const s=statusInfo;
  return `<div class="panel"><div class="setting-heading"><h2>Jellyfin</h2>
    <span class="connection ${s.server?'connected':''}"><span></span>${s.server?'Connected':'Setup required'}</span></div>
    ${s.server?'<p>'+esc(s.user)+' · '+esc(s.server)+'</p><div class="actions">'+
      btn('Test connection',()=>testConnection('jellyfin'),'','1c')+btn('Sign out',()=>connectAccount('logout',{}))+'</div>':
      `<p>Enter the server address reachable from your phone.</p>
      <label>Server URL<input type="url" autocomplete="off" id="server" placeholder="http://192.168.1.50:8096"></label>
      <label>Username<input id="user" autocomplete="username" autocapitalize="none"></label>
      <label>Password<input type="password" id="password" autocomplete="current-password"></label>
      ${btn('Sign in',()=>{
        const url=$('#server').value.trim(),user=$('#user').value.trim(),password=$('#password').value;
        if(!url||!user)return toast('Enter your server URL and username.');
        return connectAccount('login',{url,user,password});
      },'gold','18')}`}</div>`;
}

function settingRow(title,description,glyph,color,action){
  return `<button class="setting-row" ${bind(action)}><span class="setting-icon" style="background:${color}">${icon(glyph)}</span>
    <span class="space">${esc(title)}<small>${esc(description)}</small></span>${icon('06')}</button>`;
}
function settingSwitch(title,description,key,defaultValue=true){
  const enabled=settings[key]??defaultValue;
  return `<button class="setting-row" role="switch" aria-checked="${enabled}" ${bind(()=>{
    settings[key]=!enabled;save('settings',settings);rerender();
  })}><span class="space">${esc(title)}<small>${esc(description)}</small></span><span class="setting-switch"></span></button>`;
}
const settingIndex=[
  ['TMDB','Connections','TMDB','key api connection'],
  ['Jellyfin','Connections','Jellyfin','server login'],
  ['Include Jellyfin in search','Connections','Include Jellyfin','global search'],
  ['Replay with captions','Playback','Replay with captions','subtitles cc captions replay'],
  ['Episode grid','Playback','Episode grid','series layout'],
  ['Default web player','Playback','Default web player','provider playback'],
  ['Offline downloads','Downloads','Offline downloads','downloads saved'],
  ['Edit shelves','Home screen','Edit shelves','home shelves'],
  ['Personal media','Home screen','Personal media','local files'],
  ['Rotate featured titles','Home screen','Rotate featured','banner hero'],
  ['Theme','Appearance','Theme','dark color'],
  ['Background','Appearance','Background','wallpaper'],
  ['Storage and cache','Storage','Storage','cache tmdb artwork downloads space'],
  ['App updates','About & Updates','App updates','update release version'],
  ['Export backup','About & Updates','Export backup','backup save'],
  ['Restore backup','About & Updates','Restore backup','restore import']
];
function wireSettings(p){
  if(!p.group){
    const input=$('#settings-query');
    input.oninput=()=>{
      const query=normalized(input.value);
      const results=$('#settings-results');
      Motion.swap(results,query?settingsGroup(settingIndex.filter(entry=>normalized(entry.join(' ')).includes(query))
        .map(([label,group,focus])=>settingRow(label,group,'1f','#617f9d',()=>go('Settings',{group,focus}))).join(''))||'<p>No settings found.</p>':'');
      const groups=$('#settings-categories');
      if(groups)groups.hidden=Boolean(query);
    };
  }else if(p.group==='Storage')loadStorage(p);
  if(p.focus){
    const control=[...main.querySelectorAll('button,h2,h1')].find(el=>el.textContent.includes(p.focus));
    control?.scrollIntoView({block:'center'});
    control?.focus({preventScroll:true});
    delete p.focus;
  }
}
function storageSize(bytes){
  if(bytes<1024)return bytes+' B';
  if(bytes<1048576)return (bytes/1024).toFixed(1)+' KB';
  if(bytes<1073741824)return (bytes/1048576).toFixed(1)+' MB';
  return (bytes/1073741824).toFixed(2)+' GB';
}
async function loadStorage(page){
  const view=$('#storage-info');
  try{
    const data=await call('storage');
    if(current()!==page)return;
    const categories=[['downloads','Downloads'],['artwork','Artwork'],['tmdb','TMDB data'],['updates','Update files']];
    view.innerHTML=settingsGroup(categories.map(([id,title])=>settingRow(title,storageSize(data[id]),'10','#617f9d',()=>{
      if(!data[id])return toast('This category is empty.');
      if(id==='downloads'&&running.size)return toast('Wait for active downloads to finish.');
      openSheet('Clear '+title+'?',(id==='downloads'?'<p>This removes all saved videos from this phone.</p>':'')+
        btn('Clear '+title,async()=>{
          await call('clearStorage',{category:id});
          if(id==='downloads'){
            downloads=[];save('downloads',downloads);searchResults.clear();
            const keepTitle=t=>t.kind==='download'?{...t,kind:'jelly'}:t;
            list=list.map(keepTitle);save('list',list);
            historyItems=historyItems.map(keepTitle);save('history',historyItems);
            customLists.forEach(l=>{l.items=l.items.map(keepTitle)});save('customLists',customLists);
          }
          if(id==='tmdb'){localStorage.removeItem('catalogBuilt');localStorage.removeItem('searchPreview');searchResults.clear()}
          if(id==='updates')watchUpdate();
          closeSheet();loadStorage(page);
        },'gold','26'));
    })).join(''));
  }catch(error){view.textContent=error.message}
}
const settingsGroup=contents=>'<div class="settings-group">'+contents+'</div>';
function preferences(){
  const group=current().group;
  const header='<h1>'+esc(group||'Settings')+'</h1>';
  if(!group){
    const row=(name,hint,glyph,color)=>settingRow(name,hint,glyph,color,()=>go('Settings',{group:name}));
    const services=[statusInfo.tmdb?'TMDB':'',statusInfo.server?'Jellyfin':''].filter(Boolean).join(', ');
    return header+'<input id="settings-query" type="search" aria-label="Search settings" placeholder="Search settings"><div id="settings-results"></div><div id="settings-categories">'+settingsGroup(
      row('Connections',services?services+' connected':'TMDB, Jellyfin','18','#3385ec')+
      row('Playback','Subtitles, replay, web player','1a','#8d65dc')+
      row('Downloads',downloads.length+' saved on this device','0a','#299c83')
    )+settingsGroup(
      row('Home screen','Edit shelves, personal media, featured titles','13','#e49739')+
      row('Appearance','Theme, background','17','#bc6097')
    )+settingsGroup(row('Storage','Downloads, artwork, TMDB data and updates','10','#299c83')+
      row('About & Updates','Version '+appVersion+', backup and restore','11','#617f9d'))+'</div>';
  }
  if(group==='Storage')return header+'<div id="storage-info" role="status">Checking storage…</div>';
  if(group==='Connections')return header+tmdbSettings(statusInfo.tmdb)+jellyfinSettings()+
    settingsGroup(settingSwitch('Include Jellyfin in search','Search your server alongside TMDB','global'));
  if(group==='Home screen')return header+settingsGroup(
    settingRow('Edit shelves','Pin, reorder and hide shelves','12','#e49739',editShelves)+
    settingSwitch('Personal media','Show local video and connection shortcuts on Home','personalMedia',false)+
    settingSwitch('Rotate featured titles','Advance the hero banner automatically','rotate'));
  if(group==='Downloads')return header+settingsGroup(settingRow('Offline downloads',downloads.length+' saved on this device',
    '0a','#299c83',()=>go('Shelf',{title:'Downloads',items:downloads})));
  if(group==='Appearance')return header+settingsGroup(
    settingRow('Theme',themes[settings.theme],'17','#bc6097',()=>openSheet('Theme',
      themes.map((name,i)=>btn(name,()=>{settings.theme=i;rerender()},settings.theme===i?'active':'')).join(' ')))+
    settingRow('Background',settings.wall?'Custom image':'Charcoal texture','18','#617f9d',()=>Device.pick(true))+
    (settings.wall?settingRow('Restore texture','Use the original charcoal background','1e','#617f9d',async()=>{
      await call('wall');delete settings.wall;rerender();
    }):''));
  if(group==='About & Updates')return header+updateSettings()+settingsGroup(
    settingRow('Export backup','Lists, viewing history and preferences','0a','#299c83',()=>Device.backup(true,JSON.stringify(backupSnapshot())))+
    settingRow('Restore backup','Merge a saved Nightframe file','10','#3385ec',()=>Device.backup(false,''))+
    settingRow('Storage and cache','Review and clear each category','1c','#617f9d',()=>go('Settings',{group:'Storage'})));
  return header+settingsGroup(
    settingSwitch('Replay with captions','Show captions during a 10-second replay','replayDefault')+
    settingSwitch('Episode grid','Use a grid for every series','episodeGrid',false)+
    settingRow('Default web player',providers[settings.provider],'1a','#8d65dc',()=>openSheet('Default web player',
      providers.map((name,i)=>btn(name,()=>{settings.provider=i;rerender()},settings.provider===i?'active':'')).join(' '))));
}
