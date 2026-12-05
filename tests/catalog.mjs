import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildCatalog,officialLevel,checkScaling} from '../scripts/refresh-catalog.mjs';
import {artifactStats,evaluateEditedBuild} from '../public/core.js';

const data=JSON.parse(fs.readFileSync('public/data.json'));
const cats=['artefact','armor','containers','backpacks'];
assert.match(data.catalog.revision,/^[0-9a-f]{40}$/);
const ids=new Set();
for(const cat of cats){
 assert(data[cat].length>0);
 for(const item of data[cat]){
  assert(!ids.has(item.id));ids.add(item.id);
  assert(['exbo','wiki','legacy'].includes(item.origin));
  if(cat==='artefact'){
   for(const l of [0,5,10,15]){
    const stats=artifactStats(item,l,145,undefined,3);
    assert(Object.values(stats).every(Number.isFinite));
   }
   for(const target of Object.values(item.bonusAliases||{}))assert(item.bonus.some(b=>b.k===target));
  }else{
   assert.equal(item.levels.length,16);
   for(const stats of item.levels)assert(Object.values(stats).every(Number.isFinite));
  }
 }
}
const items=data.artefact.slice(0,6).map(i=>({id:i.id,level:15,rarity:3,quality:145}));
for(const c of [...data.containers,...data.backpacks]){
 const r=evaluateEditedBuild(items.slice(0,c.levels[0].size),{armor:data.armor[0].id,armorLevel:15,container:c.id},data);
 assert(Number.isFinite(r.s.ehp));
}

const name={key:'factor.bullet_dmg_factor',lines:{en:'Bullet resistance'}};
const stat=value=>({name,type:'numeric',value});
const armor={id:'ab12',category:'armor/combat',name:{lines:{en:'Test armor'}},color:'RANK_MASTER',infoBlocks:[
 {elements:[stat(350)]},{title:{key:'info.upgrade_stats'},elements:[stat(100)]}
]};
assert.equal(officialLevel(armor).bullet_dmg_factor,350);
assert.throws(()=>officialLevel({infoBlocks:[{elements:[stat(null)]}]}));
const item={id:armor.id,exbo:armor.id,cat:'armor',origin:'exbo',levels:Array.from({length:16},()=>({bullet_dmg_factor:200}))};
const previous={armor:[item],artefact:[],containers:[],backpacks:[],names:{}};
const source=new Map([[armor.id,{cat:'armor',row:armor,variant:()=>armor}]]);
const build=(p=previous,db=source)=>buildCatalog(p,db,new Map(),'a'.repeat(40),'2026-12-05');
const updated=build();
assert.equal(updated.armor[0].levels[15].bullet_dmg_factor,350);
assert.deepEqual(build(updated),updated);
assert.throws(()=>build(previous,new Map()),/disappeared/);
source.get(armor.id).variant=l=>l===7?{infoBlocks:[]}:armor;
assert.throws(()=>build());
assert.equal(previous.armor[0].levels[15].bullet_dmg_factor,200);
const range={name,type:'range',min:13,max:26,formatted:{valueColor:'53C353'}};
const row={id:'ab',infoBlocks:[{elements:[range]}]},base=[{k:'bullet_dmg_factor',min:10,max:20,good:true}];
checkScaling(row,15,base);
range.max=28;
assert.throws(()=>checkScaling(row,15,base),/scaling/);
console.log('Catalog checks passed for '+ids.size+' items, upgrade totals, scaling, missing data and repeat updates.');
