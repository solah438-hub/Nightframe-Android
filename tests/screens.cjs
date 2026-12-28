// Render key screens without a phone, network, or credentials.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const storage=new Map(),elements={},messages=[];
const context=vm.createContext({
  console,clearTimeout,setTimeout:()=>{},clearInterval,setInterval:()=>{},
  document:{
    querySelector:s=>elements[s]??={focus(){},addEventListener(){},querySelector(){return null},querySelectorAll(){return []},classList:{add(){},remove(){}}},
    documentElement:{dataset:{},style:{setProperty(){}}},addEventListener(){}
  },
  scrollTo(){},scrollY:0,
  localStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},
  Device:{call:(id,op,payload)=>{
    const {path=''}=JSON.parse(payload);
    messages.push([op,path]);
    let response={};
    if(op==='jf')response={Items:[{Name:'Sample film',Id:'0'.repeat(32),Type:'Movie',ProviderIds:{Tmdb:'3'}}]};
    if(op==='tmdb'){
      const item={id:3,title:'Sample film',media_type:'movie',release_date:'2020',backdrop_path:'/art.jpg'};
      response={...item,results:[item]};
      if(path.startsWith('tv/'))response={...response,media_type:'tv',seasons:[{name:'Season 1',season_number:1,episode_count:2}],episodes:[{episode_number:1,name:'First episode'}]};
    }
    queueMicrotask(()=>context.reply(id,null,response));
  },play:data=>messages.push(['play',JSON.parse(data)])}
});
const run=code=>vm.runInContext(code,context);
for(const name of ['guides.js','mobile.js','settings.js','app.js'])run(fs.readFileSync(path.join(__dirname,'../src/main/assets',name),'utf8'));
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
  await screen({page:'Settings',group:'Connections'},/Server URL/);
  assert.match(elements.main.innerHTML,/Setup required/);
  assert.match(elements.main.innerHTML,/Verify and save/);
  await screen({page:'Guide',name:'Marvel'},/Phase Six/);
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
  assert.equal(elements.main.innerHTML.match(/class="card"/g).length,1);
  await screen({page:'Details',item:{kind:'tv',id:'3'}},/First episode/);
  await screen({page:'Details',item:{kind:'jelly',id:'abc',title:'Sample film'}},/Download/);
  console.log('Screen tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
