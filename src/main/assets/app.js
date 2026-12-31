'use strict';
const $=s=>document.querySelector(s), main=$('main'), root=document.documentElement;
function read(key,def){try{return JSON.parse(localStorage.getItem(key)||'null')??def}catch(e){return def}}
function save(key,value){
  try{localStorage.setItem(key,JSON.stringify(value))}
  catch(e){toast('Storage full. Clear the cache in Settings.')}
}
const settings=read('settings',{theme:0,rotate:true,global:true,provider:2});
let historyItems=read('history',[]), list=read('list',[]), downloads=read('downloads',[]);
let customLists=read('customLists',[]);
let statusInfo={},stack=[{page:'Home'}],epoch=0,timer,msgTimer,serial=0,appVersion='';
let updateInfo=null;
const requests=new Map(),handlers=new Map(),running=new Set();
function call(op,input={}){
  return new Promise((resolve,reject)=>{
    const id=++serial;
    requests.set(id,{resolve,reject});
    Device.call(id,op,JSON.stringify(input));
  });
}
function reply(id,error,data){
  const r=requests.get(id);if(!r)return;
  requests.delete(id);
  if(error)r.reject(new Error(error));else r.resolve(data);
}
function toast(msg){
  clearTimeout(msgTimer);Motion.message($('#toast'),esc(msg));
  msgTimer=setTimeout(()=>Motion.message($('#toast'),''),4200);
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function icon(hex){return `<i aria-hidden="true">&#xe0${hex};</i>`}
function bind(fn){
  const id=++serial;handlers.set(id,fn);return `data-action="${id}"`;
}
function btn(label,fn,style='',glyph=''){
  return `<button class="${style}" ${bind(fn)}>${glyph?icon(glyph):''}${esc(label)}</button>`;
}
const tile=(glyph,title,hint,fn)=>`<button class="tile" ${bind(fn)}>${icon(glyph)}<span class="space">${esc(title)}<small>${esc(hint)}</small></span>${icon('06')}</button>`;
document.addEventListener('click',async event=>{
  const control=event.target.closest('[data-nav]');
  if(control){
    // Older Android WebViews keep a focus ring after a tap. Keep keyboard focus.
    if(event.detail>0)control.blur();
    const page=control.dataset.nav;
    if(page==='Back')backPage();
    else if(page!==current().page)go(page,{},control.closest('nav')!==null||page==='Home');
    return;
  }
  const el=event.target.closest('[data-action]');
  if(!el||el.disabled)return;
  const fn=handlers.get(+el.dataset.action);if(!fn)return;
  Motion.rememberTrigger(el);
  el.disabled=true;
  try{await fn()}catch(e){toast(e.message)}finally{el.disabled=false;Motion.rememberTrigger(null)}
});
document.addEventListener('error',e=>{
  const img=e.target;
  if(img.tagName!=='IMG')return;
  const fallback=img.dataset.fallback;
  if(fallback){
    delete img.dataset.fallback;
    img.src=fallback;
  }else img.remove();
},true);
function theme(){
  root.dataset.theme=settings.theme;
  root.style.setProperty('--wall',settings.wall?'url(wall?v='+settings.wall+')':'url(CharcoalPlaster.png)');
  save('settings',settings);
}
function wallChanged(){settings.wall=Date.now();theme();render()}
const current=()=>stack[stack.length-1];
function go(page,args={},reset=false){
  const previous=current();
  const order=['Home','Films','Series','New & Popular','Jellyfin','My Nightframe'];
  const direction=order.indexOf(page)<order.indexOf(previous.page)?-1:1;
  if(current().page==='Search')resetSearch();
  else{
    rememberPage();
    if(page==='Details'&&!reset)Motion.park(previous);
  }
  if(reset)stack=page==='Home'?[]:[{page:'Home'}];
  stack.push({page,...args});
  render(false,page==='Details'?'open':reset?'tab':'forward',reset?direction:1,args.anchor);
}
function backPage(){
  if(closeSheet())return true;
  if(stack.length<2)return false;
  const leaving=stack.pop();
  render(true,leaving.page==='Details'?'return':'back',-1,leaving.anchor);
  return true;
}
function update(args){Object.assign(current(),args);render(false,'section',1)}
function rerender(){rememberPage();render(true)}
const nav=[['Home','13'],['Films','08'],['Series','12'],['Jellyfin','18'],['My Nightframe','23']];
function loading(page){
  const shelf=['Home','Films','Series','New & Popular'].includes(page);
  const detail=page==='Details';
  return '<div class="loading-page '+(shelf?'loading-shelves':detail?'loading-detail':'loading-grid')+'" role="status" aria-label="Loading '+esc(page)+'">'+
    '<div class="loading-line"></div><div aria-hidden="true">'+
    (shelf||detail?'<div class="skeleton skeleton-hero"><span></span><span></span></div>':'')+
    '<div class="skeleton skeleton-title"></div><div class="skeleton-posters">'+
    '<div class="skeleton"></div>'.repeat(detail?3:6)+'</div></div></div>';
}
function shell(p){
  const header=$('header'),bar=$('nav');
  if(!header.firstElementChild){
    header.innerHTML=`<button aria-label="Back" data-nav="Back">${icon('01')}</button>
      <button class="brand" data-nav="Home"><img src="Nightframe.png" alt="">Nightframe</button><span class="space"></span>`+
      [['Search','1f'],['Settings','20']].map(([name,i])=>`<button aria-label="${name}" data-nav="${name}">${icon(i)}</button>`).join('');
  }
  const connected=Boolean(statusInfo.server);
  if(!bar.firstElementChild||bar.dataset.connected!==String(connected)){
    bar.dataset.connected=String(connected);
    bar.innerHTML=nav.filter(([name])=>name!=='Jellyfin'||connected)
      .map(([name,i])=>`<button data-nav="${name}">${icon(i)}${name==='My Nightframe'?'My List':name}</button>`).join('');
  }
  for(const button of header.querySelectorAll('button')){
    const name=button.dataset.nav;
    if(name==='Back')button.disabled=stack.length<2;
    else button.classList.toggle('accent',name!=='Home'&&name===p.page);
  }
  for(const button of bar.querySelectorAll('button')){
    const name=button.dataset.nav;
    button.classList.toggle('current',name===p.page);
    if(name===p.page)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
}
async function render(restore=false,mode='refresh',direction=1,anchor=null){
  const p=current(),version=++epoch;
  cancelSearch();
  clearInterval(timer);closeSheet(false);handlers.clear();Motion.message($('#undo'),'');theme();
  shell(p);
  let preview=false;
  const present=(html,resume=false)=>{
    root.dataset.page=p.page;
    Motion.screen(html,p,restore,mode,direction,anchor,()=>{
      if(p.hero)showHero(p,resume);
    });
  };
  if(mode==='return'&&p.parked){
    const parked=p.parked;
    delete p.parked;
    for(const [id,fn] of parked.handlers)handlers.set(id,fn);
    present(parked.content,true);
    if(p.page==='Guide')refreshGuide(p,version);
    if(p.pending)fillShelves(p,version);
    if(parked.changed())Motion.refreshCards(p);
    return;
  }
  if(mode==='open'&&Motion.enabled()){
    preview=true;
    present(detailHero(p.item)+loading('Details'));
  }
  const skeleton=setTimeout(()=>{
    if(epoch===version&&!preview&&mode!=='return'&&mode!=='refresh'){
      preview=true;present(loading(p.page));
    }
  },110);
  try{
    let html;
    switch(p.page){
      case 'Home':case 'Films':case 'Series':case 'New & Popular':html=await home(p);break;
      case 'Settings':html=preferences();break;
      case 'Jellyfin':html=await jellyPage(p);break;
      case 'Search':html=await searchPage(p);break;
      case 'My Nightframe':html=personal();break;
      case 'List':html=listPage(p);break;
      case 'Details':html=await details(p);break;
      case 'Guide':html=guide(p.name);break;
      case 'Shelf':html=await shelf(p);break;
    }
    if(epoch!==version)return;
    if(preview&&mode==='open')Motion.hydrate(html);
    else if(preview){mode='refresh';present(html)}
    else present(html);
    if(p.pending)fillShelves(p,version);
    if(p.page==='Search')wireSearch(p,restore);
    if(p.page==='Settings')wireSettings(p);
    if(p.page==='Guide')refreshGuide(p,version);
  }catch(e){
    if(version===epoch)present(`<h1>${esc(p.page)}</h1><p>${esc(e.message)}</p>`+btn('Retry',()=>render(),'gold','1c')+' '+btn('Settings',()=>go('Settings')));
  }finally{clearTimeout(skeleton)}
}
const key=t=>t.kind+':'+t.id+(t.episode!=null&&t.kind==='tv'?':'+t.season+':'+t.episode:'');
const find=(items,t)=>items.find(x=>key(x)===key(t));
const meta=t=>[t.year,t.minutes?Math.round(t.minutes)+' min':'',t.rating?'★ '+Number(t.rating).toFixed(1):'',t.genres].filter(Boolean).join('  ·  ');
function image(src,alt='',fallback=''){
  if(!src)return '';
  const retry=fallback&&fallback!==src?' data-fallback="'+esc(fallback)+'"':'';
  return `<img loading="lazy" src="${esc(src)}" alt="${esc(alt)}"${retry}>`;
}
function episodeImage(t){
  // Older saved Jellyfin episodes may still point at the series poster.
  if(t.kind==='jelly'||t.kind==='download'){
    const primary='art/'+t.id+'/Primary';
    const fallback=t.back||(t.poster!==primary?t.poster:'');
    return image(primary,'',fallback);
  }
  return image(t.back||t.poster,'',t.poster);
}
const nameOf=t=>t.title+(t.episode!=null?' · S'+t.season+' E'+t.episode:'');
const openTitle=t=>go('Details',{item:t,anchor:Motion.origin(t)});
function card(t){
  const h=playbackHistory(t),pct=h?.done?100:h?.duration?Math.min(100,h.position*100/h.duration):0;
  const episode=t.episode!=null;
  const art=episode?episodeImage(t):image(t.poster||t.back);
  return `<div class="poster-item${t.lastPlayed?' last-episode':''}" ${bind(()=>posterMenu(t)).replace("data-action","data-poster")}><button class="card" aria-description="Press and hold for options" ${bind(()=>openTitle(t))}><span data-art="${esc(key(t))}" class="poster${episode?' episode-still':''}">${icon(t.kind==='local'?'10':'08')}${art}
    ${t.kind==='jelly'||t.kind==='download'||t.match?'<span class="badge">'+(t.kind==='download'?'Offline':'Jellyfin')+'</span>':''}
    ${pct?'<span class="track" style="width:'+pct+'%"></span>':''}</span><b>${esc(episode?'E'+t.episode+' · '+(t.subtitle||t.title):nameOf(t))}</b>
    <small>${esc(t.lastPlayed?'Last played':h?.done?'Watched':episode?t.title:t.year||t.kind)}</small></button></div>`;
}
const grid=items=>'<div class="grid">'+items.map(card).join('')+'</div>';
function row(title,items,path){
  if(!items.length)return '';
  return `<section><div class="heading"><h2>${esc(title)}</h2>${btn('See all',()=>go('Shelf',{title,items,path}),'link','06')}</div><div class="scroll">${items.map(card).join('')}</div></section>`;
}
async function shelf(p){
  let items=p.items;
  if(p.index)items=await catalogRows(p.path,p.index);
  return '<h1>'+esc(p.title)+'</h1>'+grid(items)+pager(p,items.length,20,!!p.path);
}
function pager(p,size,limit,more=true){
  const page=p.index||1;
  return '<section class="actions">'+(page>1?btn('Previous',()=>update({index:page-1}),'','05'):'')+
    (size>=limit&&more?btn('Next page',()=>update({index:page+1}),'','06'):'')+'</section>';
}
const cache=new Map();
const inFlight=new Map();
async function api(op,path){
  const k=op+':'+(op==='jf'?statusInfo.account:'')+':'+path;
  if(op==='jf'&&cache.has(k)&&Date.now()-cache.get(k).time<120000)return cache.get(k).data;
  if(inFlight.has(k))return inFlight.get(k);
  const request=call(op,{path}).then(data=>{
    if(op==='jf'){
      if(cache.size>80)cache.delete(cache.keys().next().value);
      cache.set(k,{data,time:Date.now()});
    }
    return data;
  }).finally(()=>inFlight.delete(k));
  inFlight.set(k,request);
  return request;
}
const tmdb=path=>api('tmdb',path);
const jf=path=>api('jf',path+(path.includes('?')?'&':'?')+'userId='+encodeURIComponent(statusInfo.account));
function movie(v,type){
  return {kind:v.media_type||type,id:String(v.id),title:v.title||v.name,overview:v.overview,
    poster:v.poster_path?'art/w342'+v.poster_path:'',back:v.backdrop_path?'art/w1280'+v.backdrop_path:'',
    year:(v.release_date||v.first_air_date||'').slice(0,4),minutes:v.runtime,rating:v.vote_average,
    genres:v.genres?.slice(0,3).map(g=>g.name).join(', '),genreIds:v.genre_ids,language:v.original_language};
}
function jelly(v){
  return {kind:'jelly',id:v.Id,title:v.SeriesName||v.Name,subtitle:v.SeriesName?v.Name:'',type:v.Type,
    overview:v.Overview,poster:'art/'+v.Id+'/Primary',back:v.BackdropImageTags?.length?'art/'+v.Id+'/Backdrop':'',
    year:v.ProductionYear,minutes:v.RunTimeTicks/600000000,rating:v.CommunityRating,genres:v.Genres?.slice(0,3).join(', '),
    season:v.ParentIndexNumber,episode:v.Type==='Episode'?v.IndexNumber:undefined,
    tmdb:v.ProviderIds?.Tmdb,position:(v.UserData?.PlaybackPositionTicks||0)/10000,played:v.UserData?.Played,
    seriesId:v.SeriesId,seasonId:v.SeasonId,language:v.OriginalLanguage||v.MediaStreams?.find(s=>s.Type==='Audio'&&s.IsDefault)?.Language||v.MediaStreams?.find(s=>s.Type==='Audio')?.Language};
}
async function catalogRows(path,page=1){
  const data=await tmdb(path+(path.includes('?')?'&':'?')+'page='+page);
  return data.results.filter(v=>v.media_type!=='person').map(v=>movie(v,path.includes('tv')?'tv':'movie'));
}
async function serverRows(type='Movie',page=1,query='',sort='SortName'){
  const path='Items?recursive=true&includeItemTypes='+type+'&fields=Overview,Genres,ProviderIds,MediaStreams&limit=48&startIndex='+(page-1)*48+
    '&sortBy='+sort+(sort==='DateCreated'?'&sortOrder=Descending':'')+'&searchTerm='+encodeURIComponent(query);
  return (await jf(path)).Items.map(jelly);
}
function showHero(p,resume=false){
  const items=p.hero,el=$('#hero');
  if(!el||!items.length)return;
  function step(n){
    el.querySelectorAll('[data-action]').forEach(node=>handlers.delete(+node.dataset.action));
    p.slide=((p.slide||0)+n+items.length)%items.length;
    const t=items[p.slide];
    el.dataset.art=key(t);
    Motion.swap(el,image(t.back||t.poster||'Arrival.png')+`<article><div class="meta">${esc(meta(t))}</div>
      <h1>${esc(t.title)}</h1><p>${esc(t.overview)}</p><div class="row">${btn('View details',()=>openTitle(t),'gold','11')}
      <span class="space"></span>${items.length>1?btn('‹',()=>step(-1),'clean')+(p.slide+1)+' / '+items.length+btn('›',()=>step(1),'clean'):''}</div></article>`,'hero',n||1);
  }
  el.refreshHero=()=>step(0);
  if(!resume)step(0);
  let start=null;
  function resetRotation(){
    clearInterval(timer);
    if(settings.rotate)timer=setInterval(()=>{if(items.length>1&&!document.hidden&&scrollY<200)step(1)},8500);
  }
  if(resume){resetRotation();return}
  el.addEventListener('touchstart',event=>{
    start=event.touches.length===1?event.touches[0]:null;
  },{passive:true});
  el.addEventListener('touchcancel',()=>{start=null});
  el.addEventListener('touchend',event=>{
    if(!start||items.length<2)return;
    const touch=event.changedTouches[0];
    const dx=touch.clientX-start.clientX,dy=touch.clientY-start.clientY;
    start=null;
    if(Math.abs(dx)<42||Math.abs(dx)<Math.abs(dy)*1.5)return;
    if(event.cancelable)event.preventDefault();
    step(dx<0?1:-1);
    resetRotation();
  },{passive:false});
  resetRotation();
}
const welcome={kind:'movie',title:'Arrival',id:'329865',back:'Arrival.png',year:'2016',minutes:116,genres:'Sci-Fi',
  overview:'A linguist is called in to communicate with visitors from another world as twelve mysterious spacecraft appear across Earth.'};
const connect=()=>tile('20','Connect TMDB','Unlock films, series, trailers and recommendations.',()=>go('Settings'));
const servers=()=>tile('18','Connect Jellyfin','Browse your own server and save videos offline.',()=>go('Settings'));
const local=()=>tile('10','Open a video','Play a file from your phone or connected storage.',()=>Device.pick(false));
const guidesMenu=()=>'<section><div class="heading"><h2>Release guides</h2></div>'+tile('12','Marvel Cinematic Universe','Explore the films by phase',()=>go('Guide',{name:'Marvel'}))+tile('12','DC Cinematic Universes','Explore both universes',()=>go('Guide',{name:'DC'}))+'</section>';
function guide(name){
  const dc=name==='DC';
  const entries=Object.entries(guides).filter(([group])=>group.startsWith(dc?'DC':'Phase'));
  const added=read('guide-'+name,[]);
  if(added.length)entries.push(['Latest releases',added]);
  const items=entries.flatMap(([,titles])=>titles);
  const next=items.find(t=>!watched(t));
  const seen=items.filter(watched).length;
  let num=0;
  return '<h1>'+name+'</h1><div class="season-summary"><span>'+seen+' of '+items.length+' watched</span>'+
    '<progress value="'+seen+'" max="'+items.length+'"></progress>'+
    (next?btn('Next unwatched',()=>openTitle(next),'link','22'):'')+'</div>'+
    entries.map(([group,titles])=>'<section><h2>'+esc(group)+'</h2>'+titles.map(t=>{
      const done=watched(t),upNext=t===next;
      return '<div class="guide-entry'+(upNext?' last-episode':'')+'">'+
        '<button class="episode" '+bind(()=>openTitle(t))+'><span class="accent">'+String(++num).padStart(2,'0')+'</span>'+
        '<span class="space">'+esc(t.title)+'<small>'+esc(t.year)+(t.kind==='tv'?' · Series':' · Film')+(upNext?' · Next unwatched':'')+'</small></span></button>'+
        btn(done?'Watched':'Mark watched',()=>markWatched(t),done?'active':'link',done?'03':'0d')+'</div>';
    }).join('')+'</section>').join('');
}
function tabs(labels,active,select){
  return '<div class="scroll tabs">'+labels.map(x=>btn(x,()=>select(x),x===active?'active':'')).join('')+'</div>';
}
const continuing=continueShelf;
async function homeContent(p,html){
  const layout=homeLayout().filter(s=>!s.hidden).sort((a,b)=>Number(b.pinned)-Number(a.pinned));
  const shelves=layout.map(({id})=>{
    const [,title,path]=homeShelves.find(row=>row[0]===id);
    if(id==='continue')return {id,markup:continuing()};
    if(id==='saved')return {id,markup:row(title,downloads)};
    if(id==='recent'?!statusInfo.server:!statusInfo.tmdb)return {id,markup:''};
    const request=id==='recent'?serverRows('Movie,Series',1,'','DateCreated'):catalogRows(path);
    const slot={id,title,path};
    slot.promise=request.then(items=>{slot.items=items},()=>{slot.items=[];slot.failed=true});
    return slot;
  });
  const pending=shelves.filter(s=>s.promise);
  if(!shelves.some(s=>s.markup)&&pending.length){
    await new Promise(resolve=>{
      let remaining=pending.length;
      const fallback=setTimeout(resolve,3500);
      for(const shelf of pending)shelf.promise.then(()=>{
        if(shelf.items.length||!--remaining){clearTimeout(fallback);resolve()}
      });
    });
  }
  p.hero=shelves.flatMap(s=>s.items||[]).filter(t=>t.back).slice(0,6);
  if(!p.hero.length)p.hero=[welcome];
  p.pending=pending.filter(s=>!s.items);
  return html+'<div class="hero" id="hero"></div>'+shelves.map(s=>{
    if(s.markup!==undefined)return '<div id="shelf-'+s.id+'">'+s.markup+'</div>';
    if(s.items)return shelfContent(s);
    return `<div id="shelf-${s.id}" class="pending-shelf"><h2>${esc(s.title)}</h2><div class="skeleton skeleton-title"></div></div>`;
  }).join('')+(settings.personalMedia?'<section><h2>Personal media</h2>'+local()+(statusInfo.server?'':servers())+(statusInfo.tmdb?'':connect())+'</section>':'')+guidesMenu();
}

function shelfContent(s){
  if(s.failed)return '<section><h2>'+esc(s.title)+'</h2>'+btn('Retry',()=>rerender(),'link','1c')+'</section>';
  return row(s.title,s.items,s.path);
}

function fillShelves(p,version){
  const pending=p.pending;
  for(const shelf of pending)shelf.promise.then(()=>{
    if(epoch!==version)return;
    p.pending=p.pending.filter(item=>item!==shelf);
    const slot=$('#shelf-'+shelf.id);
    if(!slot)return;
    slot.className='';
    Motion.swap(slot,shelfContent(shelf));
    const options=shelf.items.filter(t=>t.back);
    if(!options.length)return;
    const needsHero=p.hero[0]===welcome;
    if(needsHero)p.hero.length=0;
    for(const item of options)if(p.hero.length<6&&!find(p.hero,item))p.hero.push(item);
    if(needsHero){
      p.slide=0;
      $('#hero')?.refreshHero?.();
    }
  });
}
function discoveryRows(page){
  const type=page==='Series'?'tv':'movie';
  const rows=page==='New & Popular'?[['New in cinemas','movie/now_playing'],['On the air','tv/on_the_air'],['Coming soon','movie/upcoming'],['Trending today','trending/all/day']]:
    [['Popular '+page.toLowerCase(),type+'/popular'],['Top rated',type+'/top_rated'],
    ...[['Action',type==='tv'?10759:28],['Sci-Fi',type==='tv'?10765:878],['Crime',80],['Drama',18],['Animation',16]].map(([n,id])=>[n,'discover/'+type+'?with_genres='+id]),
    ...[['Korean','ko'],['Japanese','ja'],['Chinese','zh']].map(([n,id])=>[n,'discover/'+type+'?with_original_language='+id])];
  return rows;
}

async function warmCatalog(){
  if(!statusInfo.tmdb)return;
  const paths=[...new Set([...homeShelves.map(s=>s[2]),...['Films','Series','New & Popular'].flatMap(page=>discoveryRows(page).map(row=>row[1]))].filter(Boolean))];
  const loaded=read('catalogBuilt',0);
  if(loaded&&Date.now()>=loaded&&Date.now()-loaded<432000000)return;
  let failed=0,queue=paths.slice();
  const worker=async()=>{
    while(queue.length&&failed<4){
      const path=queue.shift();
      try{await catalogRows(path)}catch(error){failed++}
    }
  };
  await Promise.all(Array.from({length:4},worker));
  if(!failed)save('catalogBuilt',Date.now());

}

async function home(p){
  const page=p.page,home=page==='Home';
  let html=tabs(['Home','Films','Series','New & Popular'],page,x=>go(x,{},true));
  if(home)return homeContent(p,html);
  if(!statusInfo.tmdb)return html+'<h1>'+page+'</h1>'+connect()+guidesMenu();
  const rows=discoveryRows(page);
  const data=await Promise.all(rows.map(async ([title,path])=>[title,await catalogRows(path).catch(()=>[]),path]));
  p.hero=data.flatMap(r=>r[1]).filter(t=>t.back).slice(0,6);
  if(!data.some(r=>r[1].length))throw Error('No titles available. Check TMDB and your network.');
  return html+(p.hero.length?'<div class="hero" id="hero"></div>':'')+data.map(r=>row(...r)).join('');
}
async function jellyPage(p){
  if(!statusInfo.server)return '<h1>Jellyfin</h1>'+servers();
  const filter=p.filter||'Movies';
  const items=await serverRows(filter==='Movies'?'Movie':filter==='Series'?'Series':'Movie,Series',p.index||1,p.query||'',filter==='Recently added'?'DateCreated':'SortName');
  return `<div class="heading"><h1>Jellyfin</h1>${btn('Search',()=>go('Search',{server:true}),'link','1f')}</div>`+
    tabs(['Movies','Series','Recently added'],filter,x=>update({filter:x,index:1}))+
    (items.length?grid(items):'<p>No titles here.</p>')+pager(p,items.length,48);
}
function searchFields(){
  return {query:$('#query').value.trim(),type:$('#type').value,year:$('#year').value.trim(),score:+$('#score').value,genre:+$('#genre').value,language:$('#language').value,unwatched:$('#unwatched').checked};
}
function select(id,values,selected){
  return `<select id="${id}" aria-label="${id}">${values.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(selected)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
}
const genreNames={18:'Drama',80:'Crime',35:'Comedy',16:'Animation',99:'Documentary',28:'Action',878:'Science Fiction'};
function personal(){
  return '<h1>My Nightframe</h1>'+local()+continuing()+row('My List',list)+customListRows()+row('Downloads',downloads)+row('Watch History',historyItems)+
    (!list.length&&!historyItems.length&&!downloads.length?'<p>Save a title with + My List or open a local video to get started.</p>':'');
}
function toggle(t){
  const existing=inList(t);
  const index=list.indexOf(existing);
  if(existing)list.splice(index,1);else list.unshift(t);
  save('list',list);rerender();
  if(existing)undoAction('Removed from My List',()=>{
    if(!inList(existing))list.splice(index,0,existing);
    save('list',list);
  });
}
function track(t){
  historyItems=[t,...historyItems.filter(x=>commonId(x)!==commonId(t))].slice(0,150);
  save('history',historyItems);
}
function progress(k,position,duration,next){
  const t=historyItems.find(x=>key(x)===k);if(!t)return;
  track({...t,position,duration,done:Boolean(next)||duration>0&&position>=duration*.95});
  if(next)finishedNext(next);else rerender();
}
function localFile(id,title){openTitle({kind:'local',id,title})}
const providers=['Vidora','VidSrc','VidRift','Videasy (WS)','VidAPI'];
const online=t=>t.kind==='tv'||t.kind==='movie';
function play(t,position=0){
  if(t.kind==='jelly'&&!statusInfo.server){const copy=downloaded(t);if(copy)return play(copy,position);toast('Connect Jellyfin to play this title.');return}
  const options=settings.playOptions?.[key(t)]||settings.playOptions?.[commonId(t)]||{};
  const item={...t,key:key(t),position,done:false};
  if(online(t))item.provider=options.provider??settings.sources?.[t.kind+t.id]??settings.provider;
  else delete item.provider;
  if(settings.hiddenResumes?.[playbackKey(t)]){
    delete settings.hiddenResumes[playbackKey(t)];save('settings',settings);
  }
  track(item);
  Device.play(JSON.stringify({...item,edition:options.edition,audio:options.audio,subtitles:options.subtitles,
    autoplay:settings.autoplay?.[seriesKey(t)]!==false,replayCaptions:replayEnabled(t),
    nextOffline:t.kind==='download'&&t.seriesId?downloads.filter(x=>x.seriesId===t.seriesId&&(+x.season>+t.season||x.season===t.season&&+x.episode>+t.episode))
      .sort((a,b)=>a.season-b.season||a.episode-b.episode)[0]:undefined}));
}
async function download(t){
  if(running.has(t.id)||downloaded(t))return;
  running.add(t.id);toast('Downloading. Keep Nightframe open until it finishes.');
  try{
    await call('download',{id:t.id});
    downloads.unshift({...t,kind:'download',position:0});save('downloads',downloads);
    toast('Saved in My Nightframe');rerender();
  }finally{running.delete(t.id)}
}
async function removeDownload(t){
  await call('delete',{id:t.id});
  downloads=downloads.filter(x=>key(x)!==key(t));save('downloads',downloads);
  const replaceCopy=item=>key(item)===key(t)?{...item,kind:'jelly'}:item;
  list=list.map(replaceCopy);save('list',list);
  customLists.forEach(l=>{l.items=l.items.map(replaceCopy)});save('customLists',customLists);
  historyItems=historyItems.map(replaceCopy);save('history',historyItems);
  searchResults.clear();backPage();
}
function forget(t){historyItems=historyItems.filter(x=>key(x)!==key(t));save('history',historyItems)}
function actions(t,series,trailer,p){
  const saved=inList(t),h=playbackHistory(t),position=h?.done?0:Math.floor(h?.position??t.position??0);
  let html='<div class="actions">';
  if(!series&&position&&!online(t))html+=btn('Start over',()=>play(playbackTarget(t),0),'','1e');
  if(series)html+=episodeAuto(t);
  html+=btn('Custom lists',()=>listPicker(t),'','12');
  html+=btn(saved?'In My List':'My List',()=>toggle(t),saved?'active':'',saved?'03':'1b');
  if(trailer)html+=btn('Trailer',()=>Device.trailer(trailer),'','0c');
  const server=t.kind==='jelly'?t:t.match;
  if(server&&!series&&statusInfo.server&&!downloaded(t))html+=btn(running.has(server.id)?'Saving…':'Download',()=>download(server),'','0a');
  const copy=downloaded(t);
  if(copy)html+=p.confirm?btn('Confirm deletion',()=>removeDownload(copy),'active'):btn('Delete download',()=>update({confirm:true}));
  html+='</div>';
  html+='<div class="actions">'+btn(watched(t)?'Mark unwatched':'Mark watched',()=>markWatched(t),'link',watched(t)?'0e':'0d')+
    (h?btn('Remove from history',()=>{forget(h);rerender()},'link','26'):'')+'</div>';
  return html;
}
function detailHero(t){
  const backdrop=t.episode!=null?episodeImage(t):image(t.back||t.poster);
  return `<div class="hero" data-art="${esc(key(t))}" style="min-height:${backdrop?'clamp(234px,40vh,440px)':'150px'}">${backdrop}<article>
    <div class="meta">${esc(meta(t))}</div><h1>${esc(nameOf(t))}</h1>${t.subtitle?'<h3>'+esc(t.subtitle)+'</h3>':''}</article></div>`;
}
async function details(p){
  let t=await unifiedTitle(p.item),cast=[],seasons=[],similar=[],parts=[],trailer,episodes=[];
  const series=(t.kind==='tv'&&t.episode==null)||t.type==='Series';
  try{
    if(online(t)&&statusInfo.tmdb&&t.episode==null){
      const d=await tmdb(t.kind+'/'+t.id+'?append_to_response=credits,videos,recommendations');
      t={...t,...movie(d,t.kind)};
      if(!t.match&&statusInfo.server)t=await unifiedTitle(t);
      cast=(d.credits?.cast||[]).slice(0,9).map(c=>c.name);
      seasons=(d.seasons||[]).filter(s=>s.episode_count).map(s=>[s.season_number,s.name]);
      trailer=d.videos?.results.find(v=>v.type==='Trailer'&&v.site==='YouTube')?.key;
      similar=(d.recommendations?.results||[]).map(v=>movie(v,t.kind));
      if(d.belongs_to_collection){
        const collection=await tmdb('collection/'+d.belongs_to_collection.id);
        parts=collection.parts.sort((a,b)=>(a.release_date||'').localeCompare(b.release_date||'')).map(v=>movie(v,'movie'));
      }
    }else if(t.kind==='jelly'&&statusInfo.server){
      if(series)seasons=(await jf('Shows/'+t.id+'/Seasons?isMissing=false')).Items.map(s=>[s.Id,s.Name]);
      const d=await jf('Items?ids='+t.id+'&fields=People,Overview,Genres,ProviderIds');
      cast=(d.Items[0]?.People||[]).filter(c=>c.Type==='Actor').slice(0,9).map(c=>c.Name);
      const recommendations=await jf('Items/'+t.id+'/Similar?limit=12&fields=Overview,Genres').catch(()=>null);
      similar=(recommendations?.Items||[]).filter(v=>['Movie','Series'].includes(v.Type)).map(jelly);
    }
  }catch(e){toast(e.message)}
  if(seasons.length){
    const chosen=p.season??seasons.find(s=>s[0]!==0)?.[0]??seasons[0][0];
    p.season=chosen;
    if(t.kind==='jelly'){
      episodes=(await jf('Shows/'+t.id+'/Episodes?seasonId='+chosen+'&isMissing=false&fields=Overview')).Items.map(v=>({
        ...jelly(v),seriesId:v.SeriesId||t.id,seasonId:chosen,back:t.back||t.poster
      }));
    }else{
      const linked=t.match?await jf('Shows/'+t.match.id+'/Episodes?season='+chosen+'&isMissing=false&fields=Overview').catch(()=>null):null;
      episodes=(await tmdb('tv/'+t.id+'/season/'+chosen)).episodes.map(e=>({...t,season:chosen,episode:e.episode_number,
        subtitle:e.name,overview:e.overview,minutes:e.runtime,back:e.still_path?'art/w780'+e.still_path:t.back,match:undefined}));
      for(const episode of episodes){
        const match=linked?.Items?.find(v=>v.IndexNumber===episode.episode&&v.ParentIndexNumber===chosen);
        if(match)episode.match={...jelly(match),seriesId:match.SeriesId||t.match.id,back:t.back||t.poster};
        episode.seriesSource=settings.playOptions?.[commonId(t)]?.source;
      }
    }
  }
  let html=detailHero(t)+`<section>${sourceButtons(t)}${actions(t,series,trailer,p)}</section><p>${esc(t.overview)}</p>`;
  if(cast.length)html+='<p class="muted">Cast · '+esc(cast.join(', '))+'</p>';
  if(series){
    html+='<section><div class="heading"><h2>Episodes</h2>'+btn(settings.episodeGrid?'List':'Grid',()=>{settings.episodeGrid=!settings.episodeGrid;save('settings',settings);rerender()},'link','13')+'</div>'+
      '<div class="scroll tabs">'+seasons.map(([id,label])=>btn(label,()=>update({season:id}),p.season===id?'active':'')).join('')+'</div>';
    const last=lastPlayed(episodes);
    for(const episode of episodes)episode.lastPlayed=Boolean(last&&sameEpisode(episode,last));
    html+=seasonProgress(episodes);
    html+=!episodes.length?'<p>No episodes available.</p>':settings.episodeGrid?'<div class="grid episode-grid">'+episodes.map(card).join('')+'</div>':episodes.map(e=>
      `<button class="episode${e.lastPlayed?' last-episode':''}" ${bind(()=>openTitle(e))}><span class="poster episode-still" data-art="${esc(key(e))}">${icon('1a')}${episodeImage(e)}</span>
        <span class="space">${esc(e.episode+'. '+(e.subtitle||e.title))}${watched(e)?' '+icon('03'):''}${e.lastPlayed?' <small class="accent">Last played</small>':''}
        <small class="clamp">${esc(e.overview)}</small></span></button>`).join('');
    html+='</section>';
  }
  return html+row('In this collection',parts)+row('More like this',similar)+stickyPlayback(t,series?(episodes.find(e=>resumeAt(e)>0)||episodes.find(e=>!watched(e))||episodes[0]):undefined);
}
const themes=['Nightframe Gold','Midnight Blue','Oxblood'];
async function connectAccount(op,input){
  statusInfo=await call(op,input);
  cache.clear();searchResults.clear();
  if(op==='logout'){
    const stripServer=items=>items.filter(t=>t.kind!=='jelly').map(({match,...t})=>t);
    historyItems=stripServer(historyItems);
    list=stripServer(list);
    save('list',list);save('history',historyItems);
    customLists=customLists.map(l=>({...l,items:stripServer(l.items)}));save('customLists',customLists);
    stack=[{page:'Home'},{page:'Settings'}];
  }
  toast(op==='logout'?'Signed out':'Settings saved');
  if(op==='key'){localStorage.removeItem('catalogBuilt');localStorage.removeItem('searchPreview')}
  if(op==='login')go('Jellyfin',{},true);
  else if(op==='key'){delete current().editKey;render()}
  else render();
}
function tmdbSettings(connected){
  const editing=current().editKey;
  const state=connected?'Connected':'Setup required';
  const form=`<p>${connected?'Replace your TMDB credential.':'Add a TMDB key to browse films, series and recommendations.'}</p>
    <label>API key or read access token<input id="key" type="password" autocomplete="off" spellcheck="false"></label>
    <div class="actions">${btn('Verify and save',()=>{
      const key=$('#key').value.trim();
      return key?connectAccount('key',{key}):toast('Enter a credential first.');
    },'gold','03')}${connected?btn('Cancel',()=>update({editKey:false})):''}</div>`;
  return `<div class="panel"><div class="setting-heading"><h2>TMDB</h2><span class="connection ${connected?'connected':''}"><span></span>${state}</span></div>
    ${connected&&!editing?'<p>Catalog discovery and search are enabled.</p><div class="actions">'+
      btn('Test connection',()=>testConnection('tmdb'),'','1c')+btn('Change key',()=>update({editKey:true}),'','20')+btn('Disconnect',()=>connectAccount('key',{key:''}),'link')+'</div>':form}
    <p class="muted">This product uses the TMDB API but is not endorsed or certified by TMDB.</p></div>`;
}
async function checkUpdates(manual=false){
  try{
    updateInfo=await call('updateCheck');
    save('lastUpdateCheck',Date.now());
    if(updateInfo.state==='available'&&!manual)toast('Nightframe '+updateInfo.version+' is available in Settings.');
    if(current().page==='Settings'&&current().group==='About & Updates')rerender();
  }catch(error){
    if(manual)toast(error.message);
  }
}
call('status').then(async s=>{
  Motion.systemMotion();
  statusInfo=s;appVersion=s.version||'';
  localStorage.removeItem('catalog');localStorage.removeItem('lastSearch');
  if(s.openUpdates)stack.push({page:'Settings'},{page:'Settings',group:'About & Updates'});
  await render();
  warmCatalog();
  $('#splash')?.classList.add('splash-finished');
  if(!s.openUpdates)showWhatsNew();
  watchUpdate();
  if(updateTransfer?.state!=='busy'&&Date.now()-read('lastUpdateCheck',0)>86400000)checkUpdates();
}).catch(e=>{$('#splash')?.classList.add('splash-finished');main.textContent=e.message});
