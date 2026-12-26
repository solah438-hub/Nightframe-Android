'use strict';

let updateTransfer=null;
function updateProgress(bytes,total){
  updateTransfer={busy:true,bytes,total};
  const bar=$('#update-progress');
  if(bar){
    bar.value=bytes;
    bar.max=total;
    $('#update-progress-text').textContent=bytes===total?'Verifying APK…':Math.floor(bytes*100/total)+'% downloaded';
  }
}

async function installLatest(){
  if(updateTransfer?.busy)return;
  updateTransfer={busy:true,bytes:0,total:updateInfo.size||1};
  rerender();
  try{await call('updateInstall');updateTransfer=null}
  catch(error){updateTransfer={error:error.message};throw error}
  finally{if(current().page==='Settings'&&current().group==='About & Updates')rerender()}
}

function updateSettings(){
  const available=updateInfo?.state==='available';
  const size=updateInfo?.size?' · '+(updateInfo.size/1048576).toFixed(1)+' MB':'';
  const status=available?'Available v'+esc(updateInfo.version)+size:
    updateInfo?.state==='current'?'You’re up to date.':
    updateInfo?.state==='none'?'No release is published on GitHub yet.':'Get Nightframe updates from GitHub.';
  return `<div class="panel"><div class="setting-heading"><h2>App updates</h2><span class="connection">Installed v${esc(appVersion)}</span></div>
    <p>${status}</p>
    ${available&&updateInfo.notes?'<p class="release-notes">'+esc(updateInfo.notes)+'</p>':''}
    ${updateTransfer?.busy?'<progress id="update-progress" value="'+updateTransfer.bytes+'" max="'+updateTransfer.total+'"></progress><p id="update-progress-text" role="status">Downloading update…</p>':''}
    ${updateTransfer?.error?'<p role="alert">'+esc(updateTransfer.error)+'</p>':''}
    <div class="actions">
    ${available&&!updateTransfer?.busy?btn(updateTransfer?.error?'Retry download':'Download and install',installLatest,'gold','0a'):''}
    ${!updateTransfer?.busy?btn('Check for updates',()=>checkUpdates(true),'','1c'):''}</div></div>`;
}

async function testConnection(service){
  await call(service==='tmdb'?'tmdb':'jf',{path:service==='tmdb'?'configuration':'Users/Me'});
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

function preferences(){
  const group=current().group||'Connections';
  const groups=['Connections','Playback','Downloads','Appearance','About & Updates'];
  const header='<h1>Settings</h1>'+tabs(groups,group,x=>update({group:x}));
  if(group==='Connections')return header+tmdbSettings(statusInfo.tmdb)+jellyfinSettings();
  if(group==='Downloads')return header+`<div class="panel"><h2>Offline downloads</h2><p>${downloads.length} saved on this device</p>
    ${btn('View downloads',()=>go('Shelf',{title:'Downloads',items:downloads}),'gold','0a')}</div>`;
  if(group==='Appearance')return header+`<section><h2>Appearance</h2><p>Theme</p>
    ${tabs(themes,themes[settings.theme],name=>{settings.theme=themes.indexOf(name);rerender()})}
    <div class="actions">${btn('Background',()=>Device.pick(true),'','17')}&nbsp;
    ${settings.wall?btn('Restore texture',async()=>{await call('wall');delete settings.wall;rerender()}):''}</div></section>
    <section>${btn('Edit Home shelves',editShelves,'','20')}</section>`;
  if(group==='About & Updates')return header+updateSettings()+`<div class="panel"><h2>Backup and restore</h2>
    <p>Save your lists, playback history, and preferences to a file. Sign in again and reconnect local files on the new device.</p>
    <div class="actions">${btn('Export backup',()=>Device.backup(true,JSON.stringify(backupSnapshot())),'','0a')}
    ${btn('Restore backup',()=>Device.backup(false,''),'','10')}</div></div>
    <section>${btn('Clear artwork and catalog cache',async()=>{await call('clear');cache.clear();localStorage.removeItem('catalog');toast('Cache cleared')},'','1c')}</section>`;
  return header+`<section><h2>Browsing and playback</h2>
    ${[['rotate','Rotate featured titles'],['global','Include Jellyfin in search'],['replayDefault','Replay 10 seconds with captions']].map(([k,label])=>{
      const enabled=settings[k]??true;
      return tile(enabled?'03':'16',label,enabled?'On':'Off',()=>{settings[k]=!enabled;rerender()});
    }).join('')}
    <p>Default web player</p>${tabs(providers,providers[settings.provider],name=>{settings.provider=providers.indexOf(name);rerender()})}
    <p class="muted">Third-party web players use their own controls and availability.</p></section>`;
}
