// A loopback-only Jellyfin fixture for the emulator. No real server credentials.
const fs=require('node:fs');
const http=require('node:http');
const file=process.argv[2];
if(!file)throw Error('Pass a test MP4 path');
const size=fs.statSync(file).size;
const movie={Name:'Nightframe playback test',Id:'b'.repeat(32),Type:'Movie',ProductionYear:2026,Overview:'Local test clip',RunTimeTicks:600000000};
http.createServer((req,res)=>{
  const path=req.url.split('?')[0];
  console.log(req.method,path);
  const send=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))};
  if(path==='/Users/AuthenticateByName')return send({AccessToken:'sample',User:{Id:'a'.repeat(32)}});
  if(!req.headers.authorization?.includes('Token="sample"')){res.writeHead(401);return res.end()}
  if(path.startsWith('/Videos/')){
    const start=Number(req.headers.range?.match(/bytes=(\d+)/)?.[1]||0);
    const headers={'Accept-Ranges':'bytes','Content-Type':'video/mp4','Content-Length':size-start};
    if(req.headers.range)headers['Content-Range']='bytes '+start+'-'+(size-1)+'/'+size;
    res.writeHead(req.headers.range?206:200,headers);
    return fs.createReadStream(file,{start}).pipe(res);
  }
  if(path.startsWith('/MediaSegments/'))return send({Items:[{Type:'Intro',StartTicks:10000000,EndTicks:200000000}]});
  if(path==='/Items')return send({Items:[movie],TotalRecordCount:1});
  res.writeHead(404);res.end();
}).listen(18096,'127.0.0.1');

