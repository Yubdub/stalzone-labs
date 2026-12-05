import fs from 'node:fs';import assert from 'node:assert/strict';import {optimize,budgetRarityUpgrades,evaluateEditedBuild,filterStats,optimizerReferenceResult,searchOwnedBuilds} from '../public/core.js';
const data=JSON.parse(fs.readFileSync('public/data.json'));
const specs=[['Atom',2,127.64],['Rime',4,154.45],['Sun',3,138.7],['Black Hole',3,141.94],['Fossil',2,125.25],['Viburnum Branch',2,124.08]];
const items=specs.map(([name,rarity,quality])=>{const a=data.artefact.find(a=>a.name===name);return{id:a.id,rarity,quality,level:15,bonusKeys:a.bonus.map(b=>b.k).slice(0,3)};});
const cfg={armor:data.armor.find(a=>a.name==='Centurion Armored Suit').id,armorLevel:15,container:data.containers.find(c=>c.name==='Overton Container').id,level:15,omitOwned:true,ownedInventory:items.map(i=>({...i,quantity:1})),market:{items:{}},filters:{},includeOrdinaryArtifacts:false};
const base=evaluateEditedBuild(items,cfg,data);assert(base.safe);assert.equal(base.s.cost,0);assert(Math.abs(base.s.ehp-584.22979)<.001);
for(const stat of filterStats.filter(s=>s.key!=='cost'))cfg.filters[stat.key]={min:Math.floor(((stat.key==='bullet_dmg_factor'?base.s.container_bullet_resistance:base.s[stat.key]||0)+1e-10)*100)/100,max:null};
cfg.filters.cost={min:null,max:27000000};cfg.referenceBuild={cfg:{...cfg},items};
const result=optimizerReferenceResult(data,cfg);assert(result?.matches&&result.safe);assert.equal(result.s.cost,0);assert.equal(searchOwnedBuilds(data,cfg,6).results.filter(r=>r.matches).length,1);
assert.equal(optimizerReferenceResult(data,{...cfg,filters:{...cfg.filters,ehp:{min:700}}}),null);
assert.equal(optimizerReferenceResult(data,{...cfg,rarityExclusions:{[items[0].id]:[2]}}),null);
assert.equal(optimizerReferenceResult(data,{...cfg,filters:{...cfg.filters,cost:{min:1}}}),null);
assert.equal(optimizerReferenceResult(data,{...cfg,referenceBuild:{...cfg.referenceBuild,items:items.slice(1)}}),null);
// The free reference passes every floor. That mustn't erase better tier
// combinations, even with the default two-type spacing between results.
const catalog={...data,artefact:data.artefact.filter(a=>items.some(i=>i.id===a.id))};
const market={items:{}};
for(const [idx,tier,median] of [[0,3,26999999],[2,4,23250000],[4,3,28166666.5],[5,3,15000000],[1,4,5500000]]){
 const id=catalog.artefact.find(a=>a.id===items[idx].id).exbo;
 market.items[id]={groups:[{level:15,tier,median,lastSale:new Date().toISOString()}]};
}
const budget={...cfg,market,filters:{...cfg.filters,cost:{max:42000000}},minTypeChanges:2,includeStatLeaders:true};
const options=optimize(catalog,budget).result;
const free=options.find(b=>b.s.cost===0);
assert(free);
const upgrades=options.filter(b=>b.rarityUpgrade);
assert.deepEqual(upgrades.map(b=>b.s.cost).sort((a,b)=>a-b),[15000000,23250000,26999999,28166666.5,38250000,41999999]);
assert(upgrades.every(b=>b.safe&&b.matches&&b.s.ehp>free.s.ehp&&b.items.find(i=>i.id===items[1].id).quality===154.45));
const smallWallet={...budget,filters:{...budget.filters,cost:{max:15000000}}};
// The pink Atom enables a stored Cursed Rose. With both, a max-roll
// pink Branch exceeds radiation but a slightly lower roll is safe.
const rose=data.artefact.find(a=>a.name==='Cursed Rose');
const storedRose={id:rose.id,level:15,rarity:4,quality:154.15,bonusKeys:rose.bonus.slice(0,3).map(b=>b.k),quantity:1};
const withRose={...budget,ownedInventory:[...budget.ownedInventory,storedRose]};
const seed=evaluateEditedBuild([{...items[0],rarity:3,quality:145},storedRose,...items.slice(2)],withRose,data);
const pair=budgetRarityUpgrades(data,withRose,[free,seed]).find(b=>b.s.cost===41999999);
assert(pair.safe&&pair.matches&&pair.s.ehp>593&&pair.items[5].quality===144.43);
assert(!evaluateEditedBuild([...pair.items.slice(0,5),{...pair.items[5],quality:144.44}],withRose,data).safe);
assert.equal(budgetRarityUpgrades(catalog,smallWallet,[free]).length,1);
for(const override of [{ignoreMarketDetails:true},{omitOwned:false},{market:{items:{}}},
 {rarityExclusions:{[items[5].id]:[3]}},
 {ownedInventory:[...cfg.ownedInventory,{...items[5],rarity:3,quality:140,quantity:1}]}]){
 assert.equal(budgetRarityUpgrades(catalog,{...smallWallet,...override},[free]).length,0);
}
console.log('Screenshot regression passed: six exact owned artifacts, EHP 584.23, all loaded minima, safe, zero purchase cost; changed targets/exclusions/budget and full slots still enforced.');
