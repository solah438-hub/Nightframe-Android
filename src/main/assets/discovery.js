'use strict';

let searchGeneration=0,searchTimer;
const searchResults=new Map();
const languages={eng:'en',div:'dv',hin:'hi',tam:'ta',mal:'ml',kor:'ko',jpn:'ja',chi:'zh',zho:'zh',spa:'es',fra:'fr',fre:'fr'};
const normalized=value=>String(value||'').toLocaleLowerCase().trim();
const isSeries=t=>t.kind==='tv'||t.type==='Series';
const mediaType=t=>isSeries(t)?'tv':'movie';
function commonId(t){
  if(t.episode!=null||t.kind==='local')return playbackKey(t);
  const id=online(t)?t.id:t.tmdb;
  return id?mediaType(t)+':'+id:playbackKey(t);
}
function combineTitles(items){
  const merged=new Map();
  for(const item of items){
    const id=commonId(item), previous=merged.get(id);
    if(!previous){merged.set(id,{...item});continue}
    const primary=online(item)||item.kind==='jelly'&&!online(previous)?item:previous;
    const other=primary===item?previous:item;
    const jellyItem=other.kind==='jelly'?other:other.match;
    merged.set(id,{...primary,match:jellyItem||primary.match});
  }
  return [...merged.values()];
}

function cancelSearch(){
  clearTimeout(searchTimer);
  searchGeneration++;
  Device.cancelSearch?.();
}
function resetSearch(){
  const p=current();
  stack[stack.length-1]={page:'Search',server:p.server};
}
function recentSearches(){
  return read('recentSearches',[]).filter(q=>typeof q==='string').slice(0,8);
}
function recentMarkup(){
  const recent=recentSearches();
  return recent.length?'<div class="heading"><h2>Recent searches</h2>'+btn('Clear',()=>{
    save('recentSearches',[]);refreshSearch(current(),true);
  },'link')+'</div><div class="actions">'+recent.map(q=>btn(q,()=>{
    $('#query').value=q;submitSearch();
  })).join('')+'</div>':'';
}
function searchMatch(t,p){
  const lang=normalized(t.language||t.match?.language);
  const type=t.episode!=null?'tv':mediaType(t);
  const genre=p.genre===28&&type==='tv'?10759:p.genre===878&&type==='tv'?10765:p.genre;
  return (!p.type||p.type==='multi'||type===p.type)&&(!p.unwatched||!watched(t))&&
    (!p.language||(languages[lang]||lang.split('-')[0])===p.language)&&
    (!p.year||String(t.year)===p.year)&&(!p.score||t.rating>=p.score)&&
    (!p.genre||t.genreIds?.includes(genre)||t.genres?.includes(genreNames[p.genre])||
      type==='tv'&&p.genre===28&&t.genres?.includes('Action & Adventure')||
      type==='tv'&&p.genre===878&&t.genres?.includes('Science Fiction & Fantasy'));
}
function matchesText(t,q){
  return !q||[t.title,t.subtitle].some(name=>normalized(name).includes(normalized(q)));
}
function searchSources(p){
  const source=p.server?'Jellyfin':p.source||'All';
  const tmdbEnabled=source==='All'&&statusInfo.tmdb;
  const jellyEnabled=statusInfo.server&&(source==='Jellyfin'||source==='All'&&settings.global);
  const sources=[];
  if(tmdbEnabled)for(const type of p.type&&p.type!=='multi'?[p.type]:['movie','tv']){
    const tv=type==='tv',year=tv?'first_air_date_year':'primary_release_year';
    let path;
    if(p.query)path='search/'+type+'?query='+encodeURIComponent(p.query)+(p.year?'&'+year+'='+p.year:'');
    else{
      const genre=tv&&p.genre===28?10759:tv&&p.genre===878?10765:p.genre;
      path='discover/'+type+'?sort_by=popularity.desc'+(p.year?'&'+year+'='+p.year:'')+
        (genre?'&with_genres='+genre:'')+(p.language?'&with_original_language='+p.language:'')+
        (p.score?'&vote_average.gte='+p.score:'');
    }
    sources.push({type,path,page:1});
  }
  if(jellyEnabled){
    const types=p.type==='movie'?'Movie':p.type==='tv'?'Series':'Movie,Series';
    const path='Items?recursive=true&includeItemTypes='+types+'&fields=Overview,Genres,ProviderIds,MediaStreams&limit=48'+
      '&userId='+encodeURIComponent(statusInfo.account)+'&sortBy=SortName&searchTerm='+encodeURIComponent(p.query||'')+
      (p.year?'&years='+p.year:'')+(p.genre&&p.genre!==28&&p.genre!==878?'&genres='+encodeURIComponent(genreNames[p.genre]):'')+
      (p.unwatched?'&isPlayed=false':'');
    sources.push({type:'jelly',path,page:1});
  }
  return sources;
}
async function searchBatch(source,generation){
  const isServer=source.type==='jelly',page=source.page;
  const path=source.path+(isServer?'&startIndex='+(page-1)*48:'&page='+page);
  const data=await call(isServer?'searchJelly':'searchTmdb',{path,generation});
  const items=isServer?data.Items:data.results;
  if(!Array.isArray(items))throw Error('This source did not return a catalog.');
  source.page++;
  const limit=isServer?48:20;
  source.done=!items.length||(isServer?(data.TotalRecordCount!=null?page*limit>=data.TotalRecordCount:items.length<limit):
    page>=Math.min(500,data.total_pages??(items.length<limit?page:500)));
  return items.map(item=>isServer?jelly(item):movie(item,source.type));
}
function searchKey(p){
  return JSON.stringify([p.query,p.type,p.source,p.server,p.genre,p.year,p.score,p.language,p.unwatched,statusInfo.account,settings.global]);
}
function searchPreview(p){
  const source=p.server?'Jellyfin':p.source||'All';
  const candidates=source==='Downloaded'?[...downloads]:source==='Jellyfin'?[]:[...downloads,...list,...historyItems];
  if(source!=='Downloaded'){
    for(const entry of searchResults.values())if(Date.now()-entry.time<432000000)candidates.push(...entry.items);
    const disk=read('searchPreview',null);
    if(source==='All'&&statusInfo.tmdb&&disk&&Date.now()-disk.time<432000000)candidates.push(...disk.items);
    for(const entry of cache.values())if(entry.data?.Items)candidates.push(...entry.data.Items.map(jelly));
  }
  return combineTitles(candidates.filter(t=>matchesText(t,p.query)&&searchMatch(t,p)&&
    (source!=='Jellyfin'||t.kind==='jelly'))).slice(0,24);
}
function searchMarkup(p,items){
  const index=p.index||1,perPage=20;
  const page=items.slice((index-1)*perPage,index*perPage);
  const more=items.length>index*perPage||p.sources?.some(s=>!s.done);
  const incomplete=more&&items.length<=index*perPage;
  const empty=p.loading?'<p>Searching…</p>':incomplete?'<p>More pages are available.</p>':'<p>No matches found.</p>';
  return (page.length?grid(page):empty)+
    (p.loading&&page.length?'<p class="muted">Searching more titles…</p>':'')+
    (p.error?'<p class="muted">'+esc(p.error)+'</p>':'')+
    (p.loading?'':incomplete?btn('Keep searching',()=>refreshSearch(p,false),'gold','1f')+pager(p,0,perPage,false):pager(p,more?perPage:0,perPage,more));
}
function searchPage(p){
  const kind=p.type||'multi',q=p.query||'',source=p.server?'Jellyfin':p.source||'All';
  const header=`<h1>${p.server?'Search Jellyfin':'Search'}</h1><div class="search-bar"><input aria-label="Search" type="search" id="query" enterkeyhint="search" placeholder="Films and series" value="${esc(q)}">${btn('Go',()=>submitSearch(),'gold search-go','1f')}</div>`+
    tabs(p.server?['Jellyfin']:['All',...(statusInfo.server?['Jellyfin']:[]),'Downloaded'],source,submitSearch)+
    '<div class="scroll tabs">'+select('type',[['multi','All formats'],['movie','Films'],['tv','Series']],kind)+
    select('genre',[[0,'Genre'],[18,'Drama'],[80,'Crime'],[35,'Comedy'],[16,'Animation'],[99,'Documentary'],[28,'Action'],[878,'Sci-Fi']],p.genre)+
    select('score',[[0,'Rating'],[6,'6+'],[7,'7+'],[8,'8+']],p.score)+select('language',[['','Any language'],...audioLanguages.slice(1)],p.language)+
    `<input style="width:92px;margin:0" inputmode="numeric" id="year" placeholder="Year" maxlength="4" value="${esc(p.year)}"></div><label class="search-check"><input type="checkbox" id="unwatched" ${p.unwatched?'checked':''}> Unwatched only</label>`;
  const empty=!q&&source==='All'&&!p.genre&&!p.year&&!p.language&&!p.score&&!p.unwatched&&kind==='multi';
  const body=empty?recentMarkup()+(!statusInfo.tmdb&&!p.server?connect():'')+guidesMenu():searchMarkup(p,p.items||searchPreview(p));
  return header+'<div id="results">'+body+'</div>';
}
function wireSearch(p,restore){
  const box=$('#query');
  box.onkeydown=e=>{if(e.key==='Enter')submitSearch()};
  box.oninput=()=>submitSearch(p.source||'All',true);
  for(const id of ['type','genre','year','language','score','unwatched'])$('#'+id).onchange=()=>submitSearch();
  if(!p.query&&!restore)box.focus();
  if(p.query||p.server||p.source&&p.source!=='All'||p.genre||p.year||p.language||p.score||p.unwatched||p.type&&p.type!=='multi')refreshSearch(p,false);
}
function submitSearch(source=current().source||'All',delayed=false){
  const p=current();
  const fields={...searchFields(),source,index:1};
  if(fields.year&&!/^\d{4}$/.test(fields.year)){toast('Enter a four-digit year.');return}
  const switched=p.source!==source&&source!=='All'||p.source&&p.source!==source;
  Object.assign(p,fields);

  if(switched){render(true);return}
  refreshSearch(p,delayed);
}
async function refreshSearch(p,delayed){
  cancelSearch();
  const generation=searchGeneration;
  const target=$('#results');
  const source=p.server?'Jellyfin':p.source||'All';
  const query=p.query||'';
  if(!query&&source==='All'&&!p.genre&&!p.year&&!p.language&&!p.score&&!p.unwatched&&(!p.type||p.type==='multi')){
    Motion.swap(target,recentMarkup()+(!statusInfo.tmdb?connect():'')+guidesMenu());return;
  }
  const id=searchKey(p);
  const saved=searchResults.get(id);
  const stored=saved&&Date.now()-saved.time<(statusInfo.server?120000:432000000)?saved:null;
  p.items=stored?.items||searchPreview(p);
  p.error='';
  p.loading=true;
  const draw=()=>{
    if(generation!==searchGeneration||current()!==p)return;
    const guide=source==='All'&&/^(marvel|dc|mcu|dceu)$/i.test(query)?guidesMenu():'';
    Motion.swap(target,guide+searchMarkup(p,p.items));
  };
  draw();
  if(delayed)await new Promise(resolve=>{searchTimer=setTimeout(resolve,320)});
  if(generation!==searchGeneration)return;
  if(query)save('recentSearches',[query,...recentSearches().filter(s=>normalized(s)!==normalized(query))].slice(0,8));
  const sources=stored?.sources.map(s=>({...s}))||searchSources(p);
  p.sources=sources;
  const local=source==='Jellyfin'?[]:downloads.filter(t=>matchesText(t,query));
  const results=stored?.raw?.slice()||local;
  if(stored)p.items=combineTitles(results).filter(t=>searchMatch(t,p));
  const needed=(p.index||1)*20;
  let attempts=0;
  while(sources.some(s=>!s.done)&&(!stored||p.items.length<needed)&&attempts++<8){
    const batches=await Promise.all(sources.filter(s=>!s.done).map(s=>searchBatch(s,generation).catch(error=>{
      if(generation===searchGeneration){p.error=error.message;s.done=true}
      return [];
    })));
    if(generation!==searchGeneration)return;
    results.push(...batches.flat());
    p.items=combineTitles(results).filter(t=>searchMatch(t,p));
    if(p.items.length)draw();
    if(p.items.length>=needed)break;
  }
  if(generation!==searchGeneration)return;
  p.items=combineTitles(results).filter(t=>searchMatch(t,p));
  p.loading=false;
  if(!sources.some(s=>!s.done)&&p.index>1&&p.items.length<=(p.index-1)*20)p.index=Math.max(1,Math.ceil(p.items.length/20));
  if(!p.error){
    searchResults.set(id,{time:Date.now(),items:p.items,raw:results,sources});
    if(searchResults.size>24)searchResults.delete(searchResults.keys().next().value);
    if(source==='All'&&statusInfo.tmdb){
      const prior=read('searchPreview',null);
      const existing=prior&&Date.now()-prior.time<432000000?prior.items:[];
      const previews=combineTitles([...p.items.filter(online),...existing]).slice(0,150).map(({match,...item})=>item);
      save('searchPreview',{time:Date.now(),items:previews});
    }
  }
  draw();
}
