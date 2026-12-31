'use strict';

const homeShelves=[
  ['continue','Continue Watching'],['recent','Jellyfin Recently Added'],['saved','Downloads'],
  ['trending','Trending this week','trending/all/week'],
  ['films','Popular films','movie/popular'],['series','Popular series','tv/popular'],
  ['top','Top Rated Masterpieces','movie/top_rated']
];

function homeLayout(){
  const saved=Array.isArray(settings.shelves)?settings.shelves:[];
  const ids=[...new Set([...saved.map(s=>s.id),...homeShelves.map(s=>s[0])])];
  return ids.filter(id=>homeShelves.some(s=>s[0]===id)).map(id=>{
    const row=saved.find(s=>s.id===id);
    return {id,hidden:row?.hidden===true,pinned:row?.pinned===true};
  });
}

function editShelves(){
  const layout=homeLayout();
  const change=(index,property,value)=>{
    layout[index][property]=value;
    settings.shelves=layout;save('settings',settings);editShelves();
  };
  const move=(from,to)=>{
    [layout[from],layout[to]]=[layout[to],layout[from]];
    settings.shelves=layout;save('settings',settings);editShelves();
  };
  openSheet('Home shelves',layout.map((s,i)=>'<div class="shelf-setting"><strong>'+esc(homeShelves.find(row=>row[0]===s.id)[1])+'</strong><div class="actions">'+
    btn(s.hidden?'Show':'Hide',()=>change(i,'hidden',!s.hidden))+
    btn(s.pinned?'Unpin':'Pin',()=>change(i,'pinned',!s.pinned),s.pinned?'active':'')+
    (i>0?btn('Move up',()=>move(i,i-1)):'')+(i<layout.length-1?btn('Move down',()=>move(i,i+1)):'')+
    '</div></div>').join('')+btn('Done',()=>{closeSheet();rerender()},'gold'),()=>rerender());
}

function openSheet(title,body,onClose){
  const sheet=$('#sheet');
  if(!sheet)return;
  const replacing=Boolean(sheet.innerHTML);
  if(replacing)Motion.replaceSheet(sheet);
  if(!replacing)sheet.returnFocus=document.activeElement;
  sheet.closing=false;
  sheet.onClose=onClose;
  sheet.innerHTML=`<button class="sheet-shade" aria-label="Dismiss" ${bind(closeSheet)}></button>
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1"><div class="sheet-handle"></div>
    <div class="setting-heading"><h2 id="sheet-title">${esc(title)}</h2>${btn('Close',closeSheet,'link','26')}</div>${body}</div>`;
  document.body?.classList.add('sheet-open');
  Motion.sheetIn(sheet,replacing);
  sheet.querySelector('.sheet-panel')?.focus({preventScroll:true});
}
function closeSheet(notify=true){
  const sheet=$('#sheet');
  if(!sheet?.innerHTML)return false;
  if(sheet.closing)return true;
  sheet.closing=true;
  const callback=sheet.onClose;
  Motion.sheetOut(sheet,()=>{
    if(!sheet.closing)return;
    sheet.innerHTML='';sheet.onClose=null;sheet.closing=false;
    document.body?.classList.remove('sheet-open');
    if(notify===true){
      sheet.returnFocus?.focus?.({preventScroll:true});
      callback?.();
    }
  });
  return true;
}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&closeSheet()){e.preventDefault();return}
  if(e.key!=='Tab'||!$('#sheet')?.innerHTML)return;
  const panel=$('#sheet').querySelector('.sheet-panel');
  const controls=[...panel.querySelectorAll('button:not(:disabled),select,input,a[href]')];
  const first=controls[0],last=controls[controls.length-1];
  if(e.shiftKey&&(document.activeElement===first||document.activeElement===panel)){e.preventDefault();last?.focus()}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
});

function rememberPage(){
  const p=current();
  if(Motion.page!==p)return;
  p.y=scrollY;
  p.shelves=[...main.querySelectorAll('.scroll')].map(el=>el.scrollLeft||0);
  if(p.page==='Search'&&$('#query')) Object.assign(p,searchFields());
}

function restorePage(p){
  scrollTo(0,p.y||0);
  main.querySelectorAll('.scroll').forEach((el,i)=>{el.scrollLeft=p.shelves?.[i]||0});
}

function timeText(ms){
  const seconds=Math.max(0,Math.floor(ms/1000));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
const playable=t=>t.type!=='Series'&&(t.kind!=='tv'||t.episode!=null);
const downloaded=t=>downloads.find(d=>t.id===d.id||t.match?.id===d.id||
  t.episode==null&&d.episode==null&&commonId(t)===commonId(d));
function watched(t){
  const history=historyItems.find(item=>commonId(item)===commonId(t)||t.match&&playbackKey(item)===playbackKey(t.match));
  return history?Boolean(history.done):Boolean(t.played||t.match?.played);
}
const playbackKey=t=>t.kind==='download'?'jelly:'+t.id:key(t);
const playbackHistory=t=>historyItems.find(h=>playbackKey(h)===playbackKey(t));
function resumeAt(t){
  const record=playbackHistory(t);
  return record?.done?0:Math.max(0,Math.floor(record?.position??t.position??0));
}
function continueMenu(t){
  openSheet(nameOf(t),'<div class="actions">'+btn('Details',()=>openTitle(t),'','11')+
    btn('Start over',()=>{closeSheet();play(t,0)},'','1e')+
    btn('Remove from Continue Watching',()=>{
      const id=playbackKey(t);
      settings.hiddenResumes={...settings.hiddenResumes,[id]:true};
      save('settings',settings);rerender();
      undoAction('Hidden from Continue Watching',()=>{
        delete settings.hiddenResumes[id];save('settings',settings);
      });
    },'','26')+'</div>');
}
function continueShelf(){
  const seen=new Set();
  const items=historyItems.filter(t=>{
    if(settings.hiddenResumes?.[playbackKey(t)]||t.done||!t.position||!playable(t)||(t.kind==='jelly'&&!statusInfo.server&&!downloaded(t)))return false;
    if(t.kind==='download'&&!downloaded(t))return false;
    const id=playbackKey(t);
    if(seen.has(id))return false;
    seen.add(id);return true;
  });
  if(!items.length)return '';
  return '<section><div class="heading"><h2>Continue Watching</h2></div><div class="scroll resume-row">'+items.map(t=>{
    const duration=t.duration||t.minutes*60000||0;
    const percent=duration?Math.min(100,Math.round(t.position*100/duration)):0;
    const hint=duration?timeText(duration-t.position)+' left':timeText(t.position)+' watched';
    return `<div class="resume-card"><button class="resume-play" aria-label="${esc('Resume '+nameOf(t))}" ${bind(()=>play(t,t.position))}>
      <span class="resume-art" data-art="${esc(key(t))}">${t.episode!=null?episodeImage(t):image(t.back||t.poster)}<span class="resume-icon">${icon('1a')}</span><span class="track" style="width:${percent}%"></span></span>
      <b>${esc(nameOf(t))}</b><small>${esc([t.subtitle,hint].filter(Boolean).join(' · '))}</small></button>
      ${overflow(t,continueMenu)}</div>`;
  }).join('')+'</div></section>';
}

function overflow(t,menu=posterMenu){
  return `<button class="overflow" aria-label="${esc('Options for '+nameOf(t))}" ${bind(()=>menu(t))}>⋯</button>`;
}
let holdTimer,holdPoint,heldCard;
document.addEventListener('pointerdown',event=>{
  const card=event.target.closest?.('.poster-item');
  if(!card||event.target.closest('.overflow')||event.button!==0)return;
  const token=Number(card.dataset.poster);
  const action=handlers.get(token);
  if(!action)return;
  holdPoint={x:event.clientX,y:event.clientY};
  holdTimer=setTimeout(()=>{heldCard=card;action()},480);
},{passive:true});
function stopHold(){clearTimeout(holdTimer);holdPoint=null}
document.addEventListener('pointermove',event=>{
  if(holdPoint&&Math.hypot(event.clientX-holdPoint.x,event.clientY-holdPoint.y)>12)stopHold();
},{passive:true});
document.addEventListener('pointerup',stopHold);
document.addEventListener('pointercancel',stopHold);
document.addEventListener('contextmenu',event=>{if(event.target.closest?.('.poster-item'))event.preventDefault()});
document.addEventListener('click',event=>{
  if(heldCard?.contains(event.target)){event.preventDefault();event.stopImmediatePropagation()}
  heldCard=null;
},true);

function posterMenu(t){
  const saved=inList(t),done=Boolean(watched(t));
  const item=t.kind==='jelly'?t:t.match;
  const shareId=online(t)?t.id:t.tmdb;
  const link=shareId&&/^\d+$/.test(shareId)
    ?'https://www.themoviedb.org/'+(t.kind==='tv'||t.type==='Series'?'tv':'movie')+'/'+shareId:'';
  let actions=btn(saved?'Remove from My List':'Save to My List',()=>toggle(t),'','1b')+
    btn(done?'Mark unwatched':'Mark watched',()=>markWatched(t),'','03')+
    btn('Custom lists',()=>listPicker(t),'','12');
  if(item&&playable(item)&&statusInfo.server&&!downloaded(item))actions+=btn('Download',()=>download(item),'','0a');
  actions+=btn('Share',()=>Device.share(nameOf(t)+(link?'\n'+link:'')),'','0c');
  openSheet(nameOf(t),'<div class="actions">'+actions+'</div>');
}

function seriesKey(t){
  if(t.kind==='tv')return 'tmdb:'+t.id;
  if(t.kind==='jelly'||t.kind==='download'){
    if(t.type==='Series')return 'jelly:'+t.id;
    if(t.seriesId)return 'jelly:'+t.seriesId;
  }
  return '';
}
function episodeAuto(t){
  const id=seriesKey(t);
  return id?btn(settings.autoplay?.[id]===false?'Autoplay next: Off':'Autoplay next: On',()=>{
    settings.autoplay={...settings.autoplay,[id]:settings.autoplay?.[id]===false};
    save('settings',settings);rerender();
  },'','22'):'';
}
function finishedNext(encoded){
  const t=JSON.parse(encoded);
  if(t.kind==='jelly'&&!statusInfo.server)return;
  play(t,resumeAt(t));
}
function replayEnabled(t){return settings.replayCaptions?.[seriesKey(t)||key(t)]??settings.replayDefault??true}

function playbackTarget(t){
  const selected=settings.playOptions?.[commonId(t)]?.source||settings.playOptions?.[key(t)]?.source||t.seriesSource;
  if(selected==='offline')return downloaded(t)||statusInfo.server&&t.match||t;
  if(selected==='jellyfin')return statusInfo.server?t.match||t:downloaded(t)||t;
  if(selected==='default')return t;
  return downloaded(t)||statusInfo.server&&t.match||t;
}
function playbackButton(t){
  const source=playbackTarget(t);
  const position=playbackHistory(source)||source.position?resumeAt(source):resumeAt(t);
  return btn(position?'Resume · '+timeText(position):'Play',()=>play(source,position),'gold','1a');
}
function stickyPlayback(t,episode){
  const target=episode||t;
  if(!playable(target))return '';
  return `<div class="play-dock"><div class="play-dock-copy"><strong>${esc(episode?nameOf(episode):t.title)}</strong>
    <small>${esc(sourceLabel(playbackTarget(target)))}</small></div>
    ${btn('Options',()=>playbackSheet(target),'','20')}${playbackButton(target)}</div>`;
}
function sourceLabel(t){
  return ({jelly:'Jellyfin',download:'Downloaded',local:'Local file'})[t.kind]||'Web player';
}
const audioLanguages=[['','Automatic'],['en','English'],['dv','Dhivehi'],['hi','Hindi'],['ta','Tamil'],
  ['ml','Malayalam'],['ko','Korean'],['ja','Japanese'],['zh','Chinese'],['es','Spanish'],['fr','French']];
async function playbackSheet(t){
  const options=settings.playOptions?.[commonId(t)]||settings.playOptions?.[key(t)]||{};
  const available=sourceChoices(t);
  const target=playbackTarget(t),page=current();
  const sourceOptions=target.kind==='download'&&t.kind!=='download'?'offline':
    target.kind==='jelly'&&t.match?'jellyfin':'default';
  const show=(editions=[])=>{
    if(current()!==page)return;
    const form=`<div class="play-options"><label>Source${select('play-source',available,sourceOptions)}</label>
      ${sourceOptions==='default'&&online(t)?'<label>Web player'+select('provider',providers.map((s,i)=>[i,s]),options.provider??settings.sources?.[t.kind+t.id]??settings.provider)+'</label>':''}
      ${editions.length?'<label>Edition'+select('edition',[['','Server default'],...editions],options.edition)+'</label>':''}
      <label>Audio language${select('audio-language',audioLanguages,options.audio||'')}</label>
      <label>Subtitles${select('subtitle-language',[['off','Off'],...audioLanguages],options.subtitles||'')}</label>
      <label>Replay 10 seconds with captions${select('caption-replay',[['on','On'],['off','Off']],replayEnabled(t)?'on':'off')}</label></div>`;
    openSheet('Playback options',form+btn('Apply',()=>{
      const source=$('#play-source').value;
      settings.playOptions={...settings.playOptions,[commonId(t)]:{
        source,edition:source===sourceOptions?$('#edition')?.value||'':'',provider:+($('#provider')?.value??options.provider??settings.provider),
        audio:$('#audio-language').value,subtitles:$('#subtitle-language').value
      }};
      settings.replayCaptions={...settings.replayCaptions,[seriesKey(t)||key(t)]:$('#caption-replay').value==='on'};
      const selected=playbackTarget(t);
      if(key(selected)!==key(t)){
        settings.playOptions[key(selected)]={...settings.playOptions[commonId(t)],source:'default'};
        settings.replayCaptions[seriesKey(selected)||key(selected)]=settings.replayCaptions[seriesKey(t)||key(t)];
      }
      save('settings',settings);
      if(source!==sourceOptions)return playbackSheet(t);
      rerender();
    },'gold','03'));
  };
  let editions=[];
  if(target.kind==='jelly'){
    try{
      const result=await jf('Items/'+encodeURIComponent(target.id)+'/PlaybackInfo');
      editions=(result.MediaSources||[]).filter(s=>s.Id).map(s=>[s.Id,s.Name||s.Id]);
    }catch(e){/* Server default remains available. */}
  }
  show(editions);
}

const backupSettings=['theme','rotate','global','provider','sources','shelves','autoplay','replayDefault','replayCaptions','playOptions','episodeGrid','personalMedia'];
function cleanBackupTitle(item){
  if(!item||typeof item!=='object'||!['movie','tv','jelly','download','local'].includes(item.kind)||typeof item.title!=='string')return null;
  if(!/^[a-z0-9:_./%-]{1,500}$/i.test(String(item.id)))return null;
  const title={};
  for(const name of ['kind','id','title','subtitle','year','minutes','rating','overview','genres','position','duration','done','type','season','episode','seriesId','seasonId','tmdb','language','played']){
    const value=item[name];
    if(typeof value==='string')title[name]=value.slice(0,1500);
    else if(typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))title[name]=value;
  }
  for(const name of ['poster','back'])if(typeof item[name]==='string'&&/^art\/[a-z0-9._/-]+$/i.test(item[name])&&!item[name].includes('..'))title[name]=item[name];
  return title;
}
function backupSnapshot(){
  return {format:'nightframe-android',version:1,createdAt:new Date().toISOString(),
    customLists:customLists.map(l=>({name:l.name,items:l.items.map(cleanBackupTitle).filter(Boolean)})),
    list:list.map(cleanBackupTitle).filter(Boolean),history:historyItems.map(cleanBackupTitle).filter(Boolean),
    preferences:safePreferences(Object.fromEntries(backupSettings.filter(k=>settings[k]!==undefined).map(k=>[k,settings[k]])))};
}
function safePreferences(input){
  const clean={};
  if(Number.isInteger(input.theme)&&input.theme>=0&&input.theme<=2)clean.theme=input.theme;
  if(Number.isInteger(input.provider)&&input.provider>=0&&input.provider<=4)clean.provider=input.provider;
  for(const k of ['rotate','global','replayDefault','episodeGrid','personalMedia'])if(typeof input[k]==='boolean')clean[k]=input[k];
  if(Array.isArray(input.shelves))clean.shelves=input.shelves.filter(x=>x&&homeShelves.some(s=>s[0]===x.id))
    .map(s=>({id:s.id,hidden:s.hidden===true,pinned:s.pinned===true})).slice(0,homeShelves.length);
  for(const name of ['sources','autoplay','replayCaptions','playOptions']){
    if(!input[name]||typeof input[name]!=='object')continue;
    const entries=Object.entries(input[name]).slice(0,1000).filter(([id])=>/^(movie|tv|tmdb|jelly|local|download)[:0-9][a-z0-9:_./%-]{0,500}$/i.test(id));
    clean[name]=Object.fromEntries(entries.flatMap(([id,value])=>{
      if(name==='autoplay'||name==='replayCaptions')return typeof value==='boolean'?[[id,value]]:[];
      if(name==='sources')return Number.isInteger(value)&&value>=0&&value<5?[[id,value]]:[];
      if(!value||typeof value!=='object')return [];
      return [[id,{source:['default','offline','jellyfin'].includes(value.source)?value.source:'default',
        edition:/^[a-z0-9-]{1,128}$/i.test(value.edition||'')?value.edition:'',
        provider:Number.isInteger(value.provider)&&value.provider>=0&&value.provider<5?value.provider:clean.provider??2,
        audio:audioLanguages.some(([code])=>code===value.audio)?value.audio:'',
        subtitles:value.subtitles==='off'||audioLanguages.some(([code])=>code===value.subtitles)?value.subtitles:''}]];
    }));
  }
  return clean;
}
function backupRestored(raw){
  try{
    const data=JSON.parse(raw);
    if(data.format!=='nightframe-android'||data.version!==1||!Array.isArray(data.list)||!Array.isArray(data.history)||
       !data.preferences||typeof data.preferences!=='object')throw Error();
    const saved=data.list.slice(0,1000).map(cleanBackupTitle).filter(Boolean);
    const history=data.history.slice(0,150).map(cleanBackupTitle).filter(Boolean);
    const prefs=safePreferences(data.preferences);
    const merge=(active,restored,limit)=>{
      const seen=new Set();
      return [...active,...restored].filter(t=>{const id=key(t);if(seen.has(id))return false;seen.add(id);return true}).slice(0,limit);
    };
    const groups=Array.isArray(data.customLists)?data.customLists.slice(0,100).filter(l=>l&&typeof l.name==='string'&&Array.isArray(l.items)).map(l=>({
      name:l.name.trim().slice(0,45),items:l.items.slice(0,1000).map(cleanBackupTitle).filter(Boolean)
    })).filter(l=>l.name):[];
    const changed=Object.keys(prefs).filter(k=>JSON.stringify(settings[k])!==JSON.stringify(prefs[k]));
    const labels={theme:'Theme',rotate:'Hero rotation',global:'Jellyfin search',provider:'Default player',sources:'Preferred players',
      shelves:'Home shelves',autoplay:'Autoplay',replayDefault:'Caption replay',replayCaptions:'Caption overrides',
      playOptions:'Playback options',episodeGrid:'Episode layout',personalMedia:'Personal media'};
    const stamp=new Date(data.createdAt);
    const date=Number.isFinite(stamp.getTime())?stamp.toLocaleString():'Date unavailable';
    const check=(id,text)=>`<label class="search-check"><input id="${id}" type="checkbox" checked> ${esc(text)}</label>`;
    openSheet('Restore Nightframe','<p>'+esc(date)+'</p>'+
      check('restore-lists',saved.length+' My List titles · '+groups.length+' custom lists')+
      check('restore-history',history.length+' history entries')+
      check('restore-prefs',changed.length+' preference changes')+
      '<p class="muted">'+esc(changed.map(k=>labels[k]||k).join(', ')||'Preferences already match.')+'</p>'+
      btn('Restore selected',()=>{
        if(!$('#restore-lists').checked&&!$('#restore-history').checked&&!$('#restore-prefs').checked)return toast('Select what to restore.');
        if($('#restore-lists').checked){
          list=merge(list,saved,1000);
          for(const group of groups){
            const existing=customLists.find(l=>normalized(l.name)===normalized(group.name));
            if(existing)existing.items=merge(existing.items,group.items,1000);else customLists.push(group);
          }
          save('list',list);save('customLists',customLists);
        }
        if($('#restore-history').checked){historyItems=merge(historyItems,history,150);save('history',historyItems)}
        if($('#restore-prefs').checked){Object.assign(settings,prefs);save('settings',settings)}
        toast('Backup restored');rerender();
      },'gold','03'));
  }catch(e){toast('This file is not a supported Nightframe backup.')}
}

function showWhatsNew(){
  const notes={
    '1.4.0':['Start browsing as shelves load and search as you type.',
      'Organize custom lists and track your next episode or franchise title.',
      'Search Settings, inspect storage and choose what to restore.'],
    '1.5.1':['Tap a poster to open its details. Back returns to the same shelf and scroll position.',
      'Browse with smoother banner changes, menus and player controls.',
      'Nightframe follows your device’s reduced motion setting.'],
    '1.5.2':['The navigation bar stays in place while pages and title details move.',
      'Posters fade into full-width artwork when the new image is ready.']
  }[appVersion];
  if(!notes||read('seenVersion','')===appVersion)return;
  const dismiss=()=>save('seenVersion',appVersion);
  openSheet('What’s new in '+appVersion,
    '<ul class="release-list">'+notes.map(note=>'<li>'+esc(note)+'</li>').join('')+'</ul>'+
    btn('Done',closeSheet,'gold','03'),dismiss);
}
