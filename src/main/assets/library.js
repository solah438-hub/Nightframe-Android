'use strict';


function undoAction(label,undo){
  const notice=$('#undo');
  clearTimeout(notice.timer);
  Motion.message(notice,'<span>'+esc(label)+'</span>'+btn('Undo',()=>{
    clearTimeout(notice.timer);
    Motion.message(notice,'');
    undo();rerender();
  },'link'));
  notice.timer=setTimeout(()=>Motion.message(notice,''),6000);
}
function inList(t){
  return list.find(item=>commonId(item)===commonId(t));
}
function markWatched(t){
  const old=historyItems.slice();
  const done=!watched(t);
  track({...t,done,position:0});
  rerender();
  undoAction(done?'Marked watched':'Marked unwatched',()=>{
    historyItems=old;save('history',historyItems);
  });
}
function newList(item){
  openSheet('New list','<label>List name<input id="list-name" maxlength="45" placeholder="Weekend"></label>'+
    btn('Create',()=>{
      const name=$('#list-name').value.trim();
      if(!name||customLists.some(l=>normalized(l.name)===normalized(name)))return toast('Enter a unique list name.');
      customLists.push({name,items:item?[item]:[]});
      save('customLists',customLists);rerender();
    },'gold','1b'));
}
function listPicker(item){
  openSheet('Custom lists',customLists.map(l=>{
    const exists=l.items.some(t=>commonId(t)===commonId(item));
    return tile(exists?'03':'1b',l.name,exists?'Remove from list':'Add to list',()=>{
      l.items=exists?l.items.filter(t=>commonId(t)!==commonId(item)):[item,...l.items];
      save('customLists',customLists);rerender();
    });
  }).join('')+btn('New list',()=>newList(item),'gold','1b'));
}
function listPage(p){
  const entry=customLists.find(l=>l.name===p.name);
  if(!entry)return '<p>List unavailable.</p>';
  return '<h1>'+esc(entry.name)+'</h1>'+btn('Delete list',()=>openSheet('Delete '+entry.name+'?',
    btn('Delete list',()=>{
      customLists=customLists.filter(l=>l!==entry);
      save('customLists',customLists);closeSheet();backPage();
    },'gold')),'link','26')+
    (entry.items.length?grid(entry.items):'<p>Press and hold a poster to add it to this list.</p>');
}
function customListRows(){
  return '<section><div class="heading"><h2>Custom lists</h2>'+btn('New list',()=>newList(),'link','1b')+
    '</div>'+customLists.map(l=>tile('12',l.name,l.items.length+' titles',()=>go('List',{name:l.name}))).join('')+'</section>';
}

async function unifiedTitle(t){
  if(t.kind==='local'||t.episode!=null)return t;
  const copy=downloaded(t);
  let server=t.kind==='jelly'?t:t.match;
  if(!server&&copy&&statusInfo.server){
    const data=await jf('Items?ids='+encodeURIComponent(copy.id)+'&fields=Overview,Genres,ProviderIds').catch(()=>null);
    const record=data?.Items?.find(x=>x.Id===copy.id);
    if(record)server=jelly(record);
  }
  const tmdbId=online(t)?t.id:t.tmdb;
  let title=t;
  if(!online(t)&&statusInfo.tmdb&&tmdbId){
    const type=mediaType(t);
    const data=await tmdb(type+'/'+tmdbId+'?append_to_response=credits,videos,recommendations').catch(()=>null);
    if(data)title={...movie(data,type),match:server?.kind==='jelly'?server:undefined};
  }
  if(online(title)&&statusInfo.server&&!title.match&&title.title){
    if(server?.kind==='jelly'&&commonId(server)===commonId(title))return {...title,match:server};
    const matches=await serverRows(isSeries(title)?'Series':'Movie',1,title.title).catch(()=>[]);
    const match=matches.find(x=>commonId(x)===commonId(title));
    if(match)title={...title,match};
  }
  if(title.kind==='download'&&server)title=server;
  return title;
}

function sourceChoices(t){
  const choices=[['default',sourceLabel(t)]];
  if(t.match&&statusInfo.server)choices.push(['jellyfin','Jellyfin']);
  if(t.kind!=='download'&&downloaded(t))choices.push(['offline','Downloaded']);
  return choices;
}
function sourceButtons(t){
  const choices=sourceChoices(t);
  if(choices.length<2)return '';
  const selected=playbackTarget(t);
  return '<div class="actions source-options">'+choices.map(([id,label])=>btn(label,()=>{
    const identity=commonId(t);
    settings.playOptions={...settings.playOptions,[identity]:{...settings.playOptions?.[identity],source:id}};
    save('settings',settings);rerender();
  },label===sourceLabel(selected)?'active':'')).join('')+'</div>';
}

function seasonProgress(episodes){
  if(!episodes.length)return '';
  const watchedCount=episodes.filter(watched).length;
  const last=lastPlayed(episodes);
  const next=episodes.find(e=>!watched(e));
  return `<div class="season-summary"><span>${watchedCount} of ${episodes.length} watched</span>
    <progress value="${watchedCount}" max="${episodes.length}"></progress>
    ${next?btn('Next unwatched',()=>openTitle(next),'link','22'):''}</div>`+
    (last?'<p class="muted">Last played · '+esc(nameOf(last))+'</p>':'');
}
function sameEpisode(a,b){return commonId(a)===commonId(b)||a.match&&playbackKey(a.match)===playbackKey(b)}
function lastPlayed(episodes){
  return historyItems.find(h=>h.episode!=null&&episodes.some(e=>sameEpisode(e,h)));
}
