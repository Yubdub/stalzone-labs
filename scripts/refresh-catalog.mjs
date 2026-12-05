import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual as equal} from 'node:util';
import {artifactStats} from '../public/core.js';

const categories=['artefact','armor','containers','backpacks'];
const source='https://github.com/EXBO-Studio/stalzone-database';
const wiki='https://stalzone.wiki/api/builds-calculator/items/?category=';
const excluded=new Set(['weight','durability','max_durability','base_price']);
const ignoredRanges=new Set(['trigger_damage','blocking_damage','recharge','cost']);
const legacyArmor=new Set(['1rk5r','5lrg1']);
const json=f=>JSON.parse(fs.readFileSync(f,'utf8'));

function text(value){
 assert(typeof value==='string'&&value.length&&value.length<300&&!/[<>\x00-\x1f]/.test(value),'Invalid item label');
 return value;
}
function number(n){
 assert(Number.isFinite(n)&&Math.abs(n)<=100000,'Invalid stat value: '+n);
 return n;
}
function key(s,names){
 const k=s.name.key.split('.').at(-1);
 assert(/^[a-z][a-z0-9_]*$/.test(k)&&!(k in Object.prototype),'Invalid stat key');
 if(!excluded.has(k)&&!names[k])names[k]=text(s.name.lines.en);
 return k;
}
function elements(row){
 assert(Array.isArray(row.infoBlocks),'Missing item properties');
 // Modification properties repeat the increase already included in the total.
 return row.infoBlocks.filter(b=>!b.title?.key?.endsWith('.upgrade_stats')).flatMap(b=>b.elements||[]);
}
export function officialLevel(row,names={}){
 const out={};
 for(const e of elements(row)){
  if(e.type!=='numeric')continue;
  const k=key(e,names);
  if(!excluded.has(k))out[k]=(out[k]||0)+number(e.value);
 }
 return out;
}
function ranges(stats,names,official=false){
 const seen=new Set();
 return stats.map(s=>{
  const k=key(s,names),v=official?s:s.value;
  // The Wiki lists Leaded Glass's regeneration endpoints in reverse.
  const reversed=!official&&k==='regeneration_bonus'&&v.min===.41&&v.max===.4;
  const good=official?s.formatted.valueColor==='53C353':s.is_positive;
  assert(['range','artifactAdditionalPropertyRange'].includes(s.type)&&typeof good==='boolean','Invalid range '+k);
  assert(!official||['53C353','C15252','EEEEEE'].includes(s.formatted.valueColor),'Unknown color '+k);
  assert(!seen.has(k)&&(number(v.min)<=number(v.max)||ignoredRanges.has(k)||reversed),'Invalid endpoints '+k);
  seen.add(k);
  return {k,min:reversed?v.max:v.min,max:reversed?v.min:v.max,v:0,good,type:s.type};
 });
}
const baseRanges=(row,names)=>ranges(elements(row).filter(s=>s.type==='range'),names,true);
export function checkScaling(row,level,base,names={}){
 const upgraded=baseRanges(row,names);
 assert(upgraded.length===base.length,'Missing upgraded artifact ranges for '+row.id);
 for(const stat of base){
  if(ignoredRanges.has(stat.k))continue;
  const other=upgraded.find(s=>s.k===stat.k);
  for(const k of ['min','max']){
   const expected=stat[k]*(stat.good?1+level*.02:1);
   assert(other&&other.good===stat.good&&Math.abs(other[k]-expected)<.005,
    'Review artifact scaling for '+row.id+' +'+level+' '+stat.k);
  }
 }
}
function wikiLevel(row,level,names){
 assert(row.capacity!=null||Array.isArray(row.stats),'Missing wiki equipment data');
 const out={};
 for(const s of row.stats||[]){
  const k=key(s,names);
  assert(['numeric','numericVariants'].includes(s.type),'Unknown equipment stat '+k);
  if(s.type==='numericVariants')assert(s.numericVariants.length===16,'Incomplete wiki upgrade levels');
  out[k]=(out[k]||0)+number(s.numericVariants?s.numericVariants[level]:s.value.calculated);
 }
 if(row.capacity!=null)Object.assign(out,{size:row.capacity,effectiveness:row.effectiveness,inner_protection:row.protection});
 return out;
}
function index(rows,getId){
 const map=new Map();
 for(const row of rows){
  const id=getId(row);
  assert(typeof id==='string'&&/^[a-z0-9]{2,20}$/i.test(id)&&!(id in Object.prototype)&&!map.has(id),'Invalid or duplicate ID '+id);
  map.set(id,row);
 }
 return map;
}
export function readOfficial(folder){
 const rows=[];
 for(const cat of categories){
  const dir=path.join(folder,'global/items',cat);
  for(const file of fs.readdirSync(dir,{recursive:true}).sort()){
   if(!file.endsWith('.json')||file.split(path.sep).includes('_variants'))continue;
   const row=json(path.join(dir,file));
   assert(row.id===path.basename(file,'.json')&&row.category.split('/')[0]===cat,'Unexpected official file '+file);
   if(row.category==='armor/device')continue;
   const variant=l=>{
    if(!l)return row;
    const r=json(path.join(dir,path.dirname(file),'_variants',row.id,l+'.json'));
    assert(r.id===row.id&&r.category===row.category,'Mismatched variant '+row.id);
    return r;
   };
   rows.push({row,cat,variant});
  }
 }
 return index(rows,r=>r.row.id);
}
export async function readSupplement(){
 const rows=[];
 for(const category of ['artefact','armor','containers&category=backpacks']){
  const res=await fetch(wiki+category,{signal:AbortSignal.timeout(60000),redirect:'error'});
  assert(res.ok,'Wiki HTTP '+res.status);
  const items=await res.json();
  assert(Array.isArray(items)&&items.length>0&&items.length<2000,'Invalid wiki response');
  rows.push(...items);
 }
 return index(rows,r=>r.exbo_id);
}
export function buildCatalog(previous,official,supplement,revision,date){
 assert(/^[0-9a-f]{40}$/.test(revision)&&/^\d{4}-\d{2}-\d{2}$/.test(date),'Invalid revision');
 const old=index(categories.flatMap(c=>previous[c]),r=>r.exbo);
 const next=structuredClone(previous);
 delete next.wikiVersion;
 next.source=source;
 next.exboLicense=fs.readFileSync(new URL('../EXBO-LICENSE.txt',import.meta.url),'utf8').replaceAll('\r\n','\n');
 next.date=date;
 next.catalog={revision,region:'global',supplement:'https://stalzone.wiki/en/builds-calculator',legacyDate:'2026-10-13'};
 for(const c of categories)next[c]=[];
 const {names}=next;
 for(const id of new Set([...old.keys(),...official.keys(),...supplement.keys()])){
  const prev=old.get(id),entry=official.get(id),o=entry?.row,w=supplement.get(id);
  const cat=entry?.cat||prev?.cat||w?.category?.split('/')[0];
  assert(categories.includes(cat),'Unknown category '+id);
  assert(!prev||prev.cat===cat||['containers','backpacks'].includes(cat)&&['containers','backpacks'].includes(prev.cat),'Category changed '+id);
  assert(o||prev?.origin!=='exbo','EXBO item disappeared: '+id);
  if(!w&&!o){
   assert(prev&&cat==='armor'&&legacyArmor.has(id),'Item missing from both sources: '+id);
   next[cat].push({...prev,origin:'legacy'});
   continue;
  }
  const item={id:prev?.id||id,exbo:id,name:text((o||w).name.lines.en),cat,origin:o?'exbo':'wiki'};
  if(cat==='artefact'){
   assert(w&&Array.isArray(w.additionalStats),'Missing bonus data for '+id);
   item.base=o?baseRanges(o,names):ranges(w.stats,names);
   item.bonus=ranges(w.additionalStats,names);
   for(const stat of prev?.base||[]){
    const current=item.base.find(t=>t.k===stat.k);
    if(!current){
     assert(!w.stats.some(s=>s.name.key.split('.').at(-1)===stat.k),'Unconfirmed missing property '+id+' '+stat.k);
    }else if(stat.k.endsWith('_accumulation')&&current.max&&stat.max){
     const ratio=Math.abs(current.max/stat.max);
     assert(ratio>.1&&ratio<10,'Review infection scale '+id);
    }
   }
   assert(item.base.length||['9n7z','azq5t9so'].includes(id),'Empty artifact '+id);
   assert(item.bonus.length===(id==='azq5t9so'?0:id==='9n7z'?24:3),'Review bonus count '+id);
   if(o)for(let l=1;l<=15;l++)checkScaling(entry.variant(l),l,item.base,names);
   const removed=(prev?.bonus||[]).filter(s=>!item.bonus.some(t=>t.k===s.k));
   const added=item.bonus.filter(s=>!prev?.bonus.some(t=>t.k===s.k));
   if(prev?.bonusAliases)item.bonusAliases={...prev.bonusAliases};
   if(removed.length){
    assert(removed.length===1&&added.length===1,'Review bonus migration '+id);
    const from=removed[0].k,to=added[0].k;
    item.bonusAliases??={};
    for(const [k,v] of Object.entries(item.bonusAliases))if(v===from)item.bonusAliases[k]=to;
    delete item.bonusAliases[to];
    item.bonusAliases[from]=to;
   }
   assert(Object.values(artifactStats(item,15,145,undefined,3)).every(Number.isFinite),'Invalid calculated stats');
  }else{
   item.color=text((o||w).color);
   item.compat={...prev?.compat};
   for(const b of o?.infoBlocks||[]){
    const group=b.title?.key?.match(/\.compatible_(backpacks|containers)$/)?.[1];
    if(group)item.compat[group]=text(b.text.lines.en);
   }
   item.levels=Array.from({length:16},(_,l)=>{
    const s=o?officialLevel(cat==='armor'?entry.variant(l):o,names):wikiLevel(w,l,names);
    if(prev){
     const keys=Object.keys(prev.levels[l]);
     assert(keys.length<5||Object.keys(s).length>=keys.length/2,'Incomplete equipment stats '+id);
     if(o&&w)for(const k of keys){
      if(k in s)continue;
      assert(!w.stats?.some(e=>e.name.key.split('.').at(-1)===k),'Unconfirmed missing property '+id+' '+k);
     }
    }
    if(cat==='armor'){
     if(o||prev?.levels[l].bullet_dmg_factor>0)assert(number(s.bullet_dmg_factor)>=0,'Missing armor resistance '+id);
    }else{
     assert(Number.isInteger(s.size)&&s.size>=1&&s.size<=10&&number(s.effectiveness)>0&&
      number(s.inner_protection)>=0&&s.inner_protection<=100.001,'Invalid container '+id);
    }
    return s;
   });
  }
  next[cat].push(item);
 }
 for(const c of categories){
  assert(next[c].length>=previous[c].length*.9&&next[c].length<=previous[c].length*1.5,'Unexpected catalog size: '+c);
  next[c].sort((a,b)=>a.name.localeCompare(b.name,'en')||a.id.localeCompare(b.id,'en'));
 }
 index(categories.flatMap(c=>next[c]),i=>i.id);
 return next;
}

if(import.meta.main){
 const folder=process.argv[2];
 assert(folder,'Pass the path to a checkout of the EXBO item database');
 const revision=execFileSync('git',['-C',folder,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const file='public/data.json',previous=json(file);
 const next=buildCatalog(previous,readOfficial(folder),await readSupplement(),revision,new Date().toISOString().slice(0,10));
 for(const c of categories){
  const changes=next[c].filter(i=>{
   const prior=previous[c].find(x=>x.id===i.id);
   return !prior||!equal([prior.base,prior.bonus,prior.levels],[i.base,i.bonus,i.levels]);
  });
  console.log(c,next[c].length,'changed:',changes.map(i=>i.name).join(', ')||'none');
 }
 // No daily deployments just to change a date or record unrelated upstream commits.
 if(!previous.catalog||previous.exboLicense!==next.exboLicense||categories.some(c=>!equal(previous[c],next[c]))){
  fs.writeFileSync(file+'.tmp',JSON.stringify(next));
  fs.renameSync(file+'.tmp',file);
 }
}
