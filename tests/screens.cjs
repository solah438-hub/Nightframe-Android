// Render key screens without a phone, network, or credentials.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const storage=new Map(),elements={},messages=[];
const context=vm.createContext({
  console,clearTimeout,setTimeout:()=>{},clearInterval,setInterval:()=>{},
  document:{
    querySelector:s=>elements[s]??={dataset:{},focus(){},addEventListener(){},querySelector(){return null},querySelectorAll(){return []},classList:{add(){},remove(){}}},
    documentElement:{dataset:{},style:{setProperty(){}}},addEventListener(){}
  },
  scrollTo(){},scrollY:0,
  localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},
  Device:{call:(id,op,payload)=>{
    const {path=''}=JSON.parse(payload);
    messages.push([op,path]);
    let response={};
    if(op==='searchTmdb')op='tmdb';
    if(op==='searchJelly')op='jf';
    if(op==='jf')response={Items:[{Name:'Sample film',Id:'0'.repeat(32),Type:'Movie',ProviderIds:{Tmdb:'3'}}]};
    if(path.includes('/Seasons?'))response={Items:[{Id:'a'.repeat(32),Name:'Season 1'}]};
    if(path.includes('/Episodes?'))response={Items:[{Id:'b'.repeat(32),Name:'Pilot',Type:'Episode',SeriesName:'Sample series',IndexNumber:1,ParentIndexNumber:1}]};
    if(op==='tmdb'){
      const item={id:3,title:'Sample film',media_type:'movie',release_date:'2020',backdrop_path:'/art.jpg'};
      response={...item,results:[item],total_pages:1};
      if(path.startsWith('tv/'))response={...response,media_type:'tv',poster_path:'/series.jpg',seasons:[{name:'Season 1',season_number:1,episode_count:2}],episodes:[{episode_number:1,name:'First episode',still_path:'/first.jpg'},{episode_number:2,name:'Second episode'}]};
    }
    if(path.startsWith('search/movie?query=Later')){
      const second=path.includes('page=2');
      response={total_pages:2,results:[{id:second?22:21,title:second?'Later match':'Excluded',genre_ids:[second?18:80],media_type:'movie'}]};
    }
    queueMicrotask(()=>context.reply(id,null,response));
  },play:data=>messages.push(['play',JSON.parse(data)])}
});
const run=code=>vm.runInContext(code,context);
for(const name of ['motion.js','guides.js','mobile.js','settings.js','discovery.js','library.js','app.js'])run(fs.readFileSync(path.join(__dirname,'../src/main/assets',name),'utf8'));
async function screen(page,re){
  await run('stack=['+JSON.stringify(page)+'];render()');
  assert.match(elements.main.innerHTML,re);
}
(async()=>{
  await new Promise(resolve=>setImmediate(resolve));
  await screen({page:'Home'},/Release guides/);
  assert.doesNotMatch(elements.main.innerHTML,/Open a video/);
  assert.match(elements['#hero'].innerHTML,/Arrival/);
  assert.doesNotMatch(elements.nav.innerHTML,/>Jellyfin</);
  await screen({page:'Settings'},/Home screen/);
  elements['#settings-query'].value='subtitles';elements['#settings-query'].oninput();
  assert.match(elements['#settings-results'].innerHTML,/Replay with captions/);
  await screen({page:'Settings',group:'Connections'},/Server URL/);
  assert.match(elements.main.innerHTML,/Setup required/);
  assert.match(elements.main.innerHTML,/Verify and save/);
  await screen({page:'Guide',name:'Marvel'},/Phase Six/);
  assert.match(elements.main.innerHTML,/Next unwatched/);
  await screen({page:'Guide',name:'DC'},/Man of Steel/);
  await screen({page:'Details',item:{kind:'local',id:'content://sample',title:'<img onerror=test>'}},/&lt;img/);
  run('play(current().item)');
  run("progress('local:content://sample',1234,60000)");
  assert.equal(JSON.parse(storage.get('history'))[0].position,1234);
  await screen({page:'My Nightframe'},/Continue Watching/);
  await screen({page:'Home'},/Resume &lt;img/);
  assert.match(elements.main.innerHTML,/0:58 left/);
  const backup=JSON.parse(run('JSON.stringify(backupSnapshot())'));
  assert.equal(backup.history[0].position,1234);
  assert.ok(backup.createdAt);
  assert.ok(Array.isArray(backup.customLists));
  assert.doesNotMatch(JSON.stringify(backup),/credential|token/);
  run("statusInfo={tmdb:true,server:'http://example.invalid/',account:'abc'}");
  await screen({page:'Settings',group:'Connections'},/Change key/);
  assert.doesNotMatch(elements.main.innerHTML,/id="key"/);
  assert.match(elements.nav.innerHTML,/>Jellyfin</);
  await screen({page:'Settings',group:'Connections',editKey:true},/id="key"/);
  run("updateInfo={state:'available',version:'1.2.0',notes:'<script>sample</script>'}");
  await screen({page:'Settings',group:'About & Updates'},/Download update/);
  assert.match(elements.main.innerHTML,/&lt;script&gt;sample/);
  await screen({page:'Films'},/Top rated/);
  await screen({page:'Series'},/Japanese/);
  await screen({page:'Jellyfin'},/Sample film/);
  await screen({page:'Search',query:'Sample'},/Jellyfin/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(elements['#results'].innerHTML.match(/class="card"/g).length,1);
  run("go('Details',{item:{kind:'movie',id:'3'}})");
  assert.equal(run('stack[0].query'),undefined);
  await screen({page:'Details',item:{kind:'tv',id:'3'}},/First episode/);
  assert.match(elements.main.innerHTML,/src="art\/w780\/first.jpg"[^>]*data-fallback="art\/w342\/series.jpg"/);
  run('settings.episodeGrid=true');
  await screen({page:'Details',item:{kind:'tv',id:'3'}},/episode-grid/);
  assert.match(elements.main.innerHTML,/src="art\/w780\/first.jpg"/);
  assert.match(elements.main.innerHTML,/src="art\/w1280\/art.jpg"/);
  const series={kind:'jelly',type:'Series',title:'Sample series',id:'c'.repeat(32),poster:'art/'+'c'.repeat(32)+'/Primary'};
  for(const layout of [false,true]){
    run('settings.episodeGrid='+layout);
    await screen({page:'Details',item:series},/Pilot/);
    assert.ok(elements.main.innerHTML.includes('src="art/'+'b'.repeat(32)+'/Primary"'));
    assert.ok(elements.main.innerHTML.includes('data-fallback="'+series.poster+'"'));
  }
  await screen({page:'Details',item:{kind:'jelly',id:'abc',title:'Sample film'}},/Download/);
  await screen({page:'Search',query:'Later',type:'movie',genre:18},/Search/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(elements['#results'].innerHTML,/Later match/);
  assert.doesNotMatch(elements['#results'].innerHTML,/Excluded/);
  run("go('Settings');backPage()");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run('current().query'),undefined);
  assert.match(elements.main.innerHTML,/Recent searches/);
  run("downloads=[{kind:'download',id:'0'.repeat(32),tmdb:'3',title:'Sample film'}]");
  await screen({page:'Details',item:{kind:'movie',id:'3',title:'Sample film'}},/Downloaded/);
  assert.match(elements.main.innerHTML,/Jellyfin/);
  assert.match(elements.main.innerHTML,/Web player/);
  run("settings.playOptions={'movie:3':{source:'jellyfin'}}");
  await screen({page:'Details',item:{kind:'movie',id:'3',title:'Sample film'}},/Jellyfin/);
  assert.match(elements.main.innerHTML,/class="active"[^>]*>Jellyfin/);
  run("markWatched({kind:'movie',id:'1726',title:'Iron Man'})");
  assert.equal(run("watched({kind:'movie',id:'1726'})"),true);
  const undo=elements['#undo'].innerHTML.match(/data-action="(\d+)"/);
  run('handlers.get('+undo[1]+')()');
  assert.equal(Boolean(run("watched({kind:'movie',id:'1726'})")),false);
  run("customLists=[{name:'Family',items:[{kind:'movie',id:'3',title:'Sample film'}]}]");
  await screen({page:'List',name:'Family'},/Sample film/);
  const snapshot=JSON.parse(run('JSON.stringify(backupSnapshot())'));
  assert.equal(snapshot.customLists[0].name,'Family');
  run('backupRestored('+JSON.stringify(JSON.stringify(snapshot))+')');
  assert.match(elements['#sheet'].innerHTML,/Restore selected/);
  assert.match(elements['#sheet'].innerHTML,/1 custom lists/);
  console.log('Screen tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
