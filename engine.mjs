function numeric(value, regex, label) {
  const text = String(value ?? '').trim();
  if (!regex.test(text) || !Number.isFinite(Number(text)) || Number(text) > 10000000) throw Error('Invalid ' + label);
  return Number(text);
}
const integer = (v, label) => numeric(v, /^\d+$/, label);
const money = (v) => Math.round(100 * numeric(v, /^\d+(\.\d{1,2})?$/, 'EUR amount'));
const blank = (v) => v === '' || v === undefined || v === null;

export function optimal(rows, teams, budget) {
  const sorted = [...rows].sort((a,b) => a.id.localeCompare(b.id));
  let best = {ids:[], score:0, cost:0, teams:0};
  for (let mask=1; mask<2**sorted.length; mask++) {
    const pick = {ids:[], score:0, cost:0, teams:0};
    sorted.forEach((row,i) => {
      if (mask & (1<<i)) {
        pick.ids.push(row.id); pick.score+=row.score; pick.cost+=row.cost; pick.teams+=row.teams;
      }
    });
    if (pick.teams>teams || pick.cost>budget) continue;
    const sameScore = pick.score===best.score;
    const sameCost = sameScore && pick.cost===best.cost;
    if (pick.score>best.score || (sameScore && pick.cost<best.cost) ||
        (sameCost && pick.teams<best.teams) ||
        (sameCost && pick.teams===best.teams && pick.ids.join(',')<best.ids.join(','))) best=pick;
  }
  return best;
}

export function decision(summary, locations, settings, clock, rainByHour) {
  if (settings.length!==1) throw Error('Expected exactly one settings row');
  const global=settings[0];
  if (global.decision_window_start!=='12:00' || global.decision_window_end!=='16:00') throw Error('Unsupported global window');
  const actualTeams=integer(global.total_teams,'total teams');
  const teams=blank(global.override_total_teams)?actualTeams:integer(global.override_total_teams,'team override');
  const budget=money(global.total_budget_eur);
  const ids=locations.map(r=>r.location_id);
  if (ids.length!==Object.keys(summary.sites).length || new Set(ids).size!==ids.length || ids.some(id=>!Object.hasOwn(summary.sites,id))) throw Error('Sheet location IDs must match the summary exactly');
  const start=Math.max(12,clock.nextHour);
  if (start>=16) throw Error('The activation window has ended or has no complete hour remaining.');
  const hours=Array.from({length:16-start},(_,i)=>start+i);
  if (hours.some(h=>!Number.isFinite(rainByHour[h]) || rainByHour[h]<0)) throw Error('Forecast coverage is incomplete');
  const rain=hours.reduce((n,h)=>n+rainByHour[h],0);
  const rows=locations.map(r=>{
    const id=r.location_id, s=summary.sites[id];
    const row={id,name:s.name,level:'MANUAL_REVIEW',score:null,threshold:null,cost:null,teams:null,rain,effectiveRain:rain,allocated:0};
    try {
      if (String(r.counter_id)!==s.counter_id || r.location_name!==s.name) throw Error('Counter mapping mismatch');
      row.cost=money(r.activation_cost_eur); row.teams=integer(r.teams_required,'required teams');
      if (row.teams<1) throw Error('Required teams must be positive');
      row.actualCapacity=integer(r.local_team_capacity,'capacity');
      row.capacity=blank(r.override_team_capacity)?row.actualCapacity:integer(r.override_team_capacity,'capacity override');
      if (!blank(r.override_rain_mm)) row.effectiveRain=numeric(r.override_rain_mm,/^\d+(\.\d+)?$/,'window rain override');
      const values=hours.map(h=>s.profiles[[clock.quarter,clock.weekday,h].join('-')]);
      if (values.some(v=>!Number.isFinite(v))) throw Error('Historical profile unavailable');
      row.score=Math.round(values.reduce((a,b)=>a+b,0));
      row.threshold=s.thresholds[start].p50;
      const notes=(r.notes||'').trim().toLowerCase().split(',').map(n=>n.trim()).filter(Boolean);
      if (!['open','closed','manual_review'].includes(r.operating_status) || r.operating_status==='manual_review' || notes.some(n=>!['closed','no_activation'].includes(n))) throw Error('Status or notes require human review');
      if (![r.activation_start_local,r.activation_end_local].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || r.activation_start_local>=r.activation_end_local) throw Error('Invalid opening hours');
      if (r.operating_status==='closed' || notes.length || r.activation_start_local>start+':00' || r.activation_end_local<'16:00') {
        row.level='DEPRIORITISE'; row.reason='Site unavailable for the common window';
      } else if (row.score<row.threshold) {
        row.level='DEPRIORITISE'; row.reason='Below historical median for the remaining window';
      } else {
        row.level='MAINTAIN'; row.eligible=row.teams<=row.capacity;
        row.reason=row.eligible?'Eligible; outside the selected subset':'Insufficient local team capacity';
      }
    } catch(error) {row.reason=error.message;}
    return row;
  });
  const chosen=optimal(rows.filter(r=>r.eligible),teams,budget);
  for (const row of rows) if (chosen.ids.includes(row.id)) {
    row.level='PRIORITISE';row.allocated=row.teams;row.reason='Selected within team and budget limits';
  }
  const rehearsal=!blank(global.override_total_teams)||locations.some(r=>!blank(r.override_rain_mm)||!blank(r.override_team_capacity));
  return {rows,chosen,teams,actualTeams,budget,rain,start,rehearsal};
}
