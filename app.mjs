import {decision} from './engine.mjs';
import {gateway} from './runtime.mjs';
const el=id=>document.getElementById(id);
const fmt=n=>n==null?'—':Math.round(n).toLocaleString('en-IE');
const money=n=>n==null?'—':'€'+(n/100).toFixed(2);
const json=async path=>{const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error('Unavailable: '+path);return r.json();};
const cell=(tag,value)=>{const x=document.createElement(tag);x.textContent=value;return x;};
let summary;
function display(result){
 const table=document.createElement('table'),head=document.createElement('tr');
 ['Site','Level','Expected passages','Median threshold','Teams used / needed','Cost','Rain mm actual / effective','Reason'].forEach(v=>head.append(cell('th',v)));
 table.append(head);
 for(const r of result.rows){const tr=document.createElement('tr');[r.name,r.level,fmt(r.score),fmt(r.threshold),r.allocated+' / '+(r.teams??'—'),money(r.cost),r.rain.toFixed(1)+' / '+r.effectiveRain.toFixed(1),r.reason].forEach(v=>tr.append(cell('td',v)));table.append(tr);}
 el('table').replaceChildren(table);
}
async function run(sample){
 el('ask').disabled=el('demo').disabled=true;el('table').replaceChildren();el('sources').textContent='';el('answer').textContent='Checking inputs…';
 el('mode').textContent=sample?'Sample rehearsal · fictional resources and rain':'Planning preview · current inputs';
 try{
  let q=el('question').value, id=el('site').value;
  const written=el('written').value.trim().toLowerCase();
  if(written){
   const matched=Object.entries(summary.sites).find(([,s])=>written.includes(s.name.toLowerCase()));
   if(matched)id=matched[0];
   const rules=[['revenue',/revenue|profit|sales/],['whatif',/what if|what-if|override|rehearsal/],['why',/\bwhy\b/],['weather',/weather|rain|season|december/],['rank',/historical|strongest|ranking/],['today',/deploy|today|allocat/]];
   q=rules.find(([,rule])=>rule.test(written))?.[0]??'unsupported';
  }
  if(!sample && gateway){
   const response=await fetch(gateway+'/api/ask',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,site:id}),signal:AbortSignal.timeout(35000)});
   if(!response.ok)throw Error('Gateway returned '+response.status);
   const result=await response.json();
   const warnings=Object.keys(result.source_errors);
   el('sources').textContent='Read '+result.retrieved+' · Summary '+result.version+' · AI '+result.ai_status+(result.forecast_created?' · Forecast '+result.forecast_created:'')+(warnings.length?' · Missing: '+warnings.join(', '):'');
   el('answer').textContent=[result.answer,...result.explanation].join(' ');
   if(result.allocation){display(result.allocation);if(result.allocation.rehearsal)el('mode').textContent='Sheet rehearsal · overrides active';}
   return;
  }
  let input,problem='';
  try{
   if(!sample && location.hostname.endsWith('.github.io'))throw Error('Public gateway and published Sheet are awaiting configuration. Historical evidence and sample rehearsal are available.');
   input=await json(sample?'data/rehearsal.json':'/api/inputs');problem=Object.entries(input.errors).map(([k,v])=>k+' — '+v).join(' · ');
  }
  catch(e){problem=e.message;}
  el('sources').textContent=(sample?'Simulated Monday, quarter 4 · 12:00 Dublin':input?'Read '+input.retrieved+' · Dublin date '+input.date:'Live sources unavailable')+' · Summary '+summary.version+(input?.forecast?.created?' · Forecast issued '+input.forecast.created:'')+(problem?' · '+problem:'');
  if(q==='rank'){const ranked=Object.values(summary.sites).sort((a,b)=>b.common_mean-a.common_mean);el('answer').textContent=ranked.map(s=>s.name+' '+fmt(s.common_mean)).join(' · ')+'. Passages per comparable hour [H01].';return;}
  if(q==='weather'){el('answer').textContent=summary.evidence.H02+' [H02] '+summary.evidence.W01+' [W01]';return;}
  if(q==='revenue'){el('answer').textContent='Revenue cannot be estimated from street passages. Store visits, conversion and sales data would be required.';return;}
  if(q==='unsupported'){el('answer').textContent='This planner covers team allocation, site explanations, Sheet rehearsals and historical traffic. Choose a supported question.';return;}
  if(problem)throw Error(problem);
  const r=decision(summary,input.locations,input.settings,input.clock,input.forecast.hours);
  let answer='Allocated '+r.chosen.teams+' of '+r.teams+' teams · '+money(r.chosen.cost)+' of '+money(r.budget)+' · '+r.start+':00–16:00 Dublin. Calendar estimates use 2022–2024 [P01].';
  if(q==='why'){const row=r.rows.find(v=>v.id===id);answer=row.name+' · '+row.reason+'. Estimated passages '+fmt(row.score)+', threshold '+fmt(row.threshold)+'. Its 2025 four-hour validation MAE was '+fmt(summary.sites[id].validation_mae)+' passages. [P01]';}
  if(q==='whatif'){
   const base=decision(summary,input.locations.map(l=>({...l,override_rain_mm:'',override_team_capacity:''})),input.settings.map(s=>({...s,override_total_teams:''})),input.clock,input.forecast.hours);
   answer='Before: '+(base.chosen.ids.join(', ')||'none')+'. With overrides: '+(r.chosen.ids.join(', ')||'none')+'. Rain is contextual [W01].';
  }
  if(r.rehearsal)el('mode').textContent=sample?'Sample rehearsal · fictional inputs':'Sheet rehearsal · overrides active';
  el('answer').textContent=answer;display(r);
 }catch(e){el('answer').textContent='Allocation unavailable. '+e.message;}
 finally{el('ask').disabled=el('demo').disabled=false;}
}
try{
 summary=await json('data/summary.json');
 const sites=Object.entries(summary.sites).sort(([,a],[,b])=>b.common_mean-a.common_mean);
 for(const [id,s] of sites){const option=cell('option',s.name);option.value=id;el('site').append(option);
 const row=cell('div','');row.className='bar';const bar=cell('i','');bar.style.width=100*s.common_mean/sites[0][1].common_mean+'%';row.append(cell('span',s.name),bar,cell('strong',fmt(s.common_mean)));el('chart').append(row);}
 el('ask').onclick=()=>run(false);el('demo').onclick=()=>run(true);
 await run(location.hash==='#rehearsal');
}catch(e){el('answer').textContent='Historical summary unavailable. '+e.message;}
