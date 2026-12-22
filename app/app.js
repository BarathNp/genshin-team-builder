'use strict';
const {chars: C, weapons: W, sets: S} = window.DATA;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ELS = ['Pyro', 'Hydro', 'Anemo', 'Electro', 'Dendro', 'Cryo', 'Geo'];
const ROLE = {D: 'Main damage', S: 'Off-field damage', B: 'Buffer', H: 'Healer', P: 'Shielder'};
const STAT = {A: 'ATK%', H: 'HP%', D: 'DEF%', M: 'Elemental Mastery', E: 'Energy Recharge', CR: 'CRIT Rate', CD: 'CRIT DMG', X: 'Elemental DMG', F: 'Physical DMG', '+': 'Healing Bonus'};
const PROP = {FIGHT_PROP_ATTACK_PERCENT: 'A', FIGHT_PROP_HP_PERCENT: 'H', FIGHT_PROP_DEFENSE_PERCENT: 'D', FIGHT_PROP_ELEMENT_MASTERY: 'M',
  FIGHT_PROP_CHARGE_EFFICIENCY: 'E', FIGHT_PROP_CRITICAL: 'CR', FIGHT_PROP_CRITICAL_HURT: 'CD', FIGHT_PROP_PHYSICAL_ADD_HURT: 'F', FIGHT_PROP_HEAL_ADD: '+'};
const DMGPROP = {FIRE: 'Pyro', ELEC: 'Electro', WATER: 'Hydro', WIND: 'Anemo', ICE: 'Cryo', ROCK: 'Geo', GRASS: 'Dendro'};
const BONUS = {Pyro: 40, Electro: 41, Hydro: 42, Dendro: 43, Anemo: 44, Geo: 45, Cryo: 46};
const byName = Object.fromEntries(Object.entries(C).map(([k, c]) => [c.name, k]));
const nm = k => C[k].name;
const has = (k, r) => C[k].roles.includes(r) || conOn(k).some(e => e[1] === 'role' && e[2] === r);
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

/* ---------- state ---------- */
const KEY = 'gtb1';
let st = {team: [null, null, null, null], lock: [false, false, false, false], builds: {}, own: {}, fav: {}, imp: {}, saved: [], uid: '', ownedOnly: false};
// Saved in this browser and in save.json, so the same teams show up in every browser on this PC.
// The file is read before anything is shown, so a click can never overwrite a save that is still loading.
let fileTs = -1; // -1: file not readable, so never write to it
{
  let mine = {}, file = {};
  try { mine = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
  try { const x = new XMLHttpRequest(); x.open('GET', '/api/save', false); x.send(); if (x.status === 200) { file = JSON.parse(x.responseText); fileTs = file.ts || 0; } } catch {}
  st = {...st, ...(fileTs > (mine.ts || 0) ? file : mine)};
}
let seenTeams = new Set(); // teams already shown by the fill button, so repeats give new ideas
let sel = 0, elF = '', showF = Object.keys(st.own).length ? 'own' : 'all';
// Each mode keeps its own teams. Endgame teams are stored per rotation, so a new rotation starts clean.
const emptySq = () => ({team: [null, null, null, null], lock: [false, false, false, false]});
{ const {team, lock} = st; delete st.team; delete st.lock; st.sq ||= {free: [{team, lock}]}; st.mode ||= 'free'; st.which ||= {}; st.ti ||= 0; }
let EG = null, egErr = '';
const COUNT = {free: 1, abyss: 2, stygian: 3};
function squads() {
  const r = rot(), key = st.mode === 'free' ? 'free' : st.mode + ':' + (r ? r.id + (r.diff === 'hard' ? ':hard' : '') : 'none'); // Hard has its own teams
  st.sq[key] ||= Array.from({length: COUNT[st.mode]}, emptySq);
  return st.sq[key];
}
let wiped = null; // the teams from before the last reset, for Undo
const cur = () => squads()[Math.min(st.ti, COUNT[st.mode] - 1)];
// Someone the builder does not know (yet) leaves an empty slot instead of breaking the page.
Object.values(st.sq).flat().forEach(q => { q.team.forEach((k, i) => { if (k && !C[k]) { q.team[i] = null; q.lock[i] = false; } }); if (q.main && !C[q.main]) q.main = null; });
for (const p of ['team', 'lock', 'main']) Object.defineProperty(st, p, {get: () => cur()[p], set: v => { cur()[p] = v; }, enumerable: false});
// Characters the player anchored as main damage (at most one per team). They come first wherever a carry matters.
let cmp = null; // open comparison: {sq, i, a, b, main}
const anch = new Set();
/* ---------- what constellations change ---------- */
st.cons ||= {};
const consOf = k => st.cons[k] ?? st.imp[k]?.cons ?? null;
// Effects the player has unlocked: [constellation, kind, value, who it helps, reason]. Rated in tools/cons.txt.
const conMemo = new Map();
function conOn(k) {
  const n = st.own[k] ? consOf(k) || 0 : 0, m = conMemo.get(k); if (m && m[0] === n) return m[1];
  const v = (C[k].ce || []).filter(e => e[0] <= n && e[1] !== 'want'); conMemo.set(k, [n, v]); return v;
}
const PHYS = ['Eula', 'Razor', 'Freminet'], PLUNGE = ['Xiao', 'Gaming', 'Varesa', 'Diluc'];
// Does a team effect reach someone who uses it? The main damage dealer counts first.
function conFits(k, who, t, lead, rx) {
  const x = lead && lead !== k ? [lead] : t.filter(y => y !== k); if (!x.length) return false;
  return who.split(',').some(w => w === 'any' ? true : w === 'reaction' ? rx.some(r => !['Freeze', 'Crystallize', 'Superconduct'].includes(r)) && x.some(y => C[y].el !== 'Geo' && !PHYS.includes(nm(y)) && !['Wanderer', 'Xiao', 'Xianyun', 'Skirk', 'Neuvillette'].includes(nm(y))) : w === 'phys' ? x.some(y => PHYS.includes(nm(y))) : w === 'plunge' ? x.some(y => PLUNGE.includes(nm(y)))
    : w === 'moon' ? x.some(y => C[y].flags.includes('moon')) : w.startsWith('melee:') ? x.some(y => C[y].el === w.slice(6) && !['Bow', 'Catalyst'].includes(C[y].wt))
    : w === 'Lunar-Crystallize' ? rx.includes(w) && x.some(y => C[y].flags.includes('moon'))
    : w === 'Stellar' || w === 'Lunar' ? rx.some(r => r.startsWith(w)) : RES[w] ? x.some(y => C[y].el === w) : rx.includes(w));
}
const lacks = k => st.own[k] && consOf(k) !== null ? (C[k].ce || []).filter(e => e[1] === 'want' && consOf(k) < e[0]) : [];
function conScore(t, lead) {
  if (!t.some(k => conOn(k).length || lacks(k).length)) return 0;
  let s = 0, rx;
  for (const k of t) {
    let p = 0;
    for (const e of conOn(k)) {
      if (e[1] === 'self') p += k === lead ? e[2] : e[2] / 2;
      else if (e[1] === 'team' && conFits(k, e[3], t, lead, rx ||= reactions(t).map(r => r[0]))) p += e[2];
    }
    s += Math.min(18, p) - lacks(k).reduce((a, e) => a + e[2], 0);
  }
  return s;
}
function conLines(t) {
  const lead = carry(t), rx = reactions(t).map(r => r[0]), out = [];
  for (const k of t) {
    const on = conOn(k).filter(e => ['self', 'team'].includes(e[1]));
    const yes = on.filter(e => e[1] === 'self' || conFits(k, e[3], t, lead, rx)).sort((a, b) => b[2] - a[2]).slice(0, 3).sort((a, b) => a[0] - b[0]);
    const no = t.length === 4 ? on.filter(e => e[1] === 'team' && e[2] >= 4 && !conFits(k, e[3], t, lead, rx)) : [], miss = lacks(k);
    const say = a => a.map(e => `C${e[0]}: ${e[4]}`).join('; ');
    if (yes.length || no.length || miss.length) out.push([k, yes.length ? say(yes) + '.' : '', [...no.map(e => `C${e[0]} is not used here: ${e[4]}.`), ...miss.map(e => `At C${consOf(k)}, ${e[4]}.`)]]);
  }
  return out;
}
// Refunded energy lowers the Energy Recharge goal, which can free the sands for a damage stat.
function conKit(k, c) {
  const cut = conOn(k).filter(e => e[1] === 'er').reduce((a, e) => a + e[2], 0); if (!cut) return c;
  const er = Math.max(100, c.er - cut), m = c.mains[0], free = er <= 160 && m[0] === 'E' && m.length > 1;
  return {...c, er, er0: c.er, mains: free ? [[...m.slice(1), 'E'], ...c.mains.slice(1)] : c.mains, freed: free};
}
function readAnchors() {
  anch.clear();
  for (const q of squads()) { if (q.main && !q.team.includes(q.main)) q.main = null;
    // The main damage dealer always sits in slot 1.
    const at = q.main ? q.team.indexOf(q.main) : 0;
    if (at > 0) for (const a of [q.team, q.lock]) [a[0], a[at]] = [a[at], a[0]];
    if (q.main) anch.add(q.main); }
  if (cmp?.main) [cmp.a, cmp.b].forEach(k => k && anch.add(k));
}
// With a main picked, damage dealers who also work off the field count as support.
const isD = k => anch.has(k) || (C[k].roles[0] === 'D' && !st.role[k] && !(anch.size && has(k, 'S') && C[k].rot.s.length));
const canD = k => anch.has(k) || (has(k, 'D') && !st.role[k]);
/* Support roles: the same character geared for own damage, for buffs, or to lower enemy resistance. */
st.role ||= {};
const JOB = {main: 'Main damage', off: 'Off-field damage', buff: 'Buffer', res: 'Lower resistance'};
// These lower resistance through their own kit, whatever they wear.
const INNATE = {Danica: ['Electro', 'Cryo'], Escoffier: ['Hydro', 'Cryo'], Linnea: ['Geo'], Lauma: ['Dendro', 'Hydro'], Zhongli: ['Pyro', 'Hydro', 'Electro', 'Cryo', 'Anemo', 'Geo', 'Dendro']};
const SWIRL = ['Pyro', 'Hydro', 'Electro', 'Cryo'];
// Lowering resistance only helps if the main damage (or, without one, a teammate) uses that element.
function roleHelps(k, r) {
  if (r.id !== 'res') return true;
  const t = st.team.filter(Boolean), lead = carry(t), els = r.els[0] === 'swirl' ? SWIRL : r.els;
  return (lead && lead !== k ? [lead] : t.filter(x => x !== k)).some(x => els.includes(C[x].el));
}
// Who the supports should help: the picked main, else slot 1 if they can carry, else the usual damage dealer.
function mainOf() {
  const t = st.team.filter(Boolean), s0 = st.team[0];
  return t.find(k => anch.has(k)) || (s0 && canD(s0) ? s0 : carry(t)) || null;
}
// What each support build gives the main damage dealer: points and a plain reason. Judgement calls, not calculated damage.
function roleGives(k, r, lead, t) {
  const L = C[lead], n = nm(lead), me = nm(k), atk = L.mains[0].includes('A'), rx = reactions(t).map(x => x[0]), own = reactions([k, lead]).map(x => x[0]);
  const amp = rx.some(x => ['Vaporize', 'Melt', 'Quicken', 'Swirl', 'Hyperbloom', 'Bloom', 'Burning'].includes(x)) && L.el !== 'Geo';
  const tt = atk && r.best && W[r.best].name === 'Thrilling Tales of Dragon Slayers' ? 3 : 0;
  switch (r.id === 'off' ? 'off' : r.set) {
    case '15002': return [12, `enemies lose 40% ${L.el} resistance when they Swirl it.`];
    case '15025': return [12, `enemies lose 30% Dendro resistance.`];
    case '15007': return [(atk ? 7 : 1) + tt, `${n} gets 20% ATK after ${me}’s Burst${tt ? ', and more from the weapon when you swap' : ''}.`];
    case '15017': return [(atk ? 6 : 1) + tt + (has(k, 'P') ? 3 : 0), atk ? `${n} gets 20% ATK while ${me}’s Skill keeps hitting${has(k, 'P') ? ', and a stronger shield' : ''}.` : has(k, 'P') ? `${n} gets a 30% stronger shield.` : 'the team gets 20% ATK.'];
    case '15014': return [rx.includes('Crystallize') && SWIRL.includes(L.el) ? 3 : 0, `35% more ${L.el} damage if you pick up the Crystallize shard.`];
    case '10007': return [(amp && L.mains.flat().includes('M') ? 7 : amp ? 4 : 0) + tt, `${n} gets 120 Elemental Mastery${tt ? ', and ATK from the weapon when you swap' : ''}.`];
    case '15037': return [own.length || (L.el === C[k].el && rx.length) ? C[k].region === 'NATLAN' ? 11 : 5 : 0, `${n} deals up to ${C[k].region === 'NATLAN' ? 40 : 12}% more elemental damage after ${me}’s reactions.`];
    case '15042': return [L.flags.includes('moon') && rx.some(x => x.startsWith('Lunar')) ? 8 : rx.some(x => x.startsWith('Lunar')) ? 4 : 0, `the team gets Elemental Mastery and stronger Lunar reactions.`];
    case '15045': { const hex = t.filter(x => C[x].flags.includes('hex')).length > 1; return [hex ? 11 : L.el === C[k].el ? 7 : 0, `${n} deals ${hex ? 40 : 20}% more damage of their element, once the set’s quest is done.`]; }
    case '15048': return [rx.some(x => x.startsWith('Stellar')) ? L.conv.some(x => x.startsWith('Stellar')) ? 12 : 6 : 0, `the team’s Stellar reactions hit 50% harder.`];
  }
  return [C[k].roles[0] === 'S' ? 5 : 2, ''];
}
// The mix of support builds that helps the main most. A set that does not stack counts only once.
function bestRoles(k) {
  const lead = mainOf(); if (!lead || lead === k) return null;
  let t = st.team.filter(Boolean); if (!t.includes(k)) t = [...(cmp?.sq === cur() ? st.team.filter((x, i) => x && i !== cmp.i) : t.slice(0, 3)), k];
  const worn = x => { const b = buildOf(x); return b.s1 === b.s2 ? String(b.s1) : ''; };
  const free = t.filter(x => x !== lead && C[x].alt && !anch.has(x) && (x === k || !st.role[x]));
  const taken = new Map(t.filter(x => !free.includes(x)).map(x => [worn(x), x]).filter(x => NOSTACK.includes(x[0])));
  let best = null;
  const walk = (i, sum, used, got) => {
    if (i === free.length) { if (!best || sum > best.sum) best = {sum, got}; return; }
    const x = free[i], opts = C[x].alt.filter(r => roleHelps(x, r));
    for (const r of opts) {
      const dup = used.get(r.set), [p, why] = roleGives(x, r, lead, t), usual = (r.set === C[x].sets[0] ? .3 : 0) + (r.set === String((st.builds[x] || fromImport(x))?.s1) ? .5 : 0);
      walk(i + 1, sum + (dup ? 0 : p) + usual, !dup && NOSTACK.includes(r.set) ? new Map([...used, [r.set, x]]) : used, {...got, [x]: {r, why}});
    }
    if (!opts.length) walk(i + 1, sum, used, got);
  };
  walk(0, 0, taken, {});
  const a = best?.got[k]; if (!a) return null;
  if (a.r.id !== 'off') return {r: a.r, lead, why: a.why};
  const held = C[k].alt.filter(r => r.id !== 'off' && roleHelps(k, r)).map(r => [r, taken.get(r.set) || Object.keys(best.got).find(x => x !== k && best.got[x].r.set === r.set)]).find(x => x[1]);
  return {r: a.r, lead, why: held ? `${nm(held[1])} already brings ${S[held[0].set].name}, so ${nm(k)}’s own damage adds more.` : `${nm(k)}’s own damage adds more here than a buff would for ${nm(lead)}.`};
}
const rolesFor = k => (C[k].alt || []).filter(r => roleHelps(k, r) || st.role[k] === r.id);
// The role in use now: the player's choice, else the usual one, or null for the main damage dealer.
function roleNow(k) {
  if (anch.has(k) || !C[k].alt) return null;
  const a = rolesFor(k), own = a.find(r => r.id === st.role[k]); if (own) return own;
  if (mainOf() === k) return null;
  const top = bestRoles(k); if (top) return top.r;
  return a.find(r => r.set === String(st.builds[k]?.s1)) || a.find(r => r.set === C[k].sets[0]) || a[0] || null;
}
function kitFor(k) {
  const c = C[k], r = roleNow(k);
  return conKit(k, r ? {...c, sets: [r.set, ...c.sets.filter(x => x !== r.set)], mains: r.mains, best: r.best || c.best, free: r.free || c.free} : c);
}
// Each role keeps its own build, so gear picked by hand comes back when the role does.
st.kept ||= {};
function swapBuild(k, to) {
  const from = st.role[k] || (anch.has(k) || mainOf() === k ? 'main' : 'usual'); if (from === to) return;
  const m = st.kept[k] ||= {}; if (st.builds[k]) m[from] = st.builds[k]; else delete m[from];
  if (to === 'main') delete st.role[k]; else st.role[k] = to;
  if (to === 'main' && from === 'usual' && !m.main) return; // same gear, now as main damage
  const back = m[to] || (to === 'main' && m.usual);
  if (back) st.builds[k] = structuredClone(back); else if (to === 'main') delete st.builds[k]; else st.builds[k] = recommended(k);
}
function setRole(k, v) {
  if (!v) return;
  if (v === 'main') { swapBuild(k, 'main'); st.main = k; st.lock[st.team.indexOf(k)] = true; sel = 0; }
  else { swapBuild(k, v); sel = st.team.indexOf(k); }
}
const NOSTACK = ['15007', '15002', '15025', '15037', '10007', '15017', '15048', '15042', '15045', '15014'];
function roleNotes(k) {
  const r = roleNow(k); if (!r) return null;
  const t = st.team.filter(Boolean), b = buildOf(k), set = b.s1 === b.s2 ? String(b.s1) : '', rx = reactions(t).map(x => x[0]), warn = [];
  const need = {15048: 'Stellar', 15046: 'conduct', 15042: 'Lunar', 15043: 'Lunar'}[set];
  if (need && !rx.some(x => x.toLowerCase().includes(need.toLowerCase()))) warn.push(`${S[set].name} needs ${need === 'conduct' ? 'Superconduct or Stellar-Conduct' : `a ${need} reaction`}, and this team has none.`);
  if (set === '15045') warn.push('Celestial Gift only works once their Witch’s Homework quest is done.');
  const twin = NOSTACK.includes(set) && t.find(x => x !== k && buildOf(x).s1 === buildOf(x).s2 && String(buildOf(x).s1) === set);
  if (twin) warn.push(`${nm(twin)} also has ${S[set].name}, and the same effect does not add up twice. Give one of them another role.`);
  if (set !== r.set) warn.push(`The gear shown is not made for this role. Aim for 4 pieces of ${S[r.set].name}.`);
  const els = r.els && (r.els[0] === 'swirl' ? 'the element they Swirl' : r.els.length === 7 ? 'every element' : list(r.els));
  const inn = INNATE[nm(k)], kit = inn && r.id !== 'res' ? ` Their kit also lowers enemy ${inn.length === 7 ? '' : list(inn) + ' '}resistance in every role.` : '';
  const top = bestRoles(k), same = top && top.r.id === r.id;
  return {r, warn, off: set !== r.set, top, same, pick: top ? same ? `Best for ${nm(top.lead)}: ${top.why}` : `${JOB[top.r.id]} would help ${nm(top.lead)} more: ${top.why}` : '', text: (r.id === 'off' ? 'Geared for their own damage after you swap out.' : r.id === 'buff' ? 'Geared to raise the team’s damage.' : `Lowers enemy resistance to ${els}.`) + kit};
}
function rolePick(k, i) {
  const a = rolesFor(k), now = roleNow(k), both = INNATE[nm(k)] && !a.some(r => r.id === 'res'), o = a.map(r => [r.id, r.id === 'buff' && both ? 'Buffer, lower resistance' : JOB[r.id]]), lead = mainOf() === k, top = bestRoles(k);
  // Only slot 1 offers main damage, and only while nobody has been picked for it.
  if (!st.main && has(k, 'D') && (lead || !i)) o.unshift(['main', JOB.main]);
  if (o.length === 1 && o[0][0] === 'main' && !lead) o.unshift(['', 'Choose role']);
  if (st.main === k || o.length < 2) return i && !lead && mainOf() ? '<small class="bestr plain">One good support build</small>' : '';
  return `<select class="rolep" data-role="${k}" aria-label="Role of ${esc(nm(k))}">${o.map(([v, n]) => opt(v, top?.r.id === v ? `★ ${n}` : n, now ? now.id : lead ? 'main' : '')).join('')}</select>${top ? now?.id === top.r.id ? `<small class="bestr">★ Best for ${esc(nm(top.lead))}</small>` : `<button class="bestr" data-bestrole="${k}">★ ${JOB[top.r.id]} helps ${esc(nm(top.lead))} more</button>` : ''}`;
}
const offD = k => has(k, 'S') && !anch.has(k);
// Teams that share a character pool with this one. Stygian Hard lets you use the same character in every team.
const reuse = () => { const r = rot(); return !!r?.diff && !r.once; };
const others = () => reuse() ? [] : squads().filter(q => q !== cur()).flatMap(q => q.team.filter(Boolean));
let pushing = Promise.resolve();
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const push = () => { if (fileTs < 0) return; const body = JSON.stringify(st), ts = st.ts; pushing = pushing.then(() => fetch('/api/save', {method: 'POST', headers: {'Content-Type': 'application/json'}, body})).then(r => { if (r.ok) fileTs = ts; else if (r.status === 409) sync(); }).catch(() => {}); };
// When each character joined, by day. Whoever was there before dates were kept counts from their release.
if (!st.got) { st.got = {}; Object.keys(st.own).forEach(k => { if (C[k]) st.got[k] = C[k].rel; }); }
// Your weapons: id -> refinement. Imported gear is added by itself, the rest with +.
if (!st.wp) { st.wp = {}; Object.values(st.imp).forEach(i => { if (W[i.w]) st.wp[i.w] = i.ref || 1; }); }
const save = () => { Object.keys(st.own).forEach(k => st.got[k] ||= Math.floor(Date.now() / 864e5) * 86400); st.ts = Date.now(); keep(); push(); };
// Another browser may have saved since: pick that up when this window gets focus again.
async function sync() {
  await pushing;
  try {
    const d = await (await fetch('/api/save')).json();
    if ((d.ts || 0) > (st.ts || 0)) { localStorage.setItem(KEY, JSON.stringify(d)); location.reload(); }
  } catch {}
}

/* ---------- team logic ---------- */
const RES = {Pyro: 'ATK +25%', Hydro: 'Max HP +25%', Cryo: 'CRIT Rate +15% against frozen or Cryo-affected enemies', Electro: 'extra energy from Electro reactions',
  Anemo: 'faster movement and slightly shorter Skill cooldowns', Geo: 'stronger shields, and more damage while shielded', Dendro: 'Elemental Mastery +50, more after Dendro reactions'};
function resonance(t) {
  if (t.length < 4) return [];
  const n = {}; t.forEach(k => n[C[k].el] = (n[C[k].el] || 0) + 1);
  const r = Object.keys(n).filter(e => n[e] >= 2).map(e => [e, RES[e]]);
  return Object.keys(n).length === 4 ? [['Four elements', 'all resistances +15%']] : r;
}
let rxFor = null, rxNow = null; // the same team is asked about several times in a row
function reactions(t) { return t === rxFor && t.length === rxNow.n ? rxNow.out : (rxNow = {n: t.length, out: findReactions(t)}, rxFor = t, rxNow.out); }
function findReactions(t) {
  const e = new Set(t.map(k => C[k].el)), conv = new Set(t.flatMap(k => C[k].conv)), h = (...x) => x.every(i => e.has(i)), out = [];
  const add = (n, d) => out.push([n, d]);
  if (h('Pyro', 'Hydro')) add('Vaporize', 'multiplies the hit that triggers it');
  if (h('Pyro', 'Cryo')) add('Melt', 'multiplies the hit that triggers it');
  if (h('Hydro', 'Cryo')) add('Freeze', 'locks smaller enemies in place');
  if (h('Hydro', 'Electro')) conv.has('Lunar-Charged') ? add('Lunar-Charged', 'a lightning cloud that can crit') : add('Electro-Charged', 'damage over time that chains between enemies');
  if (h('Pyro', 'Electro')) add('Overloaded', 'explosive area damage');
  if (h('Cryo', 'Electro')) conv.has('Stellar-Conduct') ? add('Stellar-Conduct', 'the upgraded Superconduct used by Snezhnaya teams') : add('Superconduct', 'lowers enemy Physical resistance');
  if (h('Dendro', 'Electro')) add('Quicken', 'adds flat damage to Electro and Dendro hits');
  if (h('Dendro', 'Hydro')) conv.has('Lunar-Bloom') ? add('Lunar-Bloom', 'an upgraded Bloom powered by Moonsign characters') : add('Bloom', 'drops cores that explode');
  if (h('Dendro', 'Hydro', 'Electro') && !conv.has('Lunar-Bloom')) add('Hyperbloom', 'turns Bloom cores into homing shots; the Electro character wants Elemental Mastery');
  if (h('Dendro', 'Pyro')) add('Burning', 'steady Pyro damage over time');
  if (h('Geo', 'Hydro') && conv.has('Lunar-Crystallize')) add('Lunar-Crystallize', 'turns Geo and Hydro into real damage');
  else if (h('Geo') && ['Pyro', 'Hydro', 'Electro', 'Cryo'].some(x => e.has(x))) add('Crystallize', 'drops small elemental shields');
  if (h('Anemo', 'Cryo') && conv.has('Stellar Swirl')) add('Stellar Swirl', 'the upgraded Cryo Swirl used by Snezhnaya teams');
  else if (h('Anemo') && ['Pyro', 'Hydro', 'Electro', 'Cryo'].some(x => e.has(x))) add('Swirl', 'spreads the other element to nearby enemies');
  return out;
}
// Conditions built into specific kits. ok = met, otherwise the text says what is missing.
function rules(t) {
  const out = [], n = e => t.filter(k => C[k].el === e).length, only = (...e) => t.every(k => e.includes(C[k].el));
  const full = t.length === 4, w = x => t.includes(byName[x]), push = (ok, name, yes, no) => (ok || full) && out.push({ok, name, text: ok ? yes : no});
  if (w('Nilou')) push(only('Hydro', 'Dendro') && n('Dendro') > 0, 'Nilou', 'All Hydro and Dendro, so her stronger Bloom cores are active.', 'Her special Bloom cores only work when everyone is Hydro or Dendro.');
  if (w('Chevreuse')) push(only('Pyro', 'Electro') && n('Electro') > 0, 'Chevreuse', 'All Pyro and Electro, so she can lower enemy resistance.', 'Her resistance drop only works when everyone is Pyro or Electro.');
  const lead = carry(t), le = lead && C[lead].el;
  if (w('Escoffier')) push(n('Hydro') + n('Cryo') >= 3 && ['Hydro', 'Cryo'].includes(le), 'Escoffier', 'A Hydro or Cryo carry in a mostly Hydro and Cryo team gets her full resistance drop.', 'She only lowers Hydro and Cryo resistance, and wants a carry of one of those plus three such characters in total.');
  if (w('Skirk')) push(only('Hydro', 'Cryo') && n('Hydro') > 0, 'Skirk', 'All Hydro and Cryo, which her passives are built for.', 'She loses a lot unless the whole team is Hydro and Cryo.');
  if (w('Gorou')) push(n('Geo') >= 3, 'Gorou', 'Three Geo characters unlock all of his buffs.', 'His full buffs need three Geo characters.');
  if (w('Faruzan')) push(t.some(k => C[k].el === 'Anemo' && has(k, 'D')), 'Faruzan', 'She has an Anemo carry to buff.', 'She only buffs Anemo damage, and there is no Anemo carry.');
  if (w('Shenhe')) push(le === 'Cryo', 'Shenhe', 'She has a Cryo carry to buff.', 'She only buffs Cryo damage, and your carry is not Cryo.');
  if (w('Kujou Sara')) push(t.some(k => k !== byName['Kujou Sara'] && C[k].el === 'Electro'), 'Kujou Sara', 'She has an Electro teammate to buff.', 'She is at her best with an Electro damage dealer.');
  if (w('Furina')) push(t.some(k => has(k, 'H')), 'Furina', t.every(k => nm(k) === 'Furina' || !has(k, 'H')) ? 'Her C6 heals the team while she attacks, which can stand in for a healer.' : 'A healer refills the HP she drains, which powers her buff.', 'She drains party HP, so she really wants a healer.');
  if (w('Furina') && lead === byName.Arlecchino) push(false, 'Arlecchino and Furina', '', 'Teammates cannot heal Arlecchino in combat, so Furina’s HP drain hurts her and the buff stays low. Xingqiu, Yelan or Bennett suit her better.');
  if (le === 'Cryo' && nm(lead) !== 'Eula' && !C[lead].conv.length && n('Hydro') && n('Pyro')) push(false, 'Freeze or Melt', '', `Hydro and Pyro together get in each other’s way for ${nm(lead)}. Pick Hydro for Freeze or Pyro for Melt.`);
  if (w('Chasca')) push(new Set(t.map(k => C[k].el).filter(e => ['Pyro', 'Hydro', 'Electro', 'Cryo'].includes(e))).size >= 2, 'Chasca', 'Several elements give her bullets variety.', 'She wants Pyro, Hydro, Electro or Cryo teammates of different elements.');
  if (w('Varka')) push(t.filter(k => ['Pyro', 'Hydro', 'Electro', 'Cryo'].includes(C[k].el)).length > 0, 'Varka', 'He can borrow a second element from a teammate.', 'He needs a Pyro, Hydro, Electro or Cryo teammate for his second element.');
  if (w('Bennett') && ['Eula', 'Razor'].includes(lead && nm(lead)) && st.own[byName.Bennett] && consOf(byName.Bennett) >= 6) push(false, 'Bennett C6', '', `His C6 turns ${nm(lead)}’s Physical hits into Pyro, which ruins their damage.`);
  const moonD = t.filter(k => C[k].flags.includes('moon'));
  if (moonD.length) push(moonD.length >= 2, 'Moonsign', `${list(moonD.map(nm))} together reach Ascendant Gleam, which switches on their stronger effects.`, `${nm(moonD[0])} is stronger with a second Nod-Krai (Moonsign) character.`);
  if (moonD.length) { const c = new Set(moonD.flatMap(k => C[k].conv)); if (c.size) push(reactions(t).some(r => r[0].startsWith('Lunar')), 'Lunar reaction', 'The team can trigger the Lunar reaction they are built around.', `No Lunar reaction here. Add the missing element for ${list([...c])}.`); }
  const star = t.filter(k => C[k].flags.includes('star'));
  if (star.length) push(reactions(t).some(r => r[0].startsWith('Stellar')), 'Stellar reaction', `${list(star.map(nm))} can use a Stellar reaction, their main power source.`, `${list(star.map(nm))} ${star.length > 1 ? 'want' : 'wants'} ${star.some(k => C[k].conv.includes('Stellar-Conduct')) ? 'Cryo with Electro' : 'Anemo with Cryo'} for a Stellar reaction.`);
  const hex = t.filter(k => C[k].flags.includes('hex'));
  if (hex.length >= 2) out.push({ok: true, name: 'Hexerei', text: `${list(hex.map(nm))} are all Hexerei, which unlocks their bonus effects (after their Witch's Homework quests).`});
  return out;
}
// The character the team is played around: a dedicated carry first, then anyone who can fill in.
const carry = t => t.find(k => anch.has(k)) || t.find(k => C[k].roles[0] === 'D' && !st.role[k]) || t.find(k => has(k, 'D') && !st.role[k]);
function pairs(t) {
  const out = [];
  t.forEach((a, i) => t.forEach((b, j) => { if (i < j) { const n = C[a].pals.includes(b) + C[b].pals.includes(a); if (n) out.push([a, b, n]); } }));
  return out;
}
const COMFY = {Neuvillette: 1, Noelle: 1, 'Arataki Itto': 1};
function checks(t) {
  const car = t.filter(canD), pureD = t.filter(isD), sus = t.filter(k => has(k, 'H') || has(k, 'P'));
  const off = t.filter(offD), buf = t.filter(k => has(k, 'B')), p = pairs(t), linked = new Set(p.flatMap(x => [x[0], x[1]]));
  const rs = resonance(t), rl = rules(t), bad = rl.filter(r => !r.ok), rx = reactions(t);
  const lead = carry(t), loose = t.filter(k => !linked.has(k));
  const fits = !!lead && t.length > 1 && !loose.length && p.filter(x => x[0] === lead || x[1] === lead).length >= Math.min(2, t.length - 1);
  return [
    lead && !C[lead].rot.m.length ? [false, 'One clear main damage dealer', `You anchored ${nm(lead)}, whose kit is made for support. It works for fun, but expect less damage.`] :
    [car.length > 0 && pureD.length < 2, 'One clear main damage dealer', pureD.length > 1 ? `${list(pureD.map(nm))} ${pureD.length > 2 ? "all" : "both"} want to stay on the field, so they share time.` : car.length ? `${nm(pureD[0] || car[0])} stays on the field and does the hitting.` : 'Nobody here is built to stay on the field and attack.'],
    [sus.length > 0, 'A healer or shielder', sus.length ? `${list(sus.map(nm))} ${sus.length > 1 ? 'keep' : 'keeps'} the team alive.` : t.some(k => COMFY[nm(k)]) ? 'None, but your carry partly looks after themself.' : 'You will have to dodge a lot.'],
    [off.length > 0, 'Damage while off the field', off.length ? `${list(off.map(nm))} ${off.length > 1 ? 'keep' : 'keeps'} dealing damage after you swap out.` : 'All damage stops when your main character does.'],
    [buf.length > 0, 'Someone boosting damage', buf.length ? `${list(buf.map(nm))} ${buf.length > 1 ? 'raise' : 'raises'} the damage of others.` : 'Nobody is buffing the team.'],
    [rx.length > 0 || rs.some(r => r[0] !== 'Four elements'), 'Elements that work together', rx.length ? `You can trigger ${list(rx.slice(0, 3).map(r => r[0]))}.` : rs.length ? `No reactions, but matching elements give ${rs[0][1]}.` : 'These elements do not react with each other.'],
    [fits, 'Teammates suit the carry', t.length < 2 ? 'Add teammates to see how they pair up.' : fits ? `Most of the team is commonly paired with ${nm(lead)}.` : loose.length ? `${list(loose.map(nm))} ${loose.length > 1 ? 'are not usual partners' : 'is not a usual partner'} for this group.` : lead ? `Few of these characters are usually paired with ${nm(lead)}.` : 'There is no carry to build around.'],
    [!bad.length, 'Special conditions met', bad.length ? bad.map(r => `${r.name}: ${r.text}`).join(' ') : 'No kit in this team is missing something it needs.'],
  ];
}
function score(t, base, side) {
  let s = 0; const pureD = t.filter(isD).length;
  if (t.some(canD)) s += 30;
  s -= Math.max(0, pureD - 1) * 22;
  const sus = t.filter(k => has(k, 'H') || has(k, 'P')).length; s += sus ? 18 : 0; s -= Math.max(0, sus - 2) * 6;
  s += Math.min(2, t.filter(offD).length) * 7 + Math.min(2, t.filter(k => has(k, 'B')).length) * 7;
  // Links to the player's own picks and to the carry matter most; links among fillers barely count.
  const lead = carry(t);
  // An anchored carry built around a Lunar or Stellar reaction needs a team that triggers it.
  if (anch.has(lead) && C[lead].conv.length && t.length === 4 && !reactions(t).some(r => C[lead].conv.includes(r[0]))) s -= 40;
  // With a main damage dealer anchored, do not add a second one unless the player picked them.
  // The planner is just as strict, except for main damage dealers who are usual partners.
  const duo = k => C[lead].pals.includes(k) || C[k].pals.includes(lead);
  if (anch.has(lead)) s -= 50 * t.filter(k => k !== lead && isD(k) && !base.includes(k)).length;
  else if (side && lead) s -= 40 * t.filter(k => k !== lead && isD(k) && !base.includes(k) && !duo(k)).length;
  // Stray Hydro brings Freeze and Electro-Charged, which compete with a Stellar-Conduct carry.
  if (lead && (anch.has(lead) || side) && C[lead].conv.includes('Stellar-Conduct')) s -= 20 * t.filter(k => C[k].el === 'Hydro' && !C[lead].pals.includes(k) && !C[k].pals.includes(lead)).length;
  s += pairs(t).reduce((a, [x, y, n]) => a + (n > 1 ? 1.4 : 1) * (2 + (base.includes(x) || base.includes(y) ? 9 : 0) + (x === lead || y === lead ? 6 : 0)), 0);
  s += resonance(t).filter(r => r[0] !== 'Four elements').length * 4 + (reactions(t).length ? 6 : 0);
  // Moonsign and Lunar bonuses are only worth points when the main damage dealer uses them.
  const idle = lead && !C[lead].flags.includes('moon');
  s += rules(t).reduce((a, r) => a + (r.ok ? idle && ['Moonsign', 'Lunar reaction'].includes(r.name) ? 0 : 7 : -14), 0) + conScore(t, lead);
  return side ? s + sideFit(t, side).pts : s;
}
const clash = (t, k) => t.includes(k) || (nm(k).startsWith('Traveler') && t.some(x => nm(x).startsWith('Traveler')));
// Free to play: 4 stars plus the two 5 stars the game gives everyone. Characters the player locked in always stay.
const freeChar = k => C[k].r === 4 || nm(k) === 'Aloy' || nm(k).startsWith('Traveler');
const f2p = () => st.tier === 'f2p';
const pool = () => Object.keys(C).filter(k => (!st.ownedOnly || st.own[k]) && (!f2p() || freeChar(k)));
const bonus = k => (st.fav[k] ? 18 : 0) + (st.own[k] ? 3 : 0) + (!f2p() && C[k].r === 5 ? 3 : 0);
function complete(base, width = 40, side = rot()?.sides[st.ti], ban = others(), known = new Map()) {
  const rate = u => { const id = u.join(); let v = known.get(id); if (v === undefined) known.set(id, v = score(u, base, side)); return v; };
  const trav = ban.some(x => nm(x).startsWith('Traveler'));
  let beam = [[base, 0, score(base, base, side)]]; const p = pool().filter(k => !ban.includes(k) && !(trav && nm(k).startsWith('Traveler')));
  for (let n = base.length; n < 4; n++) {
    const seen = new Map();
    for (const [t, b] of beam) for (const k of p) {
      if (clash(t, k)) continue;
      const u = [...t, k], id = [...u].sort().join();
      if (!seen.has(id)) seen.set(id, [u, b + bonus(k), rate(u) + b + bonus(k)]);
    }
    beam = [...seen.values()].sort((a, b) => b[2] - a[2]).slice(0, width);
    if (!beam.length) return [];
  }
  return beam;
}
function suggest(base) {
  // Judge each candidate by the best full team it leads to, so early picks are not short-sighted.
  const best = new Map();
  complete(base, 60).forEach(([t], i) => t.slice(base.length).forEach(k => { if (!best.has(k)) best.set(k, i); }));
  return [...best.keys()].slice(0, 5);
}
function reason(k, t) {
  const p = t.filter(x => C[x].pals.includes(k) || C[k].pals.includes(x)), d = t.some(canD), s = t.some(x => has(x, 'H') || has(x, 'P'));
  const bits = [];
  if (p.length) bits.push('works with ' + list(p.slice(0, 2).map(nm)));
  if (!d && has(k, 'D')) bits.push('gives you a main damage dealer');
  else if (!s && has(k, 'H')) bits.push('adds healing'); else if (!s && has(k, 'P')) bits.push('adds a shield');
  else bits.push({D: 'can take over as main damage', S: 'keeps hitting after you swap out', B: 'raises the team’s damage', H: 'adds extra healing', P: 'adds a shield'}[C[k].roles[0]]);
  const u = [...t, k], lead = carry(u), rx = reactions(u).map(x => x[0]), top = conOn(k).filter(e => e[2] >= 5 && (e[1] === 'team' ? conFits(k, e[3], u, lead, rx) : e[1] === 'self' && lead === k)).sort((a, b) => b[2] - a[2])[0];
  if (top) bits.push(`your C${top[0]} helps: ${top[4]}`);
  const r = bits.join(', '); return r[0].toUpperCase() + r.slice(1);
}

/* ---------- endgame ---------- */
const TZ = {America: -5, Europe: 1, Asia: 8, 'TW, HK, MO': 8, China: 8};
const srvOf = uid => ({6: 'America', 7: 'Europe', 8: 'Asia', 9: 'TW, HK, MO'})[String(uid).slice(-9)[0]] || 'China';
const guessSrv = () => st.uid ? srvOf(st.uid) : (h => h <= -3 ? 'America' : h < 5 ? 'Europe' : 'Asia')(-new Date().getTimezoneOffset() / 60);
const srv = () => st.srv || guessSrv();
const stamp = s => Date.parse(s.replace(' ', 'T') + 'Z') - TZ[srv()] * 36e5;
function rots(mode = st.mode) {
  // Stygian: the same rotation, seen in the difficulty the player picked.
  const diff = st.diff === 'hard' ? 'hard' : 'menace', view = r => r.modes?.[diff] ? (r.view ||= {})[diff] ||= {...r, ...r.modes[diff], diff} : r;
  const now = Date.now(), a = (EG?.[mode] || []).filter(r => stamp(r.end) > now).map(view);
  const on = a.find(r => stamp(r.begin) <= now), next = a.find(r => stamp(r.begin) > now);
  return {now: on, next};
}
function rot() { if (st.mode === 'free') return null; const r = rots(); return (st.which[st.mode] === 'next' && r.next) || r.now || r.next || null; }
function rxOk(r, t) {
  const e = new Set(t.map(k => C[k].el)), names = reactions(t).map(x => x[0]);
  if (r === 'Pyro Swirl' || r === 'Electro Swirl') return e.has('Anemo') && e.has(r.split(' ')[0]);
  if (r === 'Stellar' || r === 'Lunar') return names.some(n => n.startsWith(r));
  return names.some(n => n === r || (r === 'Swirl' && n === 'Stellar Swirl'));
}
// Short fight notes, by enemy portrait. r: reactions or hits that work. t: the trick. x: what to avoid.
// Written from the game's own boss text. web: taken from player guides instead, because the game text says nothing;
// those also carry n (what a good team brings), since the game gives no tips for them.
const BOSS = {
Narcissusborn_Normal_01: {r: 'Any reaction on the small Tulpas, or Freeze', t: 'Kill or Freeze the Half-Tulpas before it absorbs them. When it shields, break the shield fast.', x: 'Leaving the shield up knocks out your active character.'},
LavaTitan: {r: 'Lots of Pyro hits', t: 'Pyro hits crack it into a second form with much lower resistance. Keep going and it freezes in place and takes huge damage.', x: 'Hydro and Cryo hits undo your progress.'},
DragonCollar: {r: 'Cryo hits', t: 'It spins with very high resistance. Cryo hits slow it until it stops, then its resistance drops a lot: burst then.'},
TheAbyss_Dendrite: {r: 'Many fast elemental hits, Nightsoul damage is best', t: 'Break its ward quickly. It then takes big damage and stays stunned for a long time.', x: 'If the ward is still up when the timer ends, your active character is knocked out.'},
Tortoise_Electric: {r: 'Any reaction that removes Electro', t: 'Too many hits raise a thorn ward that reflects damage. Remove it with reactions, and use a few big hits.', x: 'Fast multi-hit attacks.'},
Tenoyollotzin: {r: 'Lunar-Charged or Electro-Charged', t: 'Watch which hat it hides in. Hit that hat with these reactions to stop the shuffle, then break it to weaken the boss.'},
Gargoyle_Fafnir: {r: 'Two or more damage elements', t: 'It gains resistance to the element that hurt it most, so switch elements. Steady damage keeps it on the ground. If you are too slow, it flies.', x: 'Shooting its cores no longer stuns it here.'},
HermitCrab_Mature_Elite: {r: 'Lunar-Bloom, Bloom, Hyperbloom or Burgeon', t: 'Hit the Stoneborne Seeds with these reactions to turn them against it. When it leaps up to charge, converted seeds break its ward and stun it.', x: 'Pyro makes the seeds explode on you.'},
Oprichnik_Male_Strong_LanceArquebus_Rodya: {r: 'Lunar-Charged or Electro-Charged', t: 'Break its three-layer shield while it charges. That cancels the attack and drops its Electro resistance: burst then.'},
HerraFrost: {r: 'Lunar reactions, or many fast hits', t: 'Many hits end its dark, high-resistance state. If most were Lunar damage, it gains no immunity afterward.', x: 'If one element did most of the hits, it becomes immune to that element.'},
WildHunt_Male_Sigurd: {r: 'Lunar team with Ascendant Gleam (2 Moonsign characters)', t: 'Empty its HP to stun it briefly. Damage during the stun cuts its max HP, so save your bursts for it.', x: 'Kill the exiles it calls, or it heals.'},
Fatuus_Escadron_Ice: {r: 'Bond of Life damage dealers, or a shielder', t: 'It shields before Hunt Down. Break that shield and it takes huge damage.', x: 'Hunt Down heals it if it hits you.'},
Fatuus_Escadron_Wind: {r: 'Bond of Life damage dealers, or a shielder', t: 'She shields before Hunt Down. Break that shield and she takes huge damage.', x: 'Hunt Down heals her if it hits you.'},
Invoker_Archdeacon: {r: 'Cryo, then Hydro, then Dendro', t: 'It raises an Electro, a Pyro, then a Hydro ward. Break each with a reaction. Breaking all three stuns it.'},
Natsaurus_Shamansaurus_Normal: {r: 'Pyro reactions such as Melt', t: 'When it flies up to charge, break its Cryo ward with reactions. That knocks it to the ground with big damage. Pull the vortex onto it to help.', x: 'If the ward stays up, your active character is knocked out. Melee struggles.'},
MachinaIustitia_Gravitas: {r: 'Plunging attacks', t: 'Jumping high boosts your ATK, so plunge again and again. Each plunge also weakens its ground shockwaves.', x: 'The ground shockwaves cannot be dodged.'},
Lloigor_Primo: {r: 'Lunar reactions', t: 'Break its shield with Lunar damage to stun it. When it charges, kill the Fishers it calls: that breaks the shield and stops the charge.'},
HermitCrab_Primo: {r: 'Hydro reactions such as Vaporize', t: 'Its resistance is very high while its horns glow. Hit the horns with Hydro when they dip to the ground, or kill the small crabs so they crash into it. Broken horns mean huge damage.', x: 'Pyro damage dealers.', low: {r: 'Hydro reactions such as Vaporize', t: 'Its glowing horns make it tougher and its attacks stronger. When the horns dip to the ground, hit them with Hydro until they break. They stay broken for a while: burst then.', x: 'Pyro damage dealers.'}},
Mandragora_Elite: {r: 'Pyro or Electro hits, plus something that groups enemies', t: 'Pyro or Electro makes it split into spores. Gather and kill the spores, and it comes back brittle with very low resistance: burst then.'},
Gastrobot_01: {r: 'Lunar-Charged or Electro-Charged', t: 'Attack the stamping devices, not the boss. They crash into it and break its ward, which stuns it and drops its Electro resistance.'},
Magbeast_Gecko: {r: 'Geo hits, plus a healer', t: 'When it leaps up high, break the Moonstone Anchor it leaves behind with Geo. That stops its big attack and deals huge damage.', x: 'The cocoon weakens you. Heal to full HP to break it and remove its extra Geo resistance.', low: {}},
Magbeast_Steppenwolf_02: {r: 'Pyro Swirl or Electro Swirl', t: 'It cannot be hurt while the wolf spirit is out. Swirl Pyro or Electro on the spirit to break its ward. The boss is then stunned: burst then.', x: 'Nothing else breaks the ward.', low: {t: 'It takes much less damage while the wolf spirit is out. Swirl Pyro or Electro on the spirit to break its ward. The boss is then stunned: burst then.'}},
Watcher_Primo_01: {r: 'Two different elements from Pyro, Hydro, Electro and Cryo', t: 'It records the first element to hit it 5 times, twice. Use a different element each time. Then it flies up with two stars: break both to stop its attack.', x: 'Recording the same element twice makes the stars harder to break.'},
Monitor_02: {r: 'Superconduct or Stellar-Conduct', t: 'These break its force shield fast, which stuns it. Destroying the detection devices damages the shield too.', x: 'Hydro and melee characters struggle.'},
DragonClaw: {r: 'Natlan (Nightsoul) characters', t: 'Stay in Nightsoul state to break its shield. When it charges its cannon, climb the Phlogiston and destroy the devices to stun it.'},
Chimera_Manticore: {r: 'Stellar-Conduct or Stellar Swirl', t: 'Break its Electro ward with reactions. When it flies in circles and pulls in Anemo orbs, destroy the orbs or use a Stellar reaction. Either one stuns it and drops its Cryo and Anemo resistance.'},
Karzelek_Tsereteli_01: {r: 'Stellar-Conduct or Stellar Swirl', t: 'Use a Stellar reaction while it is sculpting. The statue then blows up on it and lowers its resistance, Anemo most, up to 3 times.', x: 'Finished sculptures keep throwing snowballs.'},
Snegurochka_Contessa_02: {r: 'Stellar reactions, or Pyro on the ice', t: 'At low HP it hides in an ice coffin, twice. Break the ice quickly: it takes big damage and is weakened, so burst then.', x: 'If the coffin survives, it heals.', low: {r: 'Stellar reactions with Electro or Anemo, or Pyro on the ice', t: 'At low HP it hides in an ice coffin, only once. Break the ice quickly: it takes extra damage and is weakened, so burst then.'}},
Volkodlak_Whale: {r: 'Stellar reactions with Electro, such as Stellar-Conduct', t: 'Hit it with Electro while it drinks to slow its Courage. Once it powers up, keep using Electro to drain Courage: at zero it takes huge damage.', x: 'While powered up, it strongly resists everything except Electro.', low: {t: 'Hit it with Electro while it drinks to slow its Courage. Once it powers up, keep using Electro to drain Courage until it calms down, then burst.', x: 'While powered up, it strongly resists everything.'}},
Chimera_Starlutra: {r: 'Stellar-Conduct or Stellar Swirl, with many Cryo hits', t: 'It starts in its shell with very high resistance. Fast Cryo hits enrage it. Use a Stellar reaction during its spin to stop it early. While enraged its resistance is low: burst then.', x: 'Slow, single big hits.', low: {r: 'Many fast hits, plus a Stellar reaction', t: 'It starts in its shell with high resistance. Fast hits enrage it. The second time, it spins: use a Stellar reaction to stop the spin early. While enraged its shell is down: burst then.'}},
Zharptitsa_02: {web: 1, n: {rx: ['Stellar'], el: [], also: []}, a: ['Pyro'], r: 'Stellar-Conduct or Stellar Swirl', t: 'It surrounds itself with shield layers. Stellar reactions break them fastest. Break them all and it is stunned with much lower resistance: burst then.', x: 'It resists Pyro. If shields are left, its big Pyro blast can knock out a character.'},
Volkodlak_Greyhound_Furiosa: {web: 1, n: {rx: ['Stellar'], el: [], also: []}, r: 'Stellar-Conduct or Stellar Swirl', t: 'During her arrow rain she resists everything while two roots stand. Destroy a root with any element to stun her. A Stellar reaction while she charges three shots breaks her bow.'},
Drake_Primo_Rock: {web: 1, n: {rx: [], el: [], also: ['shield']}, r: 'A Geo shield, or a shield matching its glow color', t: 'Before its big shower attack, put up a shield and take the hit. The damage bounces back and hurts it a lot.', x: 'It resists the element it glows with. The shower is very hard to dodge.'},
Natsaurus_Hookwalker_Primo: {web: 1, n: {rx: [], el: ['Pyro'], also: []}, a: ['Dendro'], r: 'Pyro on the fruit', t: 'It lays out three fruits to eat. Set them on fire with Pyro first. If it swallows all three burning, it is stunned.', x: 'It strongly resists Dendro.'},
Fatuimecha_AMP: {web: 1, n: {rx: [], el: ['Pyro'], also: []}, r: 'Steady Pyro hits', t: 'Pyro hits fill its bar. It then raises a Cryo shield and charges. Break the shield with Pyro to stun it and take off a chunk of HP.'},
Leshy_Mature_Disaster: {web: 1, n: {rx: ['Stellar'], el: ['Geo'], also: []}, r: 'Geo hits, Overloaded or Stellar reactions', t: 'It roots itself behind a Geo shield. Break the shield before it finishes, about 18 seconds, and it is stunned for about 10 seconds.'},
};
// These three share one fight, so they share one note and one card.
BOSS.Volkodlak_Arctichare_02 = BOSS.Volkodlak_Sheepdog_02 = BOSS.Volkodlak_Beaver_02 = {web: 1, n: {rx: ['Stellar'], el: [], also: []}, r: 'Stellar reactions', t: 'Trigger a Stellar reaction while one of them is attacking. The Striker falls over, the Guard stumbles at the end of its combo, and the Channel Contact’s cannon shoots itself.', x: 'These tips come from the normal versions. The tougher Abyss ones may act a little differently.'};
/* Short boss notes: who is good, which reactions, the trick. */
// low: what is different on Stygian Hard and Menacing. The main note is written from the top difficulty, so without low
// (or a player-guide note) those two modes fall back to the game's own text for that mode.
const noteOf = f => { const b = BOSS[f.icon.replace('UI_MonsterIcon_', '')]; return !b || !f.low || b.web ? b : b.low && {...b, ...b.low}; };
// A boss too new to have a note: keep only the sentences about stuns, wards and resistance.
function autoTrick(f) {
  const all = (f.mech || []).flatMap(m => m.d.split(/(?<=\.)\s+/)).filter(x => x.length < 230);
  const hit = all.map((x, i) => [/paraly|stun|incapacit|weakened|interrupt/i.test(x) * 3 + /RES.*(reduc|decreas|lower)|(reduc|decreas|lower).*RES/i.test(x) * 2 + /ward|shield/i.test(x), i, x]).filter(x => x[0] > 1);
  return hit.sort((a, b) => b[0] - a[0]).slice(0, 2).sort((a, b) => a[1] - b[1]).map(x => x[2]).join(' ');
}
function goodFor(n, bad) {
  const rx = r => r === 'Stellar' || r === 'Lunar' ? k => C[k].conv.some(c => c.startsWith(r)) : / Swirl$/.test(r) && r !== 'Stellar Swirl' ? k => C[k].el === 'Anemo' || C[k].el === r.split(' ')[0] : k => C[k].conv.includes(r);
  const can = {heal: k => has(k, 'H'), shield: k => has(k, 'P'), ns: k => C[k].flags.includes('ns'), bond: k => ['Arlecchino', 'Clorinde'].includes(nm(k)), plunge: k => ['Xiao', 'Gaming', 'Varesa', 'Diluc'].includes(nm(k))};
  const pts = k => (n.rx.some(r => rx(r)(k)) ? 4 : 0) + (n.el.includes(C[k].el) ? 3 : 0) + n.also.filter(a => can[a]?.(k)).length * 3;
  const pool = Object.keys(C).filter(k => !bad.includes(C[k].el) && pts(k) > 0), mine = pool.filter(k => st.own[k]);
  const v = k => pts(k) + (C[k].roles[0] === 'D' ? 1 : 0) + (st.fav[k] ? .5 : 0) + C[k].r / 10;
  const ks = (mine.length ? mine : pool).sort((a, b) => v(b) - v(a) || C[b].rel - C[a].rel).filter((k, i, a) => !nm(k).startsWith('Traveler') || a.findIndex(x => nm(x).startsWith('Traveler')) === i);
  // Swirl needs both sides: Anemo characters and the element they spread.
  const an = k => C[k].el === 'Anemo', both = n.rx.some(r => /^(Pyro|Electro) Swirl$/.test(r));
  return {ks: both ? [...ks.filter(an).slice(0, 3), ...ks.filter(k => !an(k)).slice(0, 3)] : ks.slice(0, 5), mine: mine.length > 0};
}
// No tip for a boss: go by the floor bonus, or else the best damage dealers.
function noTip(need) {
  const g = goodFor(need, []); if (g.ks.length) return {...g, label: 'Good with the floor bonus'};
  const all = Object.keys(C).filter(k => C[k].roles[0] === 'D'), mine = all.filter(k => st.own[k]), v = k => (st.fav[k] ? 10 : 0) + C[k].r;
  return {ks: (mine.length ? mine : all).sort((a, b) => v(b) - v(a) || C[b].rel - C[a].rel).slice(0, 5), label: mine.length ? 'Your damage dealers' : 'Damage dealers'};
}
// One card per boss, in chamber order. Every enemy is named, even when there is no tip for it.
function foeCards(foes, bonus = {rx: [], el: [], also: []}) {
  const cards = [];
  for (const f of foes) {
    const tip = noteOf(f) || (f.mech?.length ? f : null), room = cards.filter(c => f.chamber && c.f.chamber === f.chamber), same = room.find(c => c.tip === tip);
    if (same) same.names.push(f); else cards.push({f, tip, names: [f], extra: []});
  }
  for (const c of cards.filter(c => !c.tip)) { const boss = cards.find(o => o.tip && c.f.chamber && o.f.chamber === c.f.chamber); if (boss) { boss.extra.push(...c.names); c.gone = true; } }
  const short = (f, many) => many ? f.name.replace(/^.*: /, '') : f.name;
  return `<div class="bosses">${cards.filter(c => !c.gone).map(({f, tip, names, extra}) => {
    const b = noteOf(f) || {}, need = b.n || f.need || {rx: [], el: [], also: []}, g = tip ? goodFor(need, b.a || f.avoid?.el || []) : noTip(bonus);
    const r = b.r || (f.good || []).join(', '), t = b.t || autoTrick(f), x = b.x || (b.t ? '' : (f.bad || []).join(', '));
    return `<article class="boss"><h3>${names.map(n => `<img src="/img/${esc(n.icon)}.png" alt="" onerror="this.remove()">`).join('')}<span>${esc(list(names.map(n => short(n, names.length > 1))))}${f.chamber ? ` <small class="mute">12-${f.chamber}</small>` : ''}</span></h3><dl>
      ${g.ks.length ? `<dt>${g.label || (g.mine ? 'Good from yours' : 'Good characters')}</dt><dd class="who">${g.ks.map(k => `<span style="--el:var(--${C[k].el})"><img src="${icon(k)}" alt="">${esc(nm(k))}</span>`).join('')}</dd>` : ''}
      ${r ? `<dt>What works</dt><dd>${esc(r)}</dd>` : ''}${t ? `<dt>Trick</dt><dd>${esc(t)}</dd>` : ''}${x ? `<dt>Careful</dt><dd>${esc(x)}</dd>` : ''}${extra.length ? `<dt>Also here</dt><dd>${esc(list(extra.map(n => n.name)))}</dd>` : ''}</dl>${b.web ? '<p class="mute small">From player guides, not the game’s own tips.</p>' : ''}</article>`; }).join('')}</div>`;
}
const ALSO = {heal: ['a healer', (t) => t.some(k => has(k, 'H'))], shield: ['a shielder', t => t.some(k => has(k, 'P'))], ns: ['a Natlan (Nightsoul) carry', (t, l) => l && C[l].flags.includes('ns')],
  bond: ['a Bond of Life carry', (t, l) => l && ['Arlecchino', 'Clorinde'].includes(nm(l))], plunge: ['a plunging carry', (t, l) => l && ['Xiao', 'Gaming', 'Varesa', 'Diluc'].includes(nm(l))]};
const rxName = r => r === 'Stellar' || r === 'Lunar' ? `a ${r} reaction` : r;
function needFit(t, n, bad, who, w) {
  const lead = carry(t), le = lead && C[lead].el, out = []; let pts = 0;
  if (n.rx.length) { const ok = n.rx.some(r => rxOk(r, t)); pts += ok ? 24 * w : 0; out.push([ok, `${who} favors ${n.rx.map(rxName).join(' or ')}`, ok ? 'This team can trigger it.' : 'This team cannot trigger it.']); }
  if (n.el.length) {
    const main = n.el.includes(le), any = t.filter(k => n.el.includes(C[k].el)); pts += (main ? 18 : 0) * w + Math.min(2, any.length) * 5 * w;
    out.push([main || any.length > 1, `${who} favors ${n.el.join(' or ')}`, main ? `${nm(lead)} is ${le}.` : any.length ? `${list(any.map(nm))} ${any.length > 1 ? 'bring' : 'brings'} it, though your carry does not.` : 'Nobody here brings it.']);
  }
  for (const a of n.also) { const ok = !!ALSO[a][1](t, lead); pts += ok ? 9 * w : 0; out.push([ok, `${who} favors ${ALSO[a][0]}`, ok ? 'You have one.' : 'Nobody here fits.']); }
  if (bad?.el.length) { const m = bad.el.includes(le), b = t.filter(k => bad.el.includes(C[k].el) && has(k, 'S')); pts -= (m ? 40 : b.length * 7) * w; if (m || b.length) out.push([false, `${who} resists ${bad.el.join(' and ')}`, `${m ? nm(lead) : list(b.map(nm))} will hit for less.`]); }
  return {pts, out};
}
function sideFit(t, side) {
  const a = needFit(t, side.need, side.avoid, side.buff ? 'The floor bonus' : side.title, 1); let pts = a.pts; const out = a.out;
  if (side.buff) for (const f of side.foes) if (f.need) { const x = needFit(t, f.need, f.avoid, f.name, .5); pts += x.pts; out.push(...x.out); }
  return {pts, out};
}
// Try handing out characters in every team order and keep the best overall split. Nobody is used twice, except where the mode allows it.
function planAll() {
  const sq = squads(), r = rot(); if (!r) return 'No rotation data yet.';
  const keep = sq.map(q => q.team.map((k, i) => k && q.lock[i] ? k : null)), base = keep.map(x => x.filter(Boolean)), memo = {}, known = sq.map(() => new Map());
  let best = null; const free = reuse();
  const walk = (left, done, total) => {
    if (!left.length) { if (!best || total > best.total) best = {total, done}; return; }
    for (const i of left) {
      const ban = free ? [] : [...base.filter((_, j) => j !== i && !done[j]).flat(), ...Object.values(done).flat()], id = i + '|' + [...ban].sort().join();
      const hit = memo[id] ||= (base[i].length === 4 ? [[base[i], 0, score(base[i], base[i], r.sides[i])]] : complete(base[i], 16, r.sides[i], ban, known[i]))[0] || 'none';
      if (hit !== 'none') walk(left.filter(j => j !== i), {...done, [i]: hit[0]}, total + hit[2]);
    }
  };
  walk(sq.map((_, i) => i), {}, 0);
  if (!best) return `You need at least ${free ? 4 : sq.length * 4} different characters for this. Mark more as owned, untick “Only suggest characters I own”, or switch to Premium.`;
  sq.forEach((q, i) => { const add = best.done[i].slice(base[i].length); q.team = keep[i].map(k => k || add.shift()); });
  return '';
}
const left = ms => { const s = Math.max(0, Math.floor(ms / 1000)), p = n => String(n).padStart(2, '0'); return `${Math.floor(s / 86400)}d ${p(Math.floor(s / 3600) % 24)}h ${p(Math.floor(s / 60) % 60)}m ${p(s % 60)}s`; };
const day = ms => new Date(ms).toLocaleString([], {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
async function loadEndgame() {
  try { const r = await fetch('/api/endgame'); if (!r.ok) throw 0; EG = await r.json(); egErr = EG.error ? 'Could not load the current rotations. Check your connection; the app will try again.' : ''; }
  catch { egErr = 'Could not load the current rotations. Check that the server window is still open.'; }
  for (const k of Object.keys(st.sq)) if (k.endsWith(':none')) delete st.sq[k];
  draw();
}
// Top bar: small pictures, and days left (hours on the last day, minutes in the last hour).
const MICON = Object.fromEntries(Object.entries({
  free: '<rect x="3" y="3" width="7.500" height="7.500" rx="1.500"/><rect x="13.500" y="3" width="7.500" height="7.500" rx="1.500"/><rect x="3" y="13.500" width="7.500" height="7.500" rx="1.500"/><path d="M17.250 13.500v7.500M13.500 17.250H21"/>',
  abyss: '<path d="M12 12c0-1.300 2-1.300 2 .400 0 2.200-4.600 2.300-4.600-.700 0-4 7.800-4.200 7.800.800 0 5.800-10.800 5.800-10.800-.700C6.400 4.200 21 3.600 21 12.300 21 17.500 17 21 12 21"/>',
  stygian: '<path d="M4 3.500 16.500 16M20 3.500 7.500 16M4 3.500v3L14.500 18M20 3.500v3L9.500 18M13 19.500l5-5M11 19.500l-5-5M16.500 17.500 20 21M7.500 17.500 4 21"/>',
}).map(([k, v]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${v}</svg>`]));
const brief = ms => { const m = Math.max(0, ms) / 6e4, [n, w] = m >= 1440 ? [m / 1440, 'day'] : m >= 60 ? [m / 60, 'hour'] : [m, 'minute'], k = Math.floor(n); return `${k} ${w}${k === 1 ? '' : 's'} left`; };
setInterval(() => {
  let ended = false;
  document.querySelectorAll('[data-until]').forEach(e => { const ms = e.dataset.until - Date.now(); if (ms <= 0) ended = true; e.textContent = e.dataset.brief ? brief(ms) : left(ms); });
  if (ended) { st.which = {}; st.ti = 0; sel = 0; draw(); loadEndgame(); }
}, 1000);
setInterval(loadEndgame, 3 * 36e5);

/* ---------- builds ---------- */
const crit = c => c.mains[2].includes('C');
function wants(c) {
  const w = {}, add = (s, n) => w[s] = Math.max(w[s] || 0, n);
  c.mains[0].forEach((s, i) => add(s, i ? 3 : 4)); c.mains[1].concat(c.mains[2]).forEach(s => 'AHDM'.includes(s) && add(s, 3));
  if (crit(c)) { add('CR', 4.5); add('CD', 4.5); }
  if (c.roles[0] !== 'D' && c.er >= 160) { add('E', 6.5); if (crit(c)) w.CR = w.CD = 2.5; } else if (c.er >= 160) add('E', 4.5); else if (c.er >= 140) add('E', 2.5);
  if (c.mains[1].includes('F')) add('F', 5);
  return w;
}
function weaponFit(c, w) {
  let s = w.sub ? (wants(c)[PROP[w.sub[0]]] || 0) * 2 : 0;
  const p = w.p[0] || '', f = x => c.flags.includes(x);
  const atk = c.mains[0].includes('A') || c.mains[1].includes('A'); s += (w.atk - 510) / (atk ? 45 : 110);
  s += (w.r - 3) * 1.2;
  if (c.roles[0] !== 'D' && /party member/i.test(p)) s += 1.5;
  if (c.er >= 160 && /regenerat\w* [\d.]+ Energy|Elemental Particles|end its own CD/i.test(p)) s += 2;
  if (/Nightsoul/.test(p) && !f('ns')) s -= 3;
  if (/Lunar/.test(p)) s += f('moon') ? 2 : -3;
  if (/Stellar/.test(p)) s += f('star') ? 2 : -3;
  if (/Hexerei/.test(p)) s += f('hex') ? 1 : -2;
  if (/Bond of Life/.test(p) && !['Arlecchino', 'Clorinde'].includes(c.name)) s -= 3;
  ELS.forEach(e => { if (e !== c.el && new RegExp(e + ' DMG').test(p) && !new RegExp(c.el + ' DMG|All Elemental').test(p)) s -= 1.5; });
  return s;
}
const weaponsFor = k => Object.entries(W).filter(([, w]) => w.wt === C[k].wt).map(([id, w]) => [id, w, weaponFit(kitFor(k), w)]).sort((a, b) => b[2] - a[2]);
/* ---------- your own weapons, ranked ---------- */
// Characters without a weapon made for them. Their first button says Best instead of Signature.
const NOSIG = ['Jean', 'Diluc', 'Klee', 'Qiqi', 'Mona', 'Keqing', 'Albedo', 'Aloy'];
const hasSig = k => C[k].r === 5 && !C[k].new && !NOSIG.includes(nm(k)) && (!nm(k).startsWith('Traveler') || W[C[k].best].name === 'Exaiphanes Blade');
// Who really gains from using Skill twice. For others the short cooldown makes it a small bonus.
const TWICE = {Xingqiu: .34, Diona: .24, Sucrose: .22, Yelan: .2, Chongyun: .2, 'Kujou Sara': .12, Gorou: .1, Barbara: .12, Qiqi: .12, Sayu: .1, Fischl: .08, Layla: .15, Noelle: .12};
// A rough estimate, not a damage calculator: weapon stats plus how much of the effect this character can really use in this team.
function gauge(k, id, ref) {
  const c = kitFor(k), w = W[id], p = w.p[ref - 1] || w.p[0] || '', D = isD(k) || !!(st.team.includes(k) && mainOf() === k), t = st.team.filter(Boolean), els = new Set([c.el, ...t.map(x => C[x].el)]);
  const from = c.mains[0].find(s => s !== 'E') || c.mains[1].find(s => 'AHDM'.includes(s)) || 'A', cr = crit(c), acts = c.rot.m.join(' '), hitsN = /\bA[~\d]|N\d|\{N\}/.test(acts), hitsC = /\bC[~\d]?|charged/i.test(acts), team = r => t.some(x => x !== k && has(x, r)), lead = mainOf();
  const g = {A: 0, H: 0, D: 0, M: 0, CR: 0, CD: 0, E: 0, F: 0, dmg: 0}, why = []; let help = 0, best = [0, ''];
  if (w.sub) g[PROP[w.sub[0]]] += w.sub[1];
  const note = (v, s) => { if (v > best[0]) best = [v, s]; };
  if (w.name === 'The Widsith') { if (D) { g.A += .2; g.dmg += .1; note(.3, 'a strong random buff each time they come in'); } }
  else for (const s of p.split(/(?<=\.)\s+(?=[A-Z])/)) {
    if (/decreases? DMG|^Otherwise/.test(s) && !/increases/i.test(s)) continue;
    let u = D ? .85 : .7;
    const on = /affected by ([\w, ]+?)(?: by|\.|,? (?:increas|DMG))/.exec(s);
    if (on) u *= ELS.some(e => on[1].includes(e) && els.has(e)) ? 1 : 0;
    if (/slimes/.test(s)) continue;
    if (/weak spot/.test(s)) u *= .2;
    if (/Nightsoul/.test(s) && !c.flags.includes('ns')) u *= t.some(x => C[x].flags.includes('ns')) ? .4 : 0;
    if (/Lunar|Moonsign/.test(s)) u *= c.flags.includes('moon') || t.some(x => C[x].flags.includes('moon')) ? (/Moonsign/.test(s) || c.flags.includes('moon') ? 1 : .3) : 0;
    if (/Stellar/.test(s)) u *= c.flags.includes('star') ? 1 : 0;
    if (/Hexerei/.test(s)) u *= c.flags.includes('hex') ? .8 : 0;
    if (/Pyro-related/.test(s)) u *= els.has('Pyro') ? 1 : 0;
    if (/Vaporize|Electro-Charged|Bloom|Overloaded|Burning|Quicken|Superconduct|Frozen|Melt/.test(s) && !/Lunar/.test(s) && !reactions(t.includes(k) ? t : [k, ...t]).some(x => s.includes(x[0]) || (x[0] === 'Freeze' && /Frozen/.test(s)))) u *= .1;
    if (/Bond of Life/.test(s)) u *= ['Arlecchino', 'Clorinde'].includes(c.name) || /granted|grants?|gain/.test(s) ? .8 : .1;
    if (/HP (?:is above|falls below|is below|is less)/.test(s)) u *= team('P') || team('H') ? .7 : .45;
    if (/taking DMG|Taking DMG|takes DMG/.test(s)) u *= .25;
    if (/healed|healing/i.test(s) && !/party member/.test(s)) u *= has(k, 'H') || team('H') ? .8 : .1;
    if (/protected by a shield|shielded/.test(s)) u *= team('P') || has(k, 'P') ? .9 : .25;
    if (!D && /Normal (?:or|and|Attack)|Charged Attack|takes the field|on the field for/.test(s) && !/off-field|not on the field/.test(s)) u *= .15;
    const st2 = /[Mm]ax(?:imum of|\.)? (\d) stacks|up to (\d) (?:times|stacks)|(?:max|maximum) (?:of )?(\d)/.exec(s + (/(?:stack|[Mm]ax)/.test(p) && !/stacks?/.test(s) ? '' : ' ' + (/[^.]*[Mm]ax[^.]*stacks[^.]*/.exec(p) || [''])[0]));
    const n = st2 && !/regenerat/.test(s) ? Math.max(1, +(st2[1] || st2[2] || st2[3]) * .8) : 1, pc = r => { const m = r.exec(s); return m ? +m[1] / 100 * u * n : 0; };
    const others = /party member|new character taking|nearby|active character/.test(s);
    if (others && !/triggers? a|triggering/.test(s)) {
      const a = pc(/ATK[^.%]{0,40}?([\d.]+)%/), m = /Elemental Mastery[^.\d]{0,40}(\d+)/.exec(s), d = pc(/DMG[^.%]{0,60}?([\d.]+)%/), L = lead && lead !== k ? C[lead] : null, uses = !L || L.mains[0].includes('A');
      const v = (uses ? a * .9 : a * .1) + (m ? +m[1] * .001 * u : 0) + (a ? 0 : d * .6); if (!D && v) { help += v; note(v * 1.5, 'buffs the team'); }
      if (/new character|other/.test(s)) continue;
    }
    if (/Elemental Particles/.test(s)) { const v = cr ? (D ? .04 : c.er >= 160 ? .24 : .16) : D ? .02 : .1; help += v; note(v * 2, 'gives the team energy'); continue; }
    if (/end its own CD/.test(s)) { const v = D ? .02 : TWICE[c.name] || .04; help += v; note(v * 2, 'can use Skill twice'); continue; }
    const en = /regenerat\w* (\d+(?:\.\d+)?) (?:Elemental )?Energy(?: every (\d)s for (?:the next )?(\d+)s)?/.exec(s); if (en) { const v = Math.min(18, en[1] * (en[3] ? en[3] / en[2] : 1)) * (c.er >= 140 ? .009 : .003); help += v; note(v * 1.5, 'gives them energy'); }
    if (/regenerat\w* [\d.]+% HP/.test(s) && has(k, 'H')) { help += .08; note(.16, 'heals the team too'); }
    const proc = /deal(?:s|ing)?[^.%]{0,40}?([\d.]+)% (?:of )?(?:Physical )?ATK/.exec(s); if (proc) { const cd = /every (\d+)s/.exec(p); g.dmg += Math.min(.1, proc[1] / 100 / (cd ? +cd[1] : 5) * .12) * u; continue; }
    const kinds = [[/Normal(?:,| and| or| Attack)/, D && hitsN ? .5 : 0], [/Charged/, D && hitsC ? hitsN ? .25 : .7 : 0], [/Skill/, D ? hitsN || hitsC ? .3 : .65 : .55], [/Burst/, D ? .3 : .45]], inDmg = /((?:Normal|Charged|Plunging|Elemental Skill|Elemental Burst|Skill|Burst)[\w, ]*?) DMG/.exec(s.replace(/(Electro|Lunar)-Charged/g, '$1'));
    const d = pc(/(?:DMG(?: Bonus)?[^.%]{0,70}?|increases? (?:all )?DMG[^.%]{0,60}?|increased? [^.%]{0,10}?)([\d.]+)%/);
    if (/CRIT Rate/.test(s)) { const v = pc(/CRIT Rate[^.%]{0,40}?([\d.]+)%/); g.CR += v; note(cr ? v * 2 : 0, 'more CRIT Rate from its effect'); }
    if (/CRIT DMG/.test(s)) { const v = pc(/CRIT DMG[^.%]{0,40}?([\d.]+)%/); g.CD += v; note(cr ? v : 0, 'more CRIT DMG from its effect'); }
    else if (d && /DMG/.test(s) && !/CRIT Rate/.test(s)) {
      const elOk = !ELS.some(e => new RegExp(e + ' DMG').test(s)) || new RegExp(c.el + ' DMG').test(s);
      const v = elOk ? d * (inDmg ? Math.min(1, kinds.reduce((a, [r, x]) => a + (r.test(inDmg[1]) ? x : 0), 0)) : 1) : 0; g.dmg += v; note(v, inDmg ? `stronger ${inDmg[1].replace(/^.*?(?=Normal|Charged|Plunging|Elemental)/, '').replace(/Elemental /g, '').trim()}` : 'more damage from its effect');
    }
    if (/\bATK\b/.test(s)) { const v = pc(/ATK[^.%]{0,40}?([\d.]+)%/) || pc(/([\d.]+)% increase in ATK/); g.A += v; if (from === 'A') note(v * .6, 'more ATK from its effect'); }
    if (/Elemental Mastery/.test(s)) { const m = /Elemental Mastery[^.\d]{0,40}(\d+)/.exec(s); if (m) { g.M += +m[1] * u; if (from === 'M') note(m[1] / 300, 'more Elemental Mastery from its effect'); } }
    if (/\bHP\b/.test(s) && from === 'H') { const v = pc(/HP[^.%]{0,30}?increased by ([\d.]+)%/) || pc(/[Ii]ncreases? (?:Max )?HP by ([\d.]+)%/); g.H += v; note(v * .6, 'more HP from its effect'); }
    if (/\bDEF\b/.test(s) && from === 'D') { const v = pc(/DEF[^.%]{0,30}?([\d.]+)%/); g.D += v; note(v * .6, 'more DEF from its effect'); }
  }
  for (const [s, top] of [['A', 1], ['H', 1], ['D', 1.1], ['CR', .5], ['CD', 1.1], ['dmg', .7]]) g[s] = Math.min(g[s], top); // long effect texts must not add up without end
  if (c.name === 'Bennett') { const v = Math.max(0, (w.atk - 454) / 220 * .42); help += v; note(v * 1.5, 'high base ATK makes the Burst buff bigger'); }
  if (id === (hasSig(k) ? C[k].best : c.best)) { help += hasSig(k) ? 3 : .5; if (hasSig(k)) note(9, 'made for them'); } else if (id === c.free) help += .12;
  const need = Math.max(0, (c.er - 105) / 100), er = Math.min(g.E, need);
  const base = from === 'A' ? ((320 + w.atk) * (1.7 + g.A) + 311) / 1900 : (from === 'M' ? (330 + g.M) / 330 : (1.7 + g[from]) / 1.7) * (1 + (w.atk - 510) / 8000);
  const cv = 1.8 + (cr ? 2 * g.CR + g.CD + er * 1.3 : 0), react = from === 'M' ? 0 : g.M * (c.mains[0].includes('M') ? .0011 : ['Pyro', 'Hydro', 'Dendro'].includes(c.el) ? .0006 : .0003);
  const phys = c.mains[1].includes('F') ? g.F : 0;
  const hit = Math.log(base * (1 + cv * cv / 8) * (1.8 + g.dmg + phys) / 1.8 * (1 + react)), pure = !cr && c.roles[0] !== 'D';
  const sub = w.sub && PROP[w.sub[0]], subWhy = {E: need > .1 && 'energy', CR: cr && 'CRIT Rate', CD: cr && 'CRIT DMG', A: from === 'A' && 'ATK', H: from === 'H' && 'HP', D: from === 'D' && 'DEF', M: (from === 'M' || react > .05) && 'Elemental Mastery', F: phys && 'Physical damage'}[sub];
  if (subWhy) why.push(`gives ${subWhy}`); if (best[0] > .04) why.push(best[1]); if (!why.length) why.push(w.atk > 560 && from === 'A' ? 'high base ATK' : 'nothing special for them, but usable');
  return {v: hit * (D || (from === 'M' && has(k, 'B')) ? 1 : pure ? .45 : .75) + help + (D ? er * .1 : er * (pure ? .6 : .35)), why: why.join(', ')};
}
const myWeapons = k => Object.keys(st.wp).filter(id => W[id]?.wt === C[k].wt).map(id => ({id, ref: st.wp[id], ...gauge(k, id, st.wp[id])})).sort((a, b) => b.v - a.v);
const pickC = s => s === 'C' ? 'CR' : s;
function recommended(k, free = f2p()) {
  const c = kitFor(k);
  return {w: free ? c.free : c.best, ref: 1, s1: c.sets[0], s2: c.sets[0], m: c.mains.map(m => pickC(m[0]))};
}
function fromImport(k) {
  const i = st.imp[k]; if (!i) return null;
  return {w: i.w, ref: i.ref, s1: i.sets[0] || '', s2: i.sets[1] || '', m: i.m};
}
const buildOf = k => st.builds[k] || fromImport(k) || recommended(k);

/* ---------- import ---------- */
function charKey(a) {
  if (C[a.avatarId]) return String(a.avatarId);
  if (a.avatarId === 10000005 || a.avatarId === 10000007) {
    const el = {2: 'Pyro', 3: 'Hydro', 4: 'Anemo', 5: 'Cryo', 6: 'Geo', 7: 'Electro', 8: 'Dendro'}[a.skillDepotId % 100];
    return byName[`Traveler (${el})`];
  }
}
function readImport(a) {
  const k = charKey(a); if (!k) return null;
  const f = a.fightPropMap || {}, eq = a.equipList || [], n = {}, slot = {};
  const o = {lv: +(a.propMap?.['4001']?.val || 0), cons: (a.talentIdList || []).length, w: '', ref: 1, wlv: 0, art: 0};
  for (const e of eq) {
    if (e.weapon) { o.w = W[e.itemId] ? String(e.itemId) : ''; o.wlv = e.weapon.level; o.ref = 1 + (Object.values(e.weapon.affixMap || {})[0] || 0); }
    if (e.reliquary) {
      o.art++; n[e.flat.setId] = (n[e.flat.setId] || 0) + 1;
      const p = e.flat.reliquaryMainstat?.mainPropId || ''; slot[e.flat.equipType] = PROP[p] || (/_ADD_HURT$/.test(p) ? 'X' : 'A');
      if (e.flat.equipType === 'EQUIP_RING') { const el = p.match(/FIGHT_PROP_(\w+)_ADD_HURT/); if (el && DMGPROP[el[1]]) o.gobEl = DMGPROP[el[1]]; }
    }
  }
  const four = Object.keys(n).find(s => n[s] >= 4), two = Object.keys(n).filter(s => n[s] >= 2);
  o.sets = (four ? [four, four] : two).filter(s => S[s]);
  o.m = ['EQUIP_SHOES', 'EQUIP_RING', 'EQUIP_DRESS'].map(s => slot[s] || '');
  const c = C[k];
  o.tal = c.skills.map(s => (a.skillLevelMap?.[s] || 0) + (a.proudSkillExtraLevelMap?.[c.proud[s]] || 0));
  o.s = {hp: f[2000], atk: f[2001], def: f[2002], em: f[28] || 0, er: (f[23] || 0) * 100, cr: (f[20] || 0) * 100, cd: (f[22] || 0) * 100, el: (f[BONUS[c.el]] || 0) * 100, heal: (f[26] || 0) * 100};
  return [k, o];
}
// GOOD: the open JSON format that Genshin scanners export. Names are matched on letters and digits only.
const plain = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const GSTAT = {hp_: 'H', atk_: 'A', def_: 'D', eleMas: 'M', enerRech_: 'E', critRate_: 'CR', critDMG_: 'CD', heal_: '+', physical_dmg_: 'F'};
function importGood(text) {
  let d; try { d = JSON.parse(text); } catch { throw Error('That is not a valid scan. Export it again and use the whole file or text.'); }
  if (d?.format !== 'GOOD') throw Error('This is not a GOOD scan. In your scanner, choose the GOOD or Genshin Optimizer export.');
  const idx = (o, f = x => x) => Object.fromEntries(Object.entries(o).map(([k, v]) => [plain(f(v.name)), k]));
  const cs = idx(C), ws = idx(W), ss = idx(S), arr = x => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') : [];
  const chars = arr(d.characters), key = n => cs[n] || (n === 'traveler' ? cs.traveleranemo : undefined);
  const got = {}, gear = {}, miss = new Set(), at = n => gear[n] ||= {arts: []};
  for (const w of arr(d.weapons)) if (w.location) at(plain(w.location)).w = w;
  for (const a of arr(d.artifacts)) if (a.location) at(plain(a.location)).arts.push(a);
  const list = chars.concat(Object.keys(gear).filter(n => !chars.some(c => plain(c.key) === n || (n === 'traveler' && plain(c.key).startsWith(n)))).map(n => ({key: n})));
  for (const c of list) {
    const n = plain(c.key), k = key(n);
    if (!k) { if (!n.startsWith('manekin')) miss.add(c.key); continue; }
    const g = gear[n] || (n.startsWith('traveler') && gear.traveler) || {arts: []}, cnt = {}, m = {};
    const o = {lv: +c.level || 0, cons: +c.constellation || 0, w: g.w && ws[plain(g.w.key)] || '', ref: +g.w?.refinement || 1, wlv: +g.w?.level || 0, art: g.arts.length};
    for (const a of g.arts) {
      const s = ss[plain(a.setKey)]; if (s) cnt[s] = (cnt[s] || 0) + 1;
      const el = /^(anemo|geo|electro|hydro|pyro|cryo|dendro)_dmg_$/.exec(a.mainStatKey);
      m[a.slotKey] = el ? 'X' : GSTAT[a.mainStatKey] || '';
      if (el) o.gobEl = el[1][0].toUpperCase() + el[1].slice(1);
    }
    const four = Object.keys(cnt).find(s => cnt[s] >= 4);
    o.sets = four ? [four, four] : Object.keys(cnt).filter(s => cnt[s] >= 2);
    o.m = ['sands', 'goblet', 'circlet'].map(s => m[s] || '');
    o.tal = ['auto', 'skill', 'burst'].map(t => +c.talent?.[t] || 0);
    // Scans hold gear, not the final stat screen. Keep stats from an earlier UID import only if the gear is the same.
    const old = st.imp[k], same = x => JSON.stringify([x.w, x.ref, x.sets, x.m]);
    if (old?.s && same(old) === same(o) && old.lv === o.lv) o.s = old.s;
    got[k] = o;
  }
  const n = Object.keys(got).length;
  if (!n) throw Error('This scan has no characters in it. Turn on characters in your scanner and export again.');
  for (const k in got) { st.imp[k] = got[k]; st.own[k] = 1; delete st.cons[k]; }
  const seen = {}; for (const w of arr(d.weapons)) { const id = ws[plain(w.key)]; if (id) seen[id] = Math.max(seen[id] || 1, +w.refinement || 1); }
  Object.assign(st.wp, seen);
  save();
  return `Imported ${n} characters.${miss.size ? ` Not in this app yet: ${[...miss].join(', ')}.` : ''}`;
}
async function importUid(uid) {
  const s = $('#status'); s.className = ''; s.textContent = 'Importing…';
  try {
    const r = await fetch('/api/uid/' + uid), d = await r.json();
    if (!r.ok) throw Error(d.error);
    const got = (d.avatarInfoList || []).map(readImport).filter(Boolean);
    got.forEach(([k, o]) => { st.imp[k] = o; st.own[k] = 1; if (W[o.w]) st.wp[o.w] = o.ref || 1; delete st.builds[k]; delete st.cons[k]; });
    st.uid = uid; st.srv = srvOf(uid); save(); setProf(uid, d.playerInfo);
    const who = d.playerInfo?.nickname || 'player';
    if (!got.length) throw Error(`Found ${who}, but no characters are visible. In game, open your profile, add characters to your showcase and turn on “Show Character Details”.`);
    s.textContent = `Imported ${got.length} characters from ${who}. A UID only shows your showcase. Use “Add all my characters” for the rest.`;
    showF = 'own';
  } catch (e) { s.className = 'bad'; s.textContent = e.message || 'Import failed.'; }
  draw();
}

/* ---------- rendering ---------- */
const icon = k => `/img/${C[k].icon}.png`;
const art = k => `/img/${C[k].icon.replace('AvatarIcon', 'Gacha_AvatarImg')}.png`;
const opt = (v, t, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t)}</option>`;

// Abyss stars from the public profile. Just for show: the profile does not say which rotation they belong to.
let prof = null;
try { prof = JSON.parse(localStorage.getItem('gtb1prof')); } catch {}
function setProf(uid, p) {
  prof = p?.towerFloorIndex ? {uid, floor: p.towerFloorIndex, ch: p.towerLevelIndex || 0, stars: p.towerStarIndex || 0} : null;
  try { localStorage.setItem('gtb1prof', JSON.stringify(prof)); } catch {}
}
async function loadProf() {
  if (!st.uid) return;
  try { const r = await fetch('/api/uid/' + st.uid); if (r.ok) { setProf(st.uid, (await r.json()).playerInfo); drawRot(); } } catch {}
}
const starBadge = () => prof && prof.uid === st.uid && prof.stars ? `<div class="stars" title="Latest result on your public profile. It may be from an earlier rotation."><b><span aria-hidden="true">★</span> ${prof.stars}<small> / 36</small></b><span class="small mute">Your stars, reached ${prof.floor}-${prof.ch}</span></div>` : '';
function drawRot() {
  const M = {free: 'Free build', abyss: 'Spiral Abyss', stygian: 'Stygian Onslaught'}, el = $('#rot');
  $('#modes').innerHTML = Object.entries(M).map(([m, n]) => { const r = m !== 'free' && rots(m).now;
    return `<button data-mode="${m}" aria-pressed="${st.mode === m}">${MICON[m] || ''}<span>${n}${r ? `<small data-brief="1" data-until="${stamp(r.end)}">${brief(stamp(r.end) - Date.now())}</small>` : ''}</span></button>`; }).join('');
  if (st.mode === 'free') { el.innerHTML = ''; return; }
  const r = rot(), {now, next} = rots();
  if (!r) { el.innerHTML = `<p class="mute">${egErr || (EG ? 'No current rotation was found in the live game data.' : 'Loading the current rotation…')}</p>`; return; }
  const isNext = r !== now, at = stamp(isNext ? r.begin : r.end), side = r.sides[st.ti];
  const missing = (EG.released || []).filter(n => n !== 'Traveler' && !byName[n]);
  el.innerHTML = `<div class="rothead"><div><h2>${esc(r.name)}</h2><p class="mute small">Game version ${esc(EG.version)}${st.mode === 'abyss' ? ', Floor 12' : ''}${EG.stale ? `. Showing the last saved copy from ${day(EG.checked * 1000)}` : ''}</p></div>
      <div class="clock"><span class="small mute">${isNext ? 'Starts in' : 'Refreshes in'}</span><b data-until="${at}">${left(at - Date.now())}</b><span class="small mute">${day(at)}, your time</span></div>
      ${st.mode === 'abyss' && !isNext ? starBadge() : ''}
      <span class="grow"></span>
      ${r.diff ? `<div class="chips" role="group" aria-label="Difficulty">${[['hard', 'Hard'], ['menace', 'Menacing']].map(([d, n]) => `<button data-diff="${d}" aria-pressed="${r.diff === d}">${n}</button>`).join('')}</div>` : ''}
      ${now && next ? `<div class="chips"><button data-which="now" aria-pressed="${!isNext}">Current</button><button data-which="next" aria-pressed="${isNext}">Next</button></div>` : ''}
      <label class="small mute">Server <select id="srv">${Object.keys(TZ).map(s => opt(s, s, srv())).join('')}</select></label></div>
    ${isNext ? '<p class="low small">Preview of the next rotation from the current game files. It may still change.</p>' : ''}
    ${r.diff ? `<p class="small bless"><b>${r.diff === 'hard' ? 'Hard' : 'Menacing'}</b> Enemies are level ${r.level}. ${r.once ? 'Each character can only be in one team, so you need 12 different ones.' : 'You can use the same character in more than one team.'}</p>` : ''}
    ${r.bless ? `<p class="small bless"><b>Blessing</b> ${esc(r.bless)}</p>` : ''}
    ${missing.length ? `<p class="low small">New in the game but not in this app yet: ${esc(list(missing))}. They need build advice added before they can be suggested.</p>` : ''}
    <div class="squads">${squads().map((q, i) => `<button data-ti="${i}" aria-pressed="${i === st.ti}"><span class="small mute">Team ${i + 1}</span><b>${esc(r.sides[i].title)}</b><span class="mini">${q.team.map(k => k ? `<img src="${icon(k)}" alt="${esc(nm(k))}" style="--el:var(--${C[k].el})">` : '<i></i>').join('')}</span></button>`).join('')}
      <div class="planbtns"><button id="planAll" class="primary">Build ${squads().length === 2 ? 'both' : `all ${squads().length}`} teams</button>${wiped?.at === squads() && squads().every(q => !q.team.some(Boolean)) ? '<button id="unwipe">Undo reset</button>' : `<button id="wipeAll"${squads().some(q => q.team.some(Boolean)) ? '' : ' disabled'}>Reset ${squads().length === 2 ? 'both' : `all ${squads().length}`} teams</button>`}</div></div>
    <div class="foes">${side.buff ? `<p><b>Floor bonus</b> ${esc(side.buff)}</p>` : ''}${foeCards(side.foes, side.need)}</div>`;
}
function drawTeam() {
  const t = st.team.filter(Boolean), sug = t.length < 4 ? suggest(t) : [];
  let e = 0;
  $('#team').innerHTML = st.team.map((k, i) => {
    if (!k) {
      const first = e++ === 0;
      return `<div class="slot empty">${first ? `<b>${t.length ? 'Would fit here' : 'Pick someone you like'}</b>` +
        (t.length ? (sug.map(x => `<button class="sug" data-add="${x}" style="--el:var(--${C[x].el})"><img src="${icon(x)}" alt=""><span><b>${esc(nm(x))}</b>${esc(reason(x, t))}</span></button>`).join('') || '<p class="mute">No matches among the characters you own.</p>') + `<button data-cmp="${i}">Compare two characters</button>`
          : '<p class="mute">The builder will suggest teammates around them.</p>') : ''}<button class="chooseb" data-choose="${i}">Choose a character</button></div>`;
    }
    const c = C[k], pickr = rolePick(k, i);
    return `<div class="slot full${i === sel ? ' sel' : ''}" style="--el:var(--${c.el})"><button class="pick" data-sel="${i}" aria-label="Show build for ${esc(c.name)}"></button>
      <img src="${art(k)}" data-ico="${icon(k)}" alt=""><div class="info"><div class="nm">${esc(c.name)}${c.new ? ' <span class="tag">New</span>' : ''}</div><div class="small">${anch.has(k) ? 'Your main damage' : c.roles.filter(r => pickr.startsWith('<select') ? r === 'H' || r === 'P' : !(st.main && r === 'D')).map(r => ROLE[r]).join(', ')}</div>${pickr}</div>
      <div class="acts"><button data-lock="${i}" class="${st.lock[i] ? 'on' : ''}" aria-pressed="${st.lock[i]}">${st.lock[i] ? 'Locked' : 'Lock'}</button><button data-rm="${i}" aria-label="Remove ${esc(c.name)}">✕</button></div><button class="chgb" data-choose="${i}" aria-label="Change ${esc(c.name)} for someone else">Change</button>${t.length > 1 ? `<button class="cmpb" data-cmp="${i}" aria-label="Compare ${esc(c.name)} with someone else">Compare</button>` : ''}${i ? '' : `<button class="mainb${st.main === k ? ' on' : ''}" data-main-slot="${i}" aria-pressed="${st.main === k}" title="Build the team around ${esc(c.name)} as main damage">Main</button>`}</div>`;
  }).join('');
  document.querySelectorAll('.slot.full img').forEach(im => im.onerror = () => { if (!im.classList.contains('ico')) { im.classList.add('ico'); im.src = im.dataset.ico; } });
  const loose = st.team.some((k, i) => k && !st.lock[i]);
  $('#fill').textContent = t.length === 4 ? 'Rework unlocked slots' : 'Fill open slots';
  $('#fill').disabled = t.length === 4 && !loose; $('#fill').style.opacity = $('#fill').disabled ? .5 : 1;
  $('#ownedOnly').checked = st.ownedOnly;
  $('#saved').innerHTML = st.saved.map((x, i) => `<span><button data-load="${i}">${esc(x.name)}</button><button data-del="${i}" aria-label="Delete ${esc(x.name)}">✕</button></span>`).join('');
}
// Turn order: opener, long-lasting supports, short buffs, then the main damage dealer until everything is ready again.
function sequence(t) {
  const lead = carry(t) || t.find(k => C[k].rot.m.length && !st.role[k]) || null, by = (a, b) => C[a].rot.o - C[b].rot.o;
  const isSup = k => k !== lead && C[k].rot.s.length;
  const mainActs = k => C[k].rot.m.length ? C[k].rot.m : [...C[k].rot.s, 'A~8'];
  const note = (k, main) => { const n = C[k].rot.n.split(' // '); return n[main && n[1] ? 1 : 0]; };
  const turn = (k, acts, main) => ({k, acts, main, note: note(k, main)});
  const out = t.filter(isSup).sort(by).map(k => turn(k, C[k].rot.s, false));
  if (lead) {
    if (out.length && C[lead].rot.p.length) out.unshift({k: lead, acts: C[lead].rot.p, main: false, note: ''});
    out.push(turn(lead, out.length ? mainActs(lead) : [...C[lead].rot.p, ...mainActs(lead)], true));
  }
  // A second carry with nothing to do off the field takes their own turn after the first.
  for (const k of t) if (k !== lead && !isSup(k)) out.push({...turn(k, C[k].rot.m, true), second: true});
  if (!lead && out.length) out[out.length - 1] = {...out[out.length - 1], acts: [...out[out.length - 1].acts, '=Attack until Skills are ready again ~~ {N}(until E is ready)']};
  return out;
}
function actText(a) {
  const m = /^(h?E|Q|[ACP])(~?)(\d*)$/.exec(a);
  if (!m) return a.slice(1).split(' ~~ ')[0];
  const name = {E: 'Skill', hE: 'Hold Skill', Q: 'Burst', A: 'Attack', C: 'Charged attack', P: 'Plunge attack'}[m[1]];
  return m[2] ? `${name} for about ${m[3]}s` : +m[3] > 1 ? `${name} ×${m[3]}` : name;
}
function actHtml(acts) {
  const g = [];
  for (const a of acts) { const l = g[g.length - 1]; l && l[0] === a ? l[1]++ : g.push([a, 1]); }
  return g.map(([a, n]) => `<span class="act${/^h?E$/.test(a) ? ' e' : a === 'Q' ? ' q' : /^C\d|charged/i.test(a) ? ' c' : ''}">${esc(actText(a))}${n > 1 ? ` ×${n}` : ''}</span>`).join('<i aria-hidden="true">›</i>');
}
// The same steps in player shorthand: "hE Q N5(12s)".
function code(s) {
  const h = C[s.k].hits; let out = '';
  for (const a of s.acts) {
    const m = /^(h?E|Q|[ACP])(~?)(\d*)$/.exec(a);
    let c = a;
    if (!m) c = a.split(' ~~ ')[1].replace('{N}', 'N' + h);
    else if (m[2]) c = `${m[1] === 'A' ? 'N' + h : m[1]}(${m[3]}s)`;
    else if (m[1] === 'A') c = 'N' + Math.min(+m[3], h);
    else if (m[3]) c = m[1] + (+m[3] > 1 ? '×' + m[3] : '');
    out += (out && !(c === 'E' && /(^| )E+$/.test(out)) ? ' ' : '') + c;
  }
  return out;
}
// Charged attacks stand out, since they are easy to miss inside an attack string.
const codeHtml = s => esc(code(s)).replace(/(^|[ \d])C(?=$|[ (×])/g, '$1<mark>C</mark>');
const codeLine = sq => sq.map(s => `${nm(s.k)} ${code(s)}`).join(' → ');
function codeKey(txt) {
  const k = [];
  const n = /N(\d)/.exec(txt), sec = /\((\d+)s\)/.exec(txt);
  if (n) k.push(['N' + n[1], `normal attack, ${n[1]} hit${n[1] > 1 ? 's' : ''}`]);
  if (/(^|[^h])E/.test(txt)) k.push(['E', 'Skill']);
  if (/hE/.test(txt)) k.push(['hE', 'hold Skill']);
  if (/Q/.test(txt)) k.push(['Q', 'Burst']);
  if (/C/.test(txt)) k.push(['C', 'charged attack (hold attack)']);
  if (/P/.test(txt)) k.push(['P', 'plunge']);
  if (sec) k.push([sec[0], `repeat for about ${sec[1]} seconds`]);
  if (/\+E/.test(txt)) k.push(['+E', 'press Skill whenever it is ready']);
  if (/\+C/.test(txt)) k.push(['+C', 'hold attack when stacks are full']);
  if (/→/.test(txt)) k.push(['→', 'switch']);
  return k.map(([a, b]) => `<span><b>${a}</b> ${b}</span>`).join('');
}
function drawSeq() {
  const t = st.team.filter(Boolean), el = $('#seq');
  if (!t.length) { el.innerHTML = ''; return; }
  const sq = sequence(t);
  el.innerHTML = `<h2>Rotation</h2>
    <div class="combo"><div class="line">${sq.map(s => `<span class="part" style="--el:var(--${C[s.k].el})"><img src="${icon(s.k)}" alt=""><span><small>${esc(nm(s.k))}</small><code>${codeHtml(s)}</code></span></span>`).join('<i aria-label="switch">→</i>')}</div><button id="copySeq">Copy</button></div>
    <p class="key">${codeKey(sq.map(code).join(' → '))}</p>
    <h3>Step by step</h3><p class="mute small">Go top to bottom, then start again at step 1. If a Burst isn't charged or a Skill is still recharging, skip it and keep going.</p>
    <ol class="seq">${sq.map((s, i) => `<li style="--el:var(--${C[s.k].el})"${s.main ? ' class="main"' : ''}><b class="num">${i + 1}</b><img src="${icon(s.k)}" alt=""><div><div class="who">${esc(nm(s.k))}${s.main ? `<small>${s.second ? 'Second main damage' : 'Main damage, stay here longest'}</small>` : ''}</div><div class="acts">${actHtml(s.acts)}</div>${s.note ? `<small>${esc(s.note)}</small>` : ''}</div></li>`).join('')}</ol>
    ${t.length < 4 ? '<p class="mute small">This updates as you fill the open slots.</p>' : ''}`;
}
/* ---------- compare two characters in one slot ---------- */
const NOTES = {
  Mona: 'Her Burst makes enemies take much more damage, but only for about 5 seconds after it is hit. Use it last, right before your main damage dealer steps in.',
  Diona: 'Hold her Skill for a stronger shield that lasts up to 12 seconds. Her Burst heals only while you stand inside its circle.',
};
const cmpTeam = k => st.team.map((x, i) => i === cmp.i ? k : x).filter(Boolean);
function openCmp(i) {
  const rest = st.team.filter((k, j) => k && j !== i), ideas = suggest(rest), a = st.team[i] || ideas[0] || '';
  cmp = {sq: cur(), i, a, b: ideas.find(k => k !== a) || '', main: !!a && st.main === a};
}
function cmpFacts(k) {
  const t = cmpTeam(k), rest = t.filter(x => x !== k), side = rot()?.sides[st.ti], sq = sequence(t), at = sq.findIndex(s => s.k === k);
  const heal = has(k, 'H'), shield = has(k, 'P'), helpers = rest.filter(x => has(x, 'H') || has(x, 'P')), free = f2p(), w = W[free ? C[k].free : C[k].best];
  const pals = rest.filter(x => C[x].pals.includes(k) || C[k].pals.includes(x));
  return {k, t, side, heal, shield, pals, pts: score(t, rest, side), res: resonance(t), rx: reactions(t), rules: rules(t), fit: side ? sideFit(t, side).out : [],
    safe: heal && shield ? 'Heals and shields.' : heal ? 'Heals.' : shield ? 'Shields.' : helpers.length ? `No healing or shield. ${list(helpers.map(nm))} ${helpers.length > 1 ? 'cover' : 'covers'} that.` : 'No healing or shield, and nobody else here has one.',
    dmg: [has(k, 'B') && 'raises the team’s damage', offD(k) && 'keeps hitting after you swap out', anch.has(k) ? 'is your main damage dealer' : has(k, 'D') && !st.main && 'can be the main damage dealer'].filter(Boolean),
    turn: sq.filter(s => s.k === k).map(codeHtml).join(', then later ') || '–', when: at === 0 ? 'Goes first' : at === sq.length - 1 ? 'Goes last' : `After ${nm(sq[at - 1].k)}, before ${nm(sq[at + 1].k)}`,
    weapon: `${w.name} (${w.r}★)`};
}
function drawCmp() {
  const el = $('#cmp');
  if (cmp && (cmp.sq !== cur() || st.team.some((k, i) => k && i !== cmp.i && (k === cmp.a || k === cmp.b)))) cmp = null;
  readAnchors();
  if (!cmp) { el.innerHTML = ''; return; }
  const {i} = cmp, taken = new Set([...st.team.filter((k, j) => j !== i), ...others()]), trav = [...taken].some(k => k && nm(k).startsWith('Traveler'));
  const names = Object.keys(C).filter(k => !taken.has(k) && !(trav && nm(k).startsWith('Traveler'))).sort((x, y) => nm(x).localeCompare(nm(y)));
  const pick = (id, v, not) => { const g = (l, a) => a.length ? `<optgroup label="${l}">${a.map(k => opt(k, nm(k), v)).join('')}</optgroup>` : '', f = names.filter(k => k !== not);
    return `<select data-cside="${id}" aria-label="Character ${id === 'a' ? 1 : 2}">${v ? '' : '<option value="">Choose…</option>'}${g('You own', f.filter(k => st.own[k]))}${g('Everyone else', f.filter(k => !st.own[k]))}</select>`; };
  const F = [cmp.a, cmp.b].map(k => k && cmpFacts(k)), both = F[0] && F[1];
  const head = (id, f) => `<div class="chead" style="--el:var(--${f ? C[f.k].el : 'Geo'})">${f ? `<img src="${icon(f.k)}" alt="">` : ''}<div>${pick(id, f ? f.k : '', id === 'a' ? cmp.b : cmp.a)}${f ? `<small>${C[f.k].el}, ${st.own[f.k] ? st.imp[f.k] ? 'owned, gear imported' : 'owned' : 'not marked as owned'}</small>` : ''}</div>
    ${f ? st.team[i] === f.k ? '<span class="small mute">In your team</span>' : `<button data-cuse="${f.k}">Use ${esc(nm(f.k))}</button>` : ''}</div>`;
  let rows = '', same = [], verdict = '';
  if (both) {
    const [a, b] = F, cap = s => s && s[0].toUpperCase() + s.slice(1), row = (n, fn, html) => { const x = fn(a, b), y = fn(b, a); if (x === y) { if (x) same.push([n, x, html]); return; }
      rows += `<tr><th scope="row">${n}</th><td>${html ? x : esc(x)}</td><td>${html ? y : esc(y)}</td></tr>`; };
    const names1 = x => list(x.map(r => r[0]));
    row('Staying alive', f => f.safe);
    row('Damage', f => cap(list(f.dmg)) + (f.dmg.length ? '.' : '') || 'Adds little damage.');
    row('Usual partners here', f => f.pals.length ? list(f.pals.map(nm)) : 'None');
    row('Element bonus', f => f.res.length ? f.res.map(r => `${r[0]}: ${r[1]}`).join('. ') : 'None');
    row('Reactions', f => f.rx.length ? names1(f.rx) : 'None');
    row('Special effects', f => f.rules.map(r => `${r.ok ? '✓' : '–'} ${r.name}: ${r.text}`).join('\n') || 'None');
    if (a.side) row('Current enemies', f => f.fit.map(r => `${r[0] ? '✓' : '–'} ${r[1]}`).join('\n') || 'No tips available');
    row('Their turn', f => `<code>${f.turn}</code><small>${esc(f.when)}</small>`, true);
    row('Energy Recharge goal', f => kitFor(f.k).er + '%');
    row('Weapon to aim for', f => f.weapon);
    row('Good to know', f => NOTES[nm(f.k)] || '');
    const pro = (f, o) => { const r = [];
      if (f.heal && !o.heal) r.push('healing'); if (f.shield && !o.shield) r.push('a shield');
      const only = (x, y, g) => x.filter(p => !y.some(q => g(q) === g(p)));
      if (has(f.k, 'B') && !has(o.k, 'B')) r.push('a damage boost for the team'); if (has(f.k, 'S') && !has(o.k, 'S')) r.push('damage while off the field');
      only(f.res, o.res, x => x[0]).forEach(x => r.push(`the ${x[0]} bonus (${x[1]})`)); only(f.rx, o.rx, x => x[0]).forEach(x => r.push(x[0]));
      only(f.rules.filter(x => x.ok), o.rules.filter(x => x.ok), x => x.name).forEach(x => r.push(`${x.name}’s special effect`));
      return r; };
    const pa = pro(a, b), pb = pro(b, a), d = a.pts - b.pts, win = d > 0 ? a : b;
    const line = (f, r) => r.length ? `<li><b>${esc(nm(f.k))}</b> if you want ${esc(list(r))}.</li>` : '';
    verdict = `<p class="cver"><b>${Math.abs(d) < 6 ? 'A close call. Pick who you like more.' : `${esc(nm(win.k))} is closer to the meta here.`}</b></p><ul class="lines">${line(a, pa)}${line(b, pb)}</ul>`;
    if (same.length) rows += `<tr class="same"><th scope="row">Same for both</th><td colspan="2">${esc(list(same.map(s => s[0].toLowerCase())))}</td></tr>`;
  }
  el.innerHTML = `<div class="dhead"><h2>Compare for slot ${i + 1}</h2><button data-cclose>Close</button></div>
    <div class="cheads">${head('a', F[0])}${head('b', F[1])}</div>${verdict}
    ${both ? `<table><thead><tr><td></td><th scope="col">${esc(nm(cmp.a))}</th><th scope="col">${esc(nm(cmp.b))}</th></tr></thead><tbody>${rows}</tbody></table><p class="mute small">Based on how the kits fit this team. It is not a damage calculation and does not count your gear.</p>` : '<p class="mute">Choose two characters to compare.</p>'}`;
}
function drawTier() { $('#tier').innerHTML = [['prem', 'Premium'], ['f2p', 'Free to play']].map(([v, n]) => `<button data-tier="${v}" aria-pressed="${(st.tier || 'prem') === v}" title="${v === 'prem' ? 'Any character, 5 star weapons' : '4 star characters, Traveler and Aloy, with weapons you can get without wishing'}">${n}</button>`).join(''); }
function drawWhy() {
  const t = st.team.filter(Boolean), el = $('#why');
  if (!t.length) { el.innerHTML = '<h2>How this team works</h2><p class="mute">Add a character to see how the team fits together.</p>'; return; }
  const ch = checks(t), y = ch.filter(c => c[0]).length, full = t.length === 4;
  const verdict = !full ? `${4 - t.length} open slot${t.length < 3 ? 's' : ''} left` : y === 7 ? 'Close to a meta team' : y >= 5 ? 'Solid, with a compromise or two' : y >= 3 ? 'A comfort team' : 'Mostly for fun';
  const rs = resonance(t), rx = reactions(t), pr = pairs(t).sort((a, b) => b[2] - a[2]), good = rules(t).filter(r => r.ok);
  const side = rot()?.sides[st.ti], sf = side ? sideFit(t, side).out : [];
  const rows = a => a.map(([ok, a, b]) => `<li><span class="${ok ? 'y' : 'n'}" aria-label="${ok ? 'Yes' : 'Missing'}">${ok ? '✓' : '–'}</span><span>${esc(a)}<small>${esc(b)}</small></span></li>`).join('');
  el.innerHTML = `${sf.length ? `<h2>Against ${esc(side.title === 'First half' || side.title === 'Second half' ? 'the ' + side.title.toLowerCase() : side.title)}</h2><ul class="checks" style="margin-bottom:18px">${rows(sf)}</ul>` : ''}<h2>${verdict}</h2><p class="mute small">${y} of the 7 things strong teams usually have. This is a rule of thumb, not a damage calculation.</p>
    <ul class="checks">${rows(ch)}</ul>
    ${(a => a.length ? `<h3>Support roles</h3><ul class="lines">${a.map(([k, n]) => `<li><b>${esc(nm(k))}</b> ${JOB[n.r.id]}. ${esc(n.pick || n.text)}${n.warn.map(w => `<small class="low" style="display:block">${esc(w)}</small>`).join('')}</li>`).join('')}</ul>` : '')(t.map(k => [k, roleNotes(k)]).filter(x => x[1]))}
    ${(a => a.length ? `<h3>Your constellations</h3><ul class="lines">${a.map(([k, y, n]) => `<li><b>${esc(nm(k))}</b> ${esc(y)}${n.map(x => `<small class="mute" style="display:block">${esc(x)}</small>`).join('')}</li>`).join('')}</ul>` : '')(conLines(t))}
    ${(a => a.length ? `<p class="mute small">${esc(list(a.map(nm)))} ${a.length > 1 ? 'have' : 'has'} no constellations set, so ${a.length > 1 ? 'they count' : 'this counts'} as C0. <button id="fastGo">Set constellations</button></p>` : '')(t.filter(k => st.own[k] && consOf(k) === null && C[k].ce))}
    ${good.length ? `<h3>Special effects active</h3><ul class="lines">${good.map(r => `<li><b>${esc(r.name)}</b> ${esc(r.text)}</li>`).join('')}</ul>` : ''}
    ${pr.length ? `<h3>Usual partners</h3><p>${pr.map(p => `${esc(nm(p[0]))} + ${esc(nm(p[1]))}`).join('<br>')}</p>` : ''}
    ${rx.length ? `<h3>Reactions</h3><ul class="lines">${rx.map(r => `<li><b>${r[0]}</b> ${esc(r[1])}</li>`).join('')}</ul>` : ''}
    ${full ? `<h3>Resonance</h3><p>${rs.length ? rs.map(r => `<b>${r[0]}</b> ${esc(r[1])}`).join('<br>') : 'None. You get one from two characters of the same element.'}</p>` : ''}`;
}
const CRSET = {14001: 20, 15031: 36, 15038: 40, 15041: 15, 15046: 16, 15047: 16, 15049: 20};
function goals(k, b) {
  const c = kitFor(k), D = isD(k), g = [['Energy Recharge', 'er', c.er, '%']];
  if (crit(c)) { const give = b.s1 === b.s2 ? CRSET[b.s1] || 0 : 0; g.push(['CRIT Rate', 'cr', Math.max(30, (D ? 65 : 55) - give), '%'], ['CRIT DMG', 'cd', D ? 140 : 110, '%']); }
  const m = c.mains.map(x => x[0]);
  if (m[0] === 'M') g.push(['Elemental Mastery', 'em', m[1] === 'M' ? 700 : crit(c) ? 250 : 400, '']);
  if (m[0] === 'H' || m[1] === 'H') g.push(['Max HP', 'hp', crit(c) ? 30000 : 38000, '']);
  if (m[0] === 'D') g.push(['DEF', 'def', 2000, '']);
  if (m[0] === 'A') g.push(['ATK', 'atk', D ? 2000 : 1800, '']);
  return g;
}
const stat = s => STAT[s] || s, main = s => s === 'C' ? 'CRIT' : stat(s);
function drawBuild() {
  const k = st.team[sel], el = $('#build');
  if (!k) { el.innerHTML = '<h2>Build</h2><p class="mute">Select a character in your team to set their gear.</p>'; return; }
  const c = kitFor(k), b = buildOf(k), imp = st.imp[k], ws = weaponsFor(k), mine = myWeapons(k), at = mine.findIndex(x => x.id === b.w), w = W[b.w], four = b.s1 && b.s1 === b.s2;
  const mopt = x => { const n = mine.indexOf(x) + 1, on = st.team.find(y => y && y !== k && buildOf(y).w === x.id); return opt(x.id, `${n}. ${W[x.id].name} R${x.ref}${on ? ` (${nm(on)} has it)` : ''}`, b.w); };
  const setOpts = cur => opt('', 'None', cur) + `<optgroup label="Good on ${esc(c.name)}">${c.sets.map(s => opt(s, S[s].name, cur)).join('')}</optgroup><optgroup label="All sets">${Object.entries(S).filter(([s]) => !c.sets.includes(s)).sort((a, z) => a[1].name.localeCompare(z[1].name)).map(([s, v]) => opt(s, v.name, cur)).join('')}</optgroup>`;
  const g = goals(k, b), fmt = (v, u) => u ? v.toFixed(1) + u : Math.round(v).toLocaleString();
  const slots = [['Sands', 'AHDME'], ['Goblet', 'XFAHDM'], ['Circlet', ['CR', 'CD', '+', 'A', 'H', 'D', 'M']]];
  el.innerHTML = `<h2>${esc(c.name)}</h2><p class="mute small">${c.el} ${c.wt}, ${c.r}★${imp ? `. Yours: level ${imp.lv}, C${consOf(k) ?? 0}${imp.tal.some(Boolean) ? `, talents ${imp.tal.join(' / ')}` : ''}` : ''}</p>
    ${talHtml(k)}
    ${c.new ? `<p class="low small">${esc(c.name)} is new, so this is basic advice only: their role, gear and button order are worked out from their skill text. Good teammates are not filled in yet.</p>` : ''}
    ${(n => n ? `<p class="small" style="margin-top:8px"><b>${JOB[n.r.id]}.</b> ${esc(n.text)}</p>${n.pick ? `<p class="small">${n.same ? '★ ' : ''}${esc(n.pick)}</p>` : ''}${n.warn.map(w => `<p class="low small">${esc(w)}</p>`).join('')}${n.top && !n.same ? `<button data-bestrole="${k}">Switch to ${JOB[n.top.r.id].toLowerCase()}</button>` : n.off ? `<button data-rolefit="${k}">Show the build for this role</button>` : ''}` : '')(roleNotes(k))}
    <div class="uses"><button data-use="best"><small>${hasSig(k) ? 'Signature' : 'Best'}</small>${esc(W[hasSig(k) ? C[k].best : c.best].name)}</button><button data-use="free"><small>Free to play</small>${esc(W[c.free].name)}</button><div class="mybox"><label for="mw">My weapons</label><select id="mw"${mine.length || imp ? '' : ' disabled'}>${at < 0 ? opt('', mine.length || imp ? 'Choose one of yours' : 'None added yet', '') : ''}${mine.length ? `<optgroup label="Best fit for ${esc(c.name)}">${mine.slice(0, 3).map(mopt).join('')}</optgroup>` : ''}${mine.length > 3 ? `<optgroup label="Your others, best first">${mine.slice(3).map(mopt).join('')}</optgroup>` : ''}${imp ? `<optgroup label="From the game">${opt('imp', 'Everything they wear, artifacts too', '')}</optgroup>` : ''}</select><button id="addW" aria-label="Add weapons you own" title="Add weapons you own">+</button></div></div>
    ${at < 0 ? '' : `<p class="small mute" style="margin:6px 0 0">Number ${at + 1} of your ${mine.length} for ${esc(c.name)}: ${esc(mine[at].why)}.</p>`}
    <div class="field"><label for="bw">Weapon</label><div class="row2"><select id="bw">${b.w ? '' : opt('', 'None', '')}<optgroup label="Best stat fit">${ws.slice(0, 8).map(([id, x]) => opt(id, `${x.name} (${x.r}★)`, b.w)).join('')}</optgroup><optgroup label="Others">${ws.slice(8).map(([id, x]) => opt(id, `${x.name} (${x.r}★)`, b.w)).join('')}</optgroup></select>
      <select id="bref" aria-label="Refinement">${[1, 2, 3, 4, 5].map(r => `<option value="${r}"${r === b.ref ? ' selected' : ''}>R${r}</option>`).join('')}</select></div></div>
    ${w ? `<p class="note">At level 90: ${w.atk} ATK${w.sub ? `, ${PROP[w.sub[0]] ? stat(PROP[w.sub[0]]) : 'bonus'} ${PROP[w.sub[0]] === 'M' ? Math.round(w.sub[1]) : (w.sub[1] * 100).toFixed(1) + '%'}` : ''}. ${esc(w.p[b.ref - 1] || w.p[0] || '')}</p>` : ''}
    <div class="field"><label for="bs1">Artifacts</label><select id="bs1">${setOpts(b.s1)}</select></div>
    <div class="field"><label for="bs2">Other half</label><select id="bs2">${setOpts(b.s2)}</select></div>
    ${b.s1 || b.s2 ? `<p class="note">${four ? `2 pieces: ${esc(S[b.s1].two)} 4 pieces: ${esc(S[b.s1].four)}` : [b.s1, b.s2].filter(Boolean).map(s => `${esc(S[s].name)}: ${esc(S[s].two)}`).join('<br>')}</p>` : ''}
    <div class="mains">${slots.map(([n, o], i) => `<label>${n}<select data-main="${i}">${b.m[i] ? '' : opt('', 'None', '')}${[...o].map(s => opt(s, s === 'X' ? c.el + ' DMG' : stat(s), b.m[i])).join('')}</select></label>`).join('')}</div>
    <p class="small mute" style="margin-top:8px">Aim for: ${c.mains.map(m => m.map(s => s === 'X' ? c.el + ' DMG' : main(s)).join(' or ')).join(', then ')}.${imp?.gobEl && imp.gobEl !== c.el && b.m[1] === 'X' ? ` Your current goblet is ${imp.gobEl}, which does not match.` : ''}</p>
    <h3>Stat goals</h3><table><tr><th>Stat</th><th>Goal</th>${imp?.s ? '<th>Yours now</th>' : ''}</tr>${g.map(([n, s, v, u]) => `<tr><td>${n}</td><td>${v.toLocaleString()}${u}+</td>${imp?.s ? `<td class="${imp.s[s] >= v ? 'ok' : 'low'}">${fmt(imp.s[s] || 0, u)}${imp.s[s] >= v ? ' ✓' : ''}</td>` : ''}</tr>`).join('')}</table>
    ${c.er0 && c.er < c.er0 ? `<p class="small" style="margin-top:6px">Your constellations give energy back, so the Energy Recharge goal drops from ${c.er0}% to about ${c.er}%.${c.freed ? ` That usually frees the sands for ${esc(main(c.mains[0][0]))}.` : ''}</p>` : ''}
    <p class="small mute" style="margin-top:6px">Rough targets for the character screen, before combat buffs.${imp?.s ? ' “Yours now” is your gear in game, not the changes made here.' : imp ? ' Scans do not include your final stats, so compare these with your character screen in game.' : ''}</p>
    <details id="consBox"${consOpen ? ' open' : ''}><summary>Constellations${consOf(k) === null ? '' : ` (C${consOf(k)})`}</summary>${consHtml(k)}</details>
    <details><summary>What ${esc(c.name)} does</summary>${c.kit.map(x => `<h3>${esc(x.n)}</h3><p>${esc(x.d)}</p>`).join('')}</details>`;
}
let marking = false, shown = [];
/* ---------- choose a character from inside a slot ---------- */
let slotAt = 0;
function putChar(k, i) {
  const at = st.team.indexOf(k), old = st.team[i], wasMain = !!old && st.main === old;
  if (at >= 0) { st.team[at] = old; st.lock[at] = old ? st.lock[i] : false; }
  st.team[i] = k; st.lock[i] = true; sel = i;
  if (wasMain) { swapBuild(k, 'main'); st.main = k; }
  $('#status').textContent = '';
}
/* ---------- owned characters and constellations ---------- */
/* ---------- wish history (Excel file from paimon.moe), read here in the page ---------- */
async function unzip(buf) {
  const v = new DataView(buf), n = buf.byteLength, out = {}; let e = n - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('That is not an Excel file. Choose the .xlsx you exported from paimon.moe.');
  for (let c = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); c--;) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    out[name] = async () => { const d = new Uint8Array(buf, at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), size); return new Response(how ? new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : d).text(); };
  }
  return out;
}
async function readWishes(file) {
  if (file.size > 3e7) throw Error('That file is too big to be a wish history.');
  let z; try { z = await unzip(await file.arrayBuffer()); } catch (e) { throw e instanceof RangeError ? Error('That file looks damaged. Try exporting it again.') : e; }
  const xml = async n => new DOMParser().parseFromString(await z[n](), 'application/xml'), tag = (d, t) => [...d.getElementsByTagNameNS('*', t)], txt = d => tag(d, 't').map(x => x.textContent).join('');
  const ss = z['xl/sharedStrings.xml'] ? tag(await xml('xl/sharedStrings.xml'), 'si').map(txt) : [], n = {}; let total = 0, from = '', to = '';
  for (const f of Object.keys(z).filter(f => /^xl\/worksheets\/[^/]+\.xml$/.test(f))) {
    let col = null;
    for (const row of tag(await xml(f), 'row')) {
      const c = {}; for (const x of tag(row, 'c')) { const t = x.getAttribute('t'), y = tag(x, 'v')[0]?.textContent ?? ''; c[(x.getAttribute('r') || '').replace(/\d+/g, '')] = t === 's' ? ss[+y] ?? '' : t === 'inlineStr' ? txt(x) : y; }
      if (!col) { const at = h => Object.keys(c).find(k => c[k] === h); col = {t: at('Type'), n: at('Name'), d: at('Time')}; if (!col.t || !col.n || !col.d) break; continue; }
      const type = c[col.t], name = c[col.n], d = /^\d{4}-\d\d-\d\d( \d\d:\d\d:\d\d)?/.exec(c[col.d] || '')?.[0]; if (!name || !/^(Character|Weapon)$/.test(type)) continue;
      const key = type[0] + plain(name), o = n[key] ||= {type, name, n: 0, d: ''}; o.n++; total++;
      if (d) { if (!o.d || d < o.d) o.d = d; if (!from || d < from) from = d; if (d > to) to = d; }
    }
  }
  if (!total) throw Error('No wishes found in that file. Choose the .xlsx you exported from paimon.moe.');
  return {n: Object.values(n), total, from, to};
}
const FREE = ['Amber', 'Kaeya', 'Lisa']; // everyone gets one copy from the story, which no wish shows
let wish = null;
// Only ever adds. st.wc remembers what the last import saw: [copies, constellation or refinement then].
function wishPlan(h) {
  const cs = Object.fromEntries(Object.keys(C).map(k => [plain(nm(k)), k])), ws = Object.fromEntries(Object.keys(W).map(k => [plain(W[k].name), k])), rows = [], miss = [], seen = {}, days = {};
  for (const o of h.n) {
    const ch = o.type === 'Character', id = (ch ? cs : ws)[plain(o.name)]; if (!id) { miss.push(o.name); continue; }
    const last = (st.wc || {})[id], more = last ? Math.max(0, o.n - last[0]) : 0;
    if (ch) {
      const d = FREE.includes(nm(id)) ? h.from : o.d, day = d ? Date.parse((d.length > 10 ? d.replace(' ', 'T') : d + 'T00:00:00') + 'Z') / 1000 : 0, now = consOf(id), to = Math.min(6, Math.max(now ?? 0, o.n - 1 + (FREE.includes(nm(id)) ? 1 : 0), more ? last[1] + more : 0));
      seen[id] = [o.n, to]; if (day) days[id] = day;
      if (!st.own[id]) rows.push({g: 0, id, to, day, t: `C${to}`}); else if (now === null || to > now) rows.push({g: 1, id, to, t: now === null ? `C${to}` : `C${now} → C${to}`});
    } else {
      const now = st.wp[id], to = !now ? Math.min(5, o.n) : more ? Math.min(5, Math.max(now, Math.min(last[1], now) + more)) : now;
      seen[id] = [o.n, to];
      if (!now ? !last || more : to > now) rows.push({g: 2, id, to, t: now ? `R${now} → R${to}` : `R${to}`});
    }
  }
  rows.sort((a, b) => a.g - b.g || (a.g < 2 ? C[b.id].r - C[a.id].r || nm(a.id).localeCompare(nm(b.id)) : W[b.id].r - W[a.id].r || W[a.id].name.localeCompare(W[b.id].name)));
  return {...h, rows, miss, seen, days};
}
function drawWish() {
  const day = d => new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'}), {rows, miss} = wish, n = rows.filter(r => !r.off).length;
  $('#wishOut').innerHTML = `<p class="small"><b>${wish.total.toLocaleString()} wishes</b>${wish.from ? `, ${day(wish.from)} to ${day(wish.to)}` : ''}. ${rows.length ? 'Untick anything that is wrong.' : 'Everything in it is already in your builder.'}</p>${['New characters', 'Constellations', 'Weapons'].map((t, g) => { const x = rows.filter(r => r.g === g); return x.length ? `<h3>${t} <span class="mute small">${x.length}</span></h3>${x.map(r => `<label class="wish"><input type="checkbox" data-wr="${rows.indexOf(r)}"${r.off ? '' : ' checked'}><img loading="lazy" src="${g < 2 ? icon(r.id) : `/img/${W[r.id].icon}.png`}" alt=""><span>${esc(g < 2 ? nm(r.id) : W[r.id].name)}</span><b>${r.t}</b></label>`).join('')}` : ''; }).join('')}${miss.length ? `<p class="small mute">Not in this builder yet: ${esc(miss.join(', '))}.</p>` : ''}`;
  $('#wishAdd').hidden = !rows.length; $('#wishAdd').textContent = `Add ${n}`; $('#wishAdd').disabled = !n;
}
async function takeWish(f) {
  const m = $('#wishMsg'); wish = null; $('#wishOut').innerHTML = ''; $('#wishAdd').hidden = true; m.className = 'small mute'; m.textContent = 'Reading…';
  try { wish = wishPlan(await readWishes(f)); m.textContent = ''; if (!wish.rows.length) keepWish(); drawWish(); }
  catch (e) { m.className = 'small low'; m.textContent = /^(That|No wishes)/.test(e.message) ? e.message : 'That file could not be read. Try exporting it again.'; }
}
function keepWish() {
  // Sorting uses the day you first got someone, so a clearly earlier wish date wins.
  for (const [k, d] of Object.entries(wish.days)) if (st.own[k] && (!st.got[k] || d < st.got[k] - 2 * 86400)) st.got[k] = d;
  st.wc = {...st.wc, ...wish.seen}; save();
}
function addWish() {
  const on = wish.rows.filter(r => !r.off);
  for (const r of on) if (r.g === 2) st.wp[r.id] = r.to; else { if (r.g === 0) { st.own[r.id] = 1; st.got[r.id] = r.day || 0; } if (C[r.id].ce !== undefined || r.to) st.cons[r.id] = r.to; }
  wish.rows.filter(r => r.off && r.g < 2).forEach(r => delete wish.seen[r.id]);
  keepWish(); $('#wish').close(); $('#mine').close(); marking = false; showF = 'own'; $('#status').className = ''; $('#status').textContent = `Added ${on.length} from your wish history.`; draw();
}
let wtype = '';
function drawWeapons() {
  if (!$('#wdlg').open) return;
  const q = $('#wq').value.trim().toLowerCase(), y = $('#wlist').scrollTop;
  $('#wt').innerHTML = ['Sword', 'Claymore', 'Polearm', 'Bow', 'Catalyst'].map(t => `<button data-wt="${t}" aria-pressed="${wtype === t}">${t}</button>`).join('');
  const ids = Object.keys(W).filter(id => W[id].wt === wtype && (!q || W[id].name.toLowerCase().includes(q))).sort((a, b) => (st.wp[b] ? 1 : 0) - (st.wp[a] ? 1 : 0) || W[b].r - W[a].r || W[a].name.localeCompare(W[b].name));
  if (!wkeep || wkeep.t !== wtype + q) wkeep = {t: wtype + q, ids}; // rows stay put while you tap
  $('#wlist').innerHTML = wkeep.ids.map(id => `<div class="wrow${st.wp[id] ? ' on' : ''}"><button data-wown="${id}" aria-pressed="${!!st.wp[id]}"><img loading="lazy" src="/img/${W[id].icon}.png" alt=""><span>${esc(W[id].name)}<small>${W[id].r}★</small></span><b aria-hidden="true">${st.wp[id] ? '✓' : '+'}</b></button>${st.wp[id] ? `<select data-wref="${id}" aria-label="Refinement of ${esc(W[id].name)}">${[1, 2, 3, 4, 5].map(r => `<option value="${r}"${r === st.wp[id] ? ' selected' : ''}>R${r}</option>`).join('')}</select>` : ''}</div>`).join('') || '<p class="mute">No weapon matches.</p>';
  $('#wlist').scrollTop = y;
}
/* ---------- talent order ---------- */
// Order, then what to crown: capital = worth it, small = only for a favorite, nothing = skip. After a slash: the same as main damage.
const TAL = Object.fromEntries(`Kamisato Ayaka:QNE Q|Jean:QEN|Lisa:QEN|Traveler (Anemo):EQN|Traveler (Geo):EQN|Traveler (Electro):EQN|Traveler (Dendro):QEN|Traveler (Hydro):EQN|Traveler (Pyro):EQN /NQE
Traveler (Cryo):QEN /NQE|Barbara:EQN|Kaeya:QEN|Diluc:NEQ N|Razor:NQE n|Amber:QEN|Venti:QEN Q|Xiangling:QEN Q|Beidou:QEN Q|Xingqiu:QEN Q|Ningguang:NQE n|Klee:NQE N|Fischl:EQN E
Bennett:QEN Q|Noelle:NQE N|Qiqi:QEN|Chongyun:QEN|Mona:QEN q|Keqing:NQE N|Sucrose:EQN|Tartaglia:EQN E|Diona:QEN|Zhongli:EQN e|Xinyan:EQN|Albedo:EQN e|Ganyu:NQE N|Xiao:NQE NQ|Hu Tao:NEQ N
Rosaria:QEN|Yanfei:NQE n|Eula:NQE NQ|Kaedehara Kazuha:QEN|Yoimiya:NEQ N|Sayu:QEN|Raiden Shogun:EQN /QEN Q|Kujou Sara:EQN e|Aloy:QEN|Sangonomiya Kokomi:EQN|Thoma:EQN|Gorou:EQN|Arataki Itto:NQE N
Shenhe:EQN E|Yun Jin:QEN q|Yae Miko:EQN E|Kamisato Ayato:EQN E|Yelan:QEN Q|Kuki Shinobu:EQN|Shikanoin Heizou:ENQ e|Collei:QEN|Tighnari:NQE N|Dori:QEN|Cyno:QEN Q|Candace:QEN|Nilou:EQN|Nahida:EQN E
Layla:EQN|Wanderer:NEQ N|Faruzan:QEN q|Yaoyao:QEN|Alhaitham:ENQ E|Dehya:EQN|Mika:EQN|Kaveh:QNE|Baizhu:QEN|Kirara:EQN|Lynette:QEN|Lyney:NEQ N|Freminet:ENQ e|Neuvillette:NQE N|Wriothesley:NEQ N
Charlotte:QEN|Furina:QEN QE|Navia:EQN E|Chevreuse:EQN|Gaming:EQN E|Xianyun:QEN|Chiori:EQN E|Arlecchino:NEQ N|Sethos:QNE q|Clorinde:EQN E|Sigewinne:EQN|Emilie:EQN E|Kachina:EQN|Mualani:EQN E
Kinich:EQN E|Xilonen:EQN E|Chasca:EQN E|Ororon:QEN|Mavuika:EQN /QEN QE|Citlali:EQN e|Lan Yan:EQN|Yumemizuki Mizuki:EQN e|Iansan:QEN Q|Varesa:NQE NQ|Escoffier:EQN E|Ifa:EQN|Skirk:EQN E|Dahlia:QEN
Ineffa:EQN E|Lauma:QEN Q|Aino:QEN|Flins:QEN Q|Nefer:EQN E|Durin:QEN Q|Jahoda:QEN|Columbina:EQN E|Zibai:EQN E|Illuga:QEN q|Varka:EQN E|Linnea:EQN E|Nicole:EQN E|Prune:QEN|Lohen:EQN E
Sandrone:NQE N|Alyosha:QEN|Odette:EQN E|Vodyanitsa:EQN e|Vesna:EQN E|Mitya:EQN E/NQE N|Valeriy:ENQ|Danica:QEN Q/EQN E|Anastasya:EQN E`.split(/[|\n]/).map(x => { const [n, v] = x.split(':'); return [n, v.split('/').map(y => y.trim().split(' '))]; }));
const tline = ([o, cr = '']) => `${[...o].map(x => `<b>${x}</b>`).join(' &gt; ')}. ${!cr ? 'No crown needed' : cr === cr.toUpperCase() ? `Worth a crown: ${[...cr].join(', then ')}` : `Crown ${cr.toUpperCase()} only if you love them`}`;
function talHtml(k, both) {
  const t = TAL[nm(k)], tip = 'title="N = Normal Attack, E = Skill, Q = Burst. A crown takes a talent to level 10."';
  if (!t) return `<p class="small tal" ${tip}>Talents: ${tline(['EQN']).split('. ')[0]}. This is a guess, so save your crowns until guides are out</p>`;
  return !t[1] ? `<p class="small tal" ${tip}>Talents: ${tline(t[0])}</p>` : (both ? [0, 1] : [isD(k) ? 1 : 0]).map(i => `<p class="small tal" ${tip}>Talents${both ? i ? ' as main damage' : ' as support' : ''}: ${tline(t[i])}</p>`).join('');
}
let wkeep = null;
let infoK = '', consOpen = false;
function consHtml(k) {
  const n = consOf(k);
  return `<p class="mute small">${n === null ? `Not set. Tap how many constellations your ${esc(nm(k))} has.` : n ? `You have ${n} of 6. The bright ones are active.` : 'You have none yet. Each extra copy unlocks the next one.'}</p>
    <div class="seg cseg" role="group" aria-label="Constellations you have">${[0, 1, 2, 3, 4, 5, 6].map(i => `<button data-cons="${i}" data-ck="${k}" aria-pressed="${n === i}">C${i}</button>`).join('')}</div>
    <ol class="cons" style="--el:var(--${C[k].el})">${C[k].con.map((x, i) => `<li class="${n !== null && i < n ? 'on' : ''}"><b>C${i + 1}</b>${(v => v >= 6 ? '<span class="tag big">Big upgrade</span>' : v >= 4 ? '<span class="tag">Useful</span>' : '')(Math.max(0, ...(C[k].ce || []).filter(e => e[0] === i + 1 && ['self', 'team'].includes(e[1])).map(e => e[2])))}${x.s ? `<p>${esc(x.s)}</p><p class="how">${x.t === 'Always on' ? 'Always on' : `<b>How:</b> ${esc(x.t)}`}</p><details><summary>Full text</summary><p><b>${esc(x.n)}</b><br>${esc(x.d)}</p></details>` : `<p>${esc(x.d)}</p>`}</li>`).join('')}</ol>`;
}
function drawInfo() {
  if (!$('#info').open) return;
  const k = infoK, i = st.imp[k];
  $('#infoBody').innerHTML = `<div class="dhead"><div class="ihead" style="--el:var(--${C[k].el})"><img src="${icon(k)}" alt=""><div><h2 id="infoT">${esc(nm(k))}</h2><span class="mute small">${C[k].el} ${C[k].wt}, ${C[k].r}★${i ? `, level ${i.lv}` : ''}</span></div></div><button data-infox aria-label="Close">✕</button></div>
    ${talHtml(k, 1)}
    <h3>Constellations</h3>${consHtml(k)}
    <div class="row2"><button data-fav="${k}" aria-pressed="${!!st.fav[k]}">${st.fav[k] ? '♥ Favorite' : '♡ Add to favorites'}</button><button data-unown="${k}">Remove from my characters</button></div>`;
}
let fastKs = [];
function drawFast() {
  if (!$('#fast').open) return;
  const left = fastKs.filter(k => consOf(k) === null).length, y = $('#fastList').scrollTop;
  $('#fastList').innerHTML = fastKs.map(k => `<div class="frow" style="--el:var(--${C[k].el})"><img loading="lazy" src="${icon(k)}" alt=""><span>${esc(nm(k))}</span><div class="seg cseg" role="group" aria-label="Constellations of ${esc(nm(k))}">${[0, 1, 2, 3, 4, 5, 6].map(i => `<button data-cons="${i}" data-ck="${k}" aria-pressed="${consOf(k) === i}">${i}</button>`).join('')}</div></div>`).join('');
  $('#fastList').scrollTop = y; $('#fastRest').textContent = `Set the other ${left} to C0`; $('#fastRest').hidden = !left;
}
// Always by the day you got them, so tiles never jump while you tap hearts.
function drawMine() {
  const by = st.mySort || 'new', el = k => ELS.indexOf(C[k].el), got = (a, b) => (st.got[b] || C[b].rel) - (st.got[a] || C[a].rel) || C[b].rel - C[a].rel;
  const all = Object.keys(C).filter(k => st.own[k]), fav = by === 'fav', ks = all.filter(k => !fav || st.fav[k]).sort((a, b) => by === 'el' ? el(a) - el(b) || got(a, b) : by === 'r' || fav ? C[b].r - C[a].r || got(a, b) : got(a, b));
  const tile = k => `<div class="ch" style="--el:var(--${C[k].el})"><button class="add" data-info="${k}"><img loading="lazy" src="${icon(k)}" alt=""><span>${esc(nm(k))}</span></button><button class="t fav" data-fav="${k}" aria-pressed="${!!st.fav[k]}" aria-label="Favorite ${esc(nm(k))}" title="Favorite">${st.fav[k] ? '♥' : '♡'}</button>${consOf(k) === null ? '' : `<span class="cbadge">C${consOf(k)}</span>`}</div>`;
  const group = k => by === 'el' ? C[k].el : by === 'r' || fav ? `${C[k].r}★` : '', count = {}; ks.forEach(k => count[group(k)] = (count[group(k)] || 0) + 1);
  const head = (k, i) => by === 'new' || (i && group(ks[i - 1]) === group(k)) ? '' : `<h3 class="gh"${by === 'el' ? ` style="--el:var(--${C[k].el})"` : ''}>${group(k)} <span class="mute small">${count[group(k)]}</span></h3>`;
  $('#myList').innerHTML = `<h2>My characters <span class="mute small">${all.length}</span></h2><p class="mute small">Tap ♡ to make someone a favorite. Tap their picture to see and set constellations. Got someone new? Add them with +.</p>${(n => n ? `<p class="small">${n} ${n > 1 ? 'have' : 'has'} no constellations set, so suggestions treat them as C0. <button id="fastGo">Set constellations</button> <button data-wish>Import wish history</button></p>` : '<p><button id="fastGo">Set constellations</button> <button data-wish>Import wish history</button></p>')(all.filter(k => consOf(k) === null).length)}
    <div class="sortby"><span class="small mute" id="sortL">Sort by</span><div class="seg" role="group" aria-labelledby="sortL">${[['new', 'Newest'], ['el', 'Element'], ['r', 'Quality'], ['fav', 'Favorites']].map(([v, n]) => `<button data-mysort="${v}" aria-pressed="${by === v}">${n}</button>`).join('')}</div></div>
    <div class="grid">${fav ? '' : '<div class="ch"><button class="add plus" id="addNew"><b aria-hidden="true">+</b><span>Add character</span></button></div>'}${ks.map((k, i) => head(k, i) + tile(k)).join('')}</div>${fav && !ks.length ? '<p class="mute">No favorites yet. Pick another sort and tap ♡ on the ones you like.</p>' : ''}`;
}
function openChoose() {
  $('#q').value = ''; elF = ''; if (!marking && showF === 'own' && !Object.keys(st.own).length) showF = 'all';
  if (!$('#choose').open) $('#choose').showModal();
  drawRoster(); $('#roster').scrollTop = 0; if (innerWidth > 860) $('#q').focus();
}
// One list for everything: choosing for a slot, or marking who you own.
function drawRoster() {
  if (!$('#choose').open) return;
  const q = $('#q').value.trim().toLowerCase(), now = st.team[slotAt], busy = others();
  $('#chooseT').textContent = marking ? showF === 'new' ? 'Add characters you got' : 'Tap everyone you own' : now ? `Change ${nm(now)} in slot ${slotAt + 1}` : `Choose for slot ${slotAt + 1}`;
  $('#elf').innerHTML = ELS.map(e => `<button data-el="${e}" aria-pressed="${elF === e}" style="--el:var(--${e})">${e}</button>`).join('');
  $('#sf').innerHTML = [...(marking ? [['new', 'Not added yet']] : []), ['own', 'Owned'], ...(marking ? [] : [['fav', 'Favorites']]), ['all', 'Everyone']].map(([v, n]) => `<button data-show="${v}" aria-pressed="${showF === v}">${n}</button>`).join('');
  const trav = [...st.team.filter((k, i) => i !== slotAt), ...busy].find(k => k && nm(k).startsWith('Traveler'));
  const ks = Object.keys(C).filter(k => (marking || (k !== now && k !== st.main)) && (!q || nm(k).toLowerCase().includes(q)) && (!elF || C[k].el === elF) && (showF === 'all' || (showF === 'new' ? !st.own[k] : st[showF][k])))
    .sort((a, b) => (st.fav[b] ? 1 : 0) - (st.fav[a] ? 1 : 0) || C[b].rel - C[a].rel);
  shown = ks;
  $('#mark').hidden = !marking; $('#roster').classList.toggle('marking', marking);
  if (marking) $('#mark').innerHTML = `<span class="mute small" role="status">${Object.keys(st.own).length} in my characters</span><span class="grow"></span><button id="markAll"${ks.length ? '' : ' disabled'}>${ks.length && ks.every(k => st.own[k]) ? 'Unmark' : 'Mark'} all shown</button><button id="markDone" class="primary">Done</button>`;
  $('#roster').innerHTML = ks.map(k => {
    const at = st.team.indexOf(k), no = marking ? '' : busy.includes(k) ? 'in another team' : trav && trav !== k && nm(k).startsWith('Traveler') ? 'one Traveler only' : '';
    const sub = marking ? '' : no || (at < 0 ? '' : now ? `swap with slot ${at + 1}` : `move from slot ${at + 1}`);
    return `<div class="ch${marking && st.own[k] ? ' mine' : ''}" style="--el:var(--${C[k].el})"><button class="add" ${marking ? `data-own="${k}" aria-pressed="${!!st.own[k]}"` : `data-put="${k}"${no ? ' disabled' : ''}`}><img loading="lazy" src="${icon(k)}" alt=""><span>${esc(nm(k))}${sub ? `<small>${sub}</small>` : ''}</span></button>
    <button class="t fav" data-fav="${k}" aria-pressed="${!!st.fav[k]}" aria-label="Favorite ${esc(nm(k))}" title="Favorite">♥</button><button class="t own" data-own="${k}" aria-pressed="${!!st.own[k]}" aria-label="I own ${esc(nm(k))}" title="I own this character">✓</button></div>`; }).join('') ||
    `<p class="mute" style="grid-column:1/-1">${showF === 'fav' ? 'No favorites here. Tap ♥ on a character in Owned or Everyone.' : showF === 'own' ? 'Nobody you own matches. Try Everyone, or tap ✓ there on characters you own.' : 'No characters match.'}</p>`;
}
function draw() { const y = $('#roster').scrollTop; readAnchors(); drawRot(); drawTeam(); drawCmp(); drawTier(); drawSeq(); drawWhy(); drawBuild(); drawMine(); drawInfo(); drawFast(); drawWeapons(); drawRoster(); $('#roster').scrollTop = y; }

/* ---------- events ---------- */
function addChar(k) {
  const at = st.team.indexOf(k); if (at >= 0) { sel = at; return; }
  const s = $('#status'); s.className = 'bad';
  if (others().includes(k)) { s.textContent = `${nm(k)} is already in another team here. Each character can only be used once.`; return; }
  if (nm(k).startsWith('Traveler') && [...st.team, ...others()].some(x => x && nm(x).startsWith('Traveler'))) { s.textContent = 'You can only use the Traveler once.'; return; }
  let i = st.team.indexOf(null); if (i < 0) i = st.lock.indexOf(false);
  if (i < 0) { s.textContent = 'All four slots are locked. Unlock or remove someone first.'; return; }
  s.className = ''; s.textContent = '';
  st.team[i] = k; st.lock[i] = true; sel = i;
}
function setBuild(fn) { const k = st.team[sel], b = structuredClone(buildOf(k)); fn(b); st.builds[k] = b; }
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.add) addChar(d.add);
  else if (d.cmp) { openCmp(+d.cmp); drawCmp(); $('#cmp').scrollIntoView({block: 'nearest'}); return; }
  else if (d.choose) { slotAt = +d.choose; if (marking || showF === 'new') { marking = false; showF = 'own'; } openChoose(); return; }
  else if (b.id === 'addNew') { marking = true; showF = 'new'; openChoose(); return; }
  else if (d.info) { infoK = d.info; $('#info').showModal(); drawInfo(); $('#info').scrollTop = 0; return; }
  else if ('wish' in d) { wish = null; $('#wishFile').value = ''; $('#wishOut').innerHTML = $('#wishMsg').textContent = ''; $('#wishAdd').hidden = true; $('#wish').showModal(); return; }
  else if ('wishx' in d) { $('#wish').close(); return; }
  else if (b.id === 'wishAdd') { addWish(); return; }
  else if (b.id === 'fastGo') { fastKs = Object.keys(C).filter(k => st.own[k] && nm(k) !== 'Aloy').sort((x, y) => (consOf(x) !== null) - (consOf(y) !== null) || nm(x).localeCompare(nm(y))); $('#fast').showModal(); drawFast(); $('#fastList').scrollTop = 0; return; }
  else if (b.id === 'fastRest') fastKs.forEach(k => { if (consOf(k) === null) st.cons[k] = 0; });
  else if ('fastx' in d) { $('#fast').close(); return; }
  else if (d.bestrole) { const b = bestRoles(d.bestrole); if (b) setRole(d.bestrole, b.r.id); }
  else if (d.rolefit) { const k = d.rolefit, r = roleNow(k); if (r) { const old = st.builds[k]; setRole(k, r.id); if (old) (st.kept[k] ||= {}).usual ||= old; st.builds[k] = recommended(k); } }
  else if ('infox' in d) { $('#info').close(); return; }
  else if (d.cons) st.cons[d.ck] = +d.cons;
  else if (d.unown) { delete st.own[d.unown]; $('#info').close(); }
  else if ('choosex' in d) { $('#choose').close(); return; }
  else if (d.put) { putChar(d.put, slotAt); $('#choose').close(); }
  else if ('cclose' in d) { cmp = null; drawCmp(); return; }
  else if (d.cuse) { st.team[cmp.i] = d.cuse; st.lock[cmp.i] = true; sel = cmp.i; if (cmp.main) st.main = d.cuse; }
  else if (d.mainSlot) { const i = +d.mainSlot, k = st.team[i]; if (st.main === k) st.main = null; else { swapBuild(k, 'main'); st.main = k; st.lock[i] = true; } sel = i; seenTeams.clear(); }
  else if (d.mode) { st.mode = d.mode; st.ti = 0; sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (d.diff) { st.diff = d.diff; sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (d.which) { st.which[st.mode] = d.which; st.ti = 0; sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (d.ti) { st.ti = +d.ti; sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (b.id === 'wipeAll') { const s = squads(); wiped = {at: s, was: JSON.parse(JSON.stringify(s))}; s.forEach(q => Object.assign(q, emptySq(), {main: null})); sel = 0; }
  else if (b.id === 'unwipe') { if (wiped) wiped.at.forEach((q, i) => Object.assign(q, {main: null}, wiped.was[i])); wiped = null; }
  else if (b.id === 'planAll') {
    b.textContent = 'Working…'; b.disabled = true;
    setTimeout(() => { const m = planAll(); $('#status').className = m ? 'bad' : ''; $('#status').textContent = m; save(); draw(); }, 30); return;
  }
  else if (d.tier) { st.tier = d.tier; seenTeams.clear(); }
  else if (d.sel) sel = +d.sel;
  else if (d.lock) { st.lock[d.lock] = !st.lock[d.lock]; if (!st.lock[d.lock] && st.main === st.team[d.lock]) st.main = null; }
  else if (d.rm) { st.team[d.rm] = null; st.lock[d.rm] = false; if (!st.team[sel]) sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (d.mysort) st.mySort = d.mysort;
  else if (d.fav) { st.fav[d.fav] ? delete st.fav[d.fav] : st.fav[d.fav] = 1; }
  else if (d.own) { st.own[d.own] ? delete st.own[d.own] : st.own[d.own] = 1; }
  else if (d.el) { elF = elF === d.el ? '' : d.el; drawRoster(); $('#roster').scrollTop = 0; return; }
  else if (d.show) { showF = d.show; drawRoster(); $('#roster').scrollTop = 0; return; }
  else if (b.id === 'markAll') { const off = shown.every(k => st.own[k]); shown.forEach(k => { if (off) delete st.own[k]; else st.own[k] = 1; }); }
  else if (b.id === 'markDone') { $('#choose').close(); return; }
  else if (b.id === 'markStart') { marking = true; showF = 'all'; $('#mine').close(); openChoose(); return; }
  else if (b.id === 'allMine') { $('#goodMsg').textContent = ''; $('#mine').showModal(); return; }
  else if (b.id === 'mineX') { $('#mine').close(); return; }
  else if (b.id === 'goodGo') { takeGood($('#goodText').value); return; }
  else if (d.use) { const k = st.team[sel]; st.builds[k] = recommended(k, d.use === 'free'); if (d.use === 'best' && hasSig(k)) st.builds[k].w = C[k].best; }
  else if (b.id === 'addW') { wtype = C[st.team[sel]].wt; $('#wq').value = ''; wkeep = null; $('#wdlg').showModal(); drawWeapons(); $('#wlist').scrollTop = 0; return; }
  else if ('wdx' in d) { $('#wdlg').close(); return; }
  else if (d.wt) { wtype = d.wt; drawWeapons(); $('#wlist').scrollTop = 0; return; }
  else if (d.wown) { st.wp[d.wown] ? delete st.wp[d.wown] : st.wp[d.wown] = 1; save(); draw(); document.querySelector(`[data-wown="${d.wown}"]`)?.focus(); return; }
  else if (d.load) { const s = st.saved[d.load]; if (!reuse()) squads().forEach(q => { if (q !== cur()) q.team = q.team.map((k, i) => s.team.includes(k) ? (q.lock[i] = false, null) : k); }); st.team = s.team.map(k => C[k] ? k : null); st.main = C[s.main] ? s.main : null; s.team.forEach(k => { if (k) s.role?.[k] ? st.role[k] = s.role[k] : delete st.role[k]; }); st.lock = s.team.map(Boolean); Object.assign(st.builds, structuredClone(s.builds)); sel = Math.max(0, st.team.findIndex(Boolean)); }
  else if (d.del) st.saved.splice(+d.del, 1);
  else if (b.id === 'clear') { st.team = [null, null, null, null]; st.lock = [false, false, false, false]; sel = 0; }
  else if (b.id === 'fill') {
    const full = st.team.every(Boolean), keep = st.team.map((k, i) => k && (!full || st.lock[i]) ? k : null), base = keep.filter(Boolean), id = x => [...x].sort().join();
    if (full) seenTeams.add(id(st.team));
    const options = complete(base); let found = options.find(x => !seenTeams.has(id(x[0])));
    if (!found) { seenTeams.clear(); found = options[0]; }
    if (found) { const add = found[0].slice(base.length); st.team = keep.map(k => k || add.shift()); seenTeams.add(id(st.team)); $('#status').textContent = ''; }
    else { $('#status').className = 'bad'; $('#status').textContent = 'Not enough characters to choose from. Mark more as owned, untick “Only suggest characters I own”, or switch to Premium.'; }
  } else return;
  save(); draw();
});
document.addEventListener('change', ev => {
  const e = ev.target, v = e.value;
  if (e.dataset.wr) { wish.rows[+e.dataset.wr].off = !e.checked; const n = wish.rows.filter(r => !r.off).length; $('#wishAdd').textContent = `Add ${n}`; $('#wishAdd').disabled = !n; return; }
  if (e.id === 'wishFile') { if (e.files[0]) takeWish(e.files[0]); return; }
  if (e.dataset.cside) { cmp[e.dataset.cside] = v; drawCmp(); $(`[data-cside=${e.dataset.cside}]`).focus(); return; }
  if (e.dataset.role) { setRole(e.dataset.role, v); save(); draw(); document.querySelector(`[data-role="${e.dataset.role}"]`)?.focus(); return; }
  if (e.id === 'srv') st.srv = v;
  else if (e.id === 'ownedOnly') st.ownedOnly = e.checked;
  else if (e.id === 'bw') setBuild(b => b.w = v);
  else if (e.id === 'mw') { if (!v) return; if (v === 'imp') st.builds[st.team[sel]] = fromImport(st.team[sel]); else setBuild(b => { b.w = v; b.ref = st.wp[v]; }); }
  else if (e.dataset.wref) { const id = e.dataset.wref, k = st.team[sel]; st.wp[id] = +v; if (k && st.builds[k]?.w === id) st.builds[k].ref = +v; save(); draw(); document.querySelector(`[data-wref="${id}"]`)?.focus(); return; }
  else if (e.id === 'bref') setBuild(b => b.ref = +v);
  else if (e.id === 'bs1') setBuild(b => { if (b.s1 === b.s2) b.s2 = v; b.s1 = v; });
  else if (e.id === 'bs2') setBuild(b => b.s2 = v);
  else if (e.dataset.main) setBuild(b => b.m[+e.dataset.main] = v);
  else return;
  save(); draw(); if (e.id) document.getElementById(e.id)?.focus();
});
function takeGood(text) {
  const m = $('#goodMsg');
  try { const s = importGood(text); $('#goodText').value = ''; marking = false; showF = 'own'; $('#mine').close(); $('#status').className = ''; $('#status').textContent = s; draw(); }
  catch (e) { m.className = 'small low'; m.textContent = e.message; }
}
$('#good').addEventListener('change', async e => { const f = e.target.files[0]; if (f) takeGood(await f.text()); e.target.value = ''; });
$('#q').addEventListener('input', drawRoster);
$('#wq').addEventListener('input', drawWeapons);
$('#wdlg').addEventListener('click', e => { if (e.target.id === 'wdlg') e.target.close(); });
$('#wish').addEventListener('click', e => { if (e.target.id === 'wish') e.target.close(); });
$('#fast').addEventListener('click', e => { if (e.target.id === 'fast') e.target.close(); });
$('#info').addEventListener('click', e => { if (e.target.id === 'info') e.target.close(); });
document.addEventListener('toggle', e => { if (e.target.id === 'consBox') consOpen = e.target.open; }, true);
$('#choose').addEventListener('close', () => { if (marking) { marking = false; showF = 'own'; } });
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (e.target.value.trim()) $('#roster [data-put]:not(:disabled)')?.click(); } });
$('#choose').addEventListener('click', e => { if (e.target.id === 'choose') e.target.close(); });
$('#uidForm').addEventListener('submit', ev => {
  ev.preventDefault(); const u = $('#uid').value.trim();
  if (!/^\d{9,10}$/.test(u)) { $('#status').className = 'bad'; $('#status').textContent = 'A UID is 9 or 10 digits. It is in the corner of your game screen.'; return; }
  importUid(u);
});
$('#saveForm').addEventListener('submit', ev => {
  ev.preventDefault(); const t = st.team.filter(Boolean); if (!t.length) return;
  const name = $('#saveName').value.trim() || t.map(k => nm(k).split(' ').pop()).join(', '), at = st.saved.findIndex(s => s.name === name);
  const rec = {name, main: st.main || null, role: Object.fromEntries(t.filter(k => st.role[k]).map(k => [k, st.role[k]])), team: [...st.team], builds: Object.fromEntries(t.map(k => [k, structuredClone(buildOf(k))]))};
  at >= 0 ? st.saved[at] = rec : st.saved.push(rec); $('#saveName').value = ''; save(); draw();
});
$('#uid').value = st.uid;
sel = Math.max(0, st.team.findIndex(Boolean));
draw(); loadEndgame(); loadProf();
if (fileTs > (st.ts || 0) - 1 && fileTs > 0) keep();
else if (localStorage.getItem(KEY)) { st.ts ||= Date.now(); keep(); push(); }
addEventListener('focus', sync);
// New characters are looked up in the background. If one turned up since this page opened, offer to show them.
async function lookNew() {
  try {
    const r = await fetch('/api/new'); if (!r.ok) return;
    const d = await r.json(), got = Object.keys(d).filter(k => !C[k]).map(k => d[k]), el = $('#newbar');
    if (got.length) { el.innerHTML = `<span>New in the game: <b>${esc(list(got))}</b></span> <button id="newGo">Add to the builder</button>`; el.hidden = false; $('#newGo').onclick = () => location.reload(); }
  } catch {}
}
lookNew(); setInterval(lookNew, 6 * 3600e3);
$('#seq').addEventListener('click', async e => {
  if (e.target.id !== 'copySeq') return;
  const b = e.target, txt = codeLine(sequence(st.team.filter(Boolean)));
  try { await navigator.clipboard.writeText(txt); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
});
