import {MarketStore,boundedHistory} from './market-store.mjs';
import {createPlayerLookup} from './player-api.mjs';
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import {fileURLToPath} from 'node:url';import {Collector} from './collector.mjs';import {marketCohorts} from './public/pricing.js';
const root=path.dirname(fileURLToPath(import.meta.url)),publicRoot=path.join(root,'public'),port=Number(process.env.PORT||(process.argv.includes('--public-prices')?4187:4180));const catalog=JSON.parse(fs.readFileSync(path.join(publicRoot,'data.json')));const allowed=new Set(catalog.artefact.map(a=>a.exbo));const regions=['NA','EU','SEA','RU'],markets=new Map(),jobs=new Map();const cacheRoot=process.env.MARKET_CACHE_DIR||path.join(root,'market-cache');const marketStore=new MarketStore(cacheRoot);for(const region of regions){const snapshot=await marketStore.load(region,region==='NA'?path.join(publicRoot,'market.json'):null);markets.set(region,snapshot);jobs.set(region,{running:false,total:0,completed:0,error:null});}let activeRegion=null;const collector=new Collector({...process.env,MAX_PAGES:process.env.ARTIFACT_MAX_PAGES||'10',REQUEST_DELAY_MS:process.env.ARTIFACT_REQUEST_DELAY_MS||'1500'});const controlFile=path.join(cacheRoot,'refresh-control.json');let control={nextEligible:{},itemRetry:{},pausedUntil:0};try{const saved=JSON.parse(fs.readFileSync(controlFile));control={nextEligible:saved.nextEligible||{},itemRetry:saved.itemRetry||{},pausedUntil:Number(saved.pausedUntil)||0};}catch{}collector.pausedUntil=control.pausedUntil;function saveControl(){try{fs.writeFileSync(controlFile+'.tmp',JSON.stringify(control));fs.renameSync(controlFile+'.tmp',controlFile);}catch(error){console.warn('Could not persist refresh schedule state: '+error.message);}}collector.onPause=until=>{control.pausedUntil=until;saveControl();};const lookupPlayer=createPlayerLookup(collector);function normal(row){if(row.variant)return row;let a={...(row.additional||{})};delete a.buyer;delete a.seller;return{variant:JSON.stringify(Object.fromEntries(Object.entries(a).sort(([a],[b])=>a.localeCompare(b)))),quantity:row.amount,unit:Number(row.price)/Number(row.amount),time:row.time};}function combine(old,fresh){const key=r=>JSON.stringify([r.variant,r.unit,r.quantity,r.time]);const counts=new Map();for(const r of old)counts.set(key(r),(counts.get(key(r))||0)+1);const added=[];for(const r of fresh.map(normal)){const k=key(r),n=counts.get(k)||0;if(n)counts.set(k,n-1);else added.push(r);}return[...old,...added];}async function refresh(ids,region){const market=markets.get(region);let job={running:true,total:ids.length,completed:0,priceGroups:0,partial:0,error:null};jobs.set(region,job);activeRegion=region;const errors=[];try{let next=0;async function collectNext(){while(next<ids.length&&Date.now()>=collector.pausedUntil){const id=ids[next++];try{const [lots,history]=await Promise.all([collector.collect(id,'lots',{region}),collector.collect(id,'sales',{region,since:Date.now()-30*86400000})]);const combined=combine(marketStore.readHistory(region,id),history.rows),retained=boundedHistory(combined);marketStore.writeHistory(region,id,retained);market.items[id]={...marketCohorts(lots.rows,combined),collectedAt:new Date().toISOString(),complete:lots.complete&&(history.complete||history.windowComplete)};saveMarket(region);job.priceGroups+=market.items[id].groups.length;if(!market.items[id].complete)job.partial++;}catch(e){control.itemRetry[region+':'+id]=Date.now()+(/EXBO HTTP (400|404)/.test(e.message)?marketInterval:15*60000);saveControl();errors.push(id+': '+e.message);}job.completed++;}}await Promise.all(Array.from({length:Math.min(1,ids.length)},()=>collectNext()));if(job.completed===ids.length&&!errors.length)market.generatedAt=new Date().toISOString();saveMarket(region);job.error=job.completed<ids.length?'Refresh paused; cached prices retained.':errors.length?errors.length+' artifact refresh(es) failed. Prior estimates retained. '+errors[0]:null;}catch(error){console.warn('Market cache write failed: '+error.message);job.error='Could not save refreshed auction prices.';}finally{job.running=false;activeRegion=null;reportMemory('market batch '+region);}}
// Local preview reads only public regional summaries. Never forward browser data.
const previewPrices=new Map();
async function publicPreviewPrices(region){
 if(process.env.RENDER||!process.argv.includes('--public-prices'))return null;
 const previous=previewPrices.get(region);
 if(previous&&Date.now()<previous.expires)return previous.body;
 try{
  const response=await fetch('https://stalzonelabs.com/api/prices?region='+region,{signal:AbortSignal.timeout(3500),redirect:'error'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const body=await response.json();
  if(body.market?.region!==region||!Object.keys(body.market.items||{}).length)throw Error('Missing regional prices');
  previewPrices.set(region,{body,expires:Date.now()+15*60000});
  return body;
 }catch(error){
  console.warn('Public prices unavailable for '+region+': '+error.message);
  const body=previous?.body??null;
  previewPrices.set(region,{body,expires:Date.now()+60000});
  return body;
 }
}
const allowedHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
const allowedOrigins=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`]);
for(const address of [process.env.RENDER_EXTERNAL_URL,process.env.PUBLIC_URL,process.env.RENDER_EXTERNAL_HOSTNAME?'https://'+process.env.RENDER_EXTERNAL_HOSTNAME:null].filter(Boolean)){const url=new URL(address);allowedHosts.add(url.host);allowedOrigins.add(url.origin);}
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};export const server=http.createServer(async(req,res)=>{if(!allowedHosts.has(req.headers.host)){res.writeHead(403).end();return;}const origin=req.headers.origin;const permitted=!origin||(!process.env.RENDER&&origin==='null')||allowedOrigins.has(origin);if(!permitted){res.writeHead(403).end();return;}if(origin)res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('X-Content-Type-Options','nosniff');if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.writeHead(204).end();return;}const url=new URL(req.url,'http://127.0.0.1:'+port);if(req.method==='GET'&&url.pathname==='/healthz'){json(res,200,{status:'ok'});return;}if(req.method==='GET'&&url.pathname==='/api/player'){const result=await lookupPlayer(url.searchParams.get('region')||'NA',url.searchParams.get('name'));json(res,result.status,result.body);return;}if(req.method==='GET'&&url.pathname==='/api/prices'){const region=url.searchParams.get('region')||'NA';if(!regions.includes(region)){json(res,400,{error:'Unknown market region'});return;}const preview=await publicPreviewPrices(region);if(preview){json(res,200,preview);return;}json(res,200,{market:{...markets.get(region),items:Object.fromEntries(Object.entries(markets.get(region).items).map(([id,{history,...item}])=>[id,item]))},job:jobs.get(region),collection:collectionStatus(region)});return;}if(req.method==='POST'&&url.pathname==='/api/refresh'){json(res,403,{error:'Market prices are updated by the server schedule.'});return;}if(req.method!=='GET'){res.writeHead(405).end();return;}const name=url.pathname==='/'?'index.html':url.pathname.slice(1);const allowedFiles=new Set(['robots.txt','sitemap.xml','calzone-search-v1.png','html2canvas.min.js','images.js','index.html','app.js','core.js','worker.js','style.css','data.json','market.json','pricing.js','labs-zone-logo-v1.png']);if(!allowedFiles.has(name)){res.writeHead(404).end();return;}try{const file=path.join(publicRoot,name);fs.statSync(file);res.writeHead(200,{'Content-Type':name.endsWith('.txt')?'text/plain; charset=utf-8':name.endsWith('.xml')?'application/xml; charset=utf-8':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'application/javascript':name.endsWith('.json')?'application/json':name.endsWith('.png')?'image/png':'text/css','Cache-Control':'no-store'});const stream=fs.createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);}catch{res.writeHead(404).end();}});if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url))server.listen(port,process.env.RENDER?'0.0.0.0':(process.env.HOST||'127.0.0.1'),()=>{console.log('Stalzone Labs listening on port '+port);reportMemory('startup');startMarketSchedule();});

const marketInterval=Math.max(60*60000,Number(process.env.MARKET_REFRESH_INTERVAL_MS)||6*60*60000);
let scheduleBusy=false;
function pendingMarketIds(region){return [...allowed].filter(id=>{const at=Date.parse(markets.get(region).items[id]?.collectedAt);return (!Number.isFinite(at)||Date.now()-at>=marketInterval)&&Date.now()>=(control.itemRetry[region+':'+id]||0);});}
export async function scheduledMarketRefresh(){
 if(scheduleBusy||activeRegion||Date.now()<collector.pausedUntil)return;
 if(!process.env.EXBO_TOKEN&&!(process.env.EXBO_CLIENT_ID&&process.env.EXBO_CLIENT_SECRET))return;
 scheduleBusy=true;
 try{let worked=true;while(worked&&Date.now()>=collector.pausedUntil){worked=false;
  for(const region of regions){
   if(Date.now()<collector.pausedUntil)break;
   if(Date.now()<(control.nextEligible[region]||0))continue;
   const ids=pendingMarketIds(region).slice(0,4);
   if(!ids.length)continue;
   worked=true;console.log('Scheduled market refresh: '+region+' ('+ids.length+' artifacts)');
   await refresh(ids,region);
   if(!pendingMarketIds(region).length){control.nextEligible[region]=jobs.get(region).error?Math.max(collector.pausedUntil,Date.now()+15*60000):Date.now()+marketInterval;saveControl();}
   if(jobs.get(region).error)console.warn('Market refresh: '+jobs.get(region).error);
  }
 }}finally{scheduleBusy=false;}
}
function collectionStatus(region){
 const values=Object.values(markets.get(region).items),fresh=values.filter(item=>Number.isFinite(Date.parse(item.collectedAt))&&Date.now()-Date.parse(item.collectedAt)<marketInterval).length;
 const configured=!!(process.env.EXBO_TOKEN||(process.env.EXBO_CLIENT_ID&&process.env.EXBO_CLIENT_SECRET));
 const state=!configured?'not_configured':Date.now()<collector.pausedUntil?'paused':activeRegion===region?'collecting':process.env.MARKET_REFRESH_ENABLED==='false'?'disabled':fresh>=allowed.size?'ready':'queued';
 return {state,fresh,total:allowed.size,retryAt:state==='paused'?new Date(collector.pausedUntil).toISOString():null};
}
function startMarketSchedule(){
 if(process.env.MARKET_REFRESH_ENABLED==='false')return;
 setTimeout(()=>void scheduledMarketRefresh().catch(()=>console.warn('Scheduled refresh failed; cached prices retained.')),10000).unref();
 setInterval(()=>void scheduledMarketRefresh().catch(()=>console.warn('Scheduled refresh failed; cached prices retained.')),60000).unref();
}

function saveMarket(region){marketStore.save(region,markets.get(region));}

function reportMemory(label){const memory=process.memoryUsage();console.log('Memory ('+label+'): RSS '+Math.round(memory.rss/1048576)+' MB; heap '+Math.round(memory.heapUsed/1048576)+' MB');}
