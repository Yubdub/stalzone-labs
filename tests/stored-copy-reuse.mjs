import fs from 'node:fs';import assert from 'node:assert/strict';import {reuseStoredCopies,evaluateEditedBuild,optimize} from '../public/core.js';import {buildCost} from '../public/pricing.js';
const data=JSON.parse(fs.readFileSync('public/data.json'));const make=(name,rarity,quality)=>{const a=data.artefact.find(a=>a.name===name);return{id:a.id,rarity,quality,level:15,bonusKeys:a.bonus.slice(0,3).map(b=>b.k)};};
const items=[make('Atom',2,127.64),make('Rime',4,160),make('Cursed Rose',4,160),make('Cursed Rose',4,154.15),make('Shard',3,143.3),make('Black Hole',3,141.94),make('Magma',2,123.42)];const owned=items.filter((_,i)=>![1,2].includes(i)).map(item=>({...item,quantity:1}));owned.push({...make('Rime',4,154.45),quantity:1});
const market={items:{}};for(const item of items){const a=data.artefact.find(a=>a.id===item.id);market.items[a.exbo]={groups:[{tier:item.rarity,level:15,median:a.name==='Rime'?6000000:a.name==='Cursed Rose'?17994999.5:1000000,lastSale:new Date().toISOString(),sales:10}]};}
const cfg={armor:data.armor.find(a=>a.name==='Centurion Armored Suit').id,armorLevel:15,container:data.containers.find(c=>c.name==='Barrel Container').id,level:15,ownedInventory:owned,omitOwned:true,market,filters:{ehp:{min:620},health_bonus:{min:10},regeneration_bonus:{min:4},cost:{max:27000000}},frost:20};const original=evaluateEditedBuild(items,cfg,data);assert(original.safe&&original.matches);const next=reuseStoredCopies(data,cfg,items);assert(next.safe&&next.matches);assert.equal(next.items[1].quality,154.45);assert.equal(buildCost(next.items,cfg,data,market).quotes[1].owned,true);assert.equal(original.s.cost-next.s.cost,6000000);assert(next.s.ehp<original.s.ehp,'Recalculate using actual stored roll');assert.equal(next.items.length,7);assert.equal(items[1].quality,160,'Do not mutate input');
const twice=reuseStoredCopies(data,{...cfg,filters:{}},[items[1],items[1]]);assert.equal(buildCost(twice.items,cfg,data,market).ownedSlots,1,'One physical copy covers only one slot');
const strict={...cfg,filters:{ehp:{min:(original.s.ehp+next.s.ehp)/2}}};const stronger=reuseStoredCopies(data,strict,items);assert.equal(stronger.items[1].quality,160,'Do not use an owned copy that misses stat targets');
const minWallet=reuseStoredCopies(data,{...cfg,filters:{cost:{min:original.s.cost}}},items);assert.equal(minWallet.items[1].quality,160,'Respect minimum wallet');
const disabled=reuseStoredCopies(data,{...cfg,omitOwned:false,filters:{}},items);assert.equal(disabled.items[1].quality,160);assert.equal(disabled.fullOwned,false);
const rime=data.artefact.find(a=>a.name==='Rime'),small={...data,artefact:[rime],containers:[{id:'test-bag',levels:[{size:1,effectiveness:100,inner_protection:60}]}],backpacks:[]};const tinyCfg={...cfg,armor:'',container:'test-bag',filters:{bullet_dmg_factor:{min:20},cost:{max:7000000}},ownedInventory:[owned.at(-1)],preferAcquisition:false,minTypeChanges:1};const found=optimize(small,tinyCfg);assert(found.result.length);assert(found.result.every(result=>result.items[0].quality===154.45&&result.s.cost===0));
console.log('Stored Rime regression passed: exact copy substituted, 6,000,000 saved, stats recomputed, quantity/targets/minimum wallet respected, disabled credit preserved, optimizer returns actual stored roll.');console.log(JSON.stringify({beforeEHP:original.s.ehp,afterEHP:next.s.ehp,beforeCost:original.s.cost,afterCost:next.s.cost}));
// A higher-tier stored Atom offsets the vitality lost on a lower-roll Magma.
// The second Cursed Rose is still a purchase.
{
 const proposed=[make('Atom',1,115),make('Rime',4,154.45),...items.slice(2,6),make('Magma',2,130)];
 const prices=structuredClone(market);
 const groups=item=>prices.items[data.artefact.find(a=>a.id===item.id).exbo].groups;
 groups(items[0]).push({...groups(items[0])[0],tier:1,median:2550000});
 groups(items[2])[0].median=17989000;
 groups(items[6])[0].median=8888888;
 const minima={ehp:627.01,bullet_dmg_factor:108.69,heal_efficiency:15.85,health_bonus:11.98,
  speed:-5,running_speed:0,regeneration_bonus:4.27,artefakt_heal:0,stamina_bonus:14.04,max_weight_bonus:25};
 const filters=Object.fromEntries(Object.entries(minima).map(([key,min])=>[key,{min}]));
 filters.cost={max:42000000};
 const search={...cfg,market:prices,filters};
 // With a wallet cap, expired prices cannot establish affordability.
 const scallop=make('Scallop',4,155.95);
 const budgetCfg={...search,ownedInventory:[...owned,{...scallop,quantity:1}],includeStatLeaders:true};
 const baseline=[items[0],owned.at(-1),scallop,...items.slice(3)];
 const buyRose=baseline.map(i=>i===scallop?items[2]:i);
 const expired=structuredClone(prices);
 for(const entry of Object.values(expired.items))for(const g of entry.groups)g.lastSale='2000-01-01';
 assert(!evaluateEditedBuild(buyRose,{...budgetCfg,market:expired},data).matches);
 assert(!evaluateEditedBuild(baseline.map(i=>i.id===items[1].id?items[2]:i),budgetCfg,data).safe);
 const catalog={...data,artefact:data.artefact.filter(a=>baseline.some(i=>i.id===a.id))};
 const options=optimize(catalog,budgetCfg).result;
 assert(options.some(b=>b.s.cost===0));
 assert(options.some(b=>b.s.cost===17989000&&b.s.ehp.toFixed(2)==='632.06'));
 assert.equal(evaluateEditedBuild(proposed,search,data).s.cost,29427888);
 for(const order of [proposed,proposed.slice().reverse()]){
  const reused=reuseStoredCopies(data,search,order);
  assert(reused.matches&&reused.safe);
  assert.equal(reused.s.cost,17989000);
  assert.equal(reused.s.ehp.toFixed(2),'632.06');
  assert.equal(buildCost(reused.items,search,data,prices).ownedSlots,6);
 }
 // Neither swap alone passes this tighter range.
 filters.health_bonus.max=12;
 assert.equal(reuseStoredCopies(data,search,proposed).s.cost,17989000);
 assert.equal(reuseStoredCopies(data,{...search,rarityExclusions:{[items[0].id]:[2]}},proposed).s.cost,29427888);
}
