const $=id=>document.getElementById(id); const slots=['HEAD','NECK','SHOULDER','BACK','CHEST','WRIST','HANDS','WAIST','LEGS','FEET','FINGER_1','FINGER_2','TRINKET_1','TRINKET_2','MAIN_HAND'];
const colors = {
    Druid:   '#ff9a45',
    Paladin: '#f0a3c6',
    Priest:  '#eeeeee',
    Warrior: '#c79c6e',
    Mage:    '#70cbea',
    Rogue:   '#f7df76',
    Hunter:  '#ABD473',
    Warlock: '#9482C9',
    Shaman:  '#0070DE'
};
const officers = ['candi', 'beaf', 'singhorn', 'loki'];
const demoRules={Tank:{HEAD:{preferred:[101],alternatives:[102],enchant:true},CHEST:{preferred:[105],enchant:true},MAIN_HAND:{preferred:[109]}},Healer:{HEAD:{preferred:[201],enchant:true},CHEST:{preferred:[205],enchant:true}},DPS:{HEAD:{preferred:[301],alternatives:[302],enchant:true},CHEST:{preferred:[305],enchant:true}}};
let previousRules = null;
let rules=JSON.parse(localStorage.getItem('greedRules')||'null')||demoRules;let live=false;let selected=null;
const demo=(name,cls,role,n)=>({name,cls,role,level:60,slug:name.toLowerCase(),items:slots.map((slot,i)=>({slot,id:(role==='Tank'?100:role==='Healer'?200:300)+i+1,name:'Demo '+slot.toLowerCase().replaceAll('_',' '),enchanted:i%3!==n})).filter((_,i)=>!(n===2&&i===5)),demo:true});
let members=[demo('Example tank','Druid','Tank',0),demo('Example healer','Priest','Healer',1),demo('Example mage','Mage','DPS',2),demo('Example paladin','Paladin','Tank',1)];
function guideFor(profile) {
  return Object.hasOwn(foreverPreRaid, profile) ? foreverPreRaid[profile] : null;
}

const pendingGuides = new Set();
async function updateGuide(name) {
  const guide = guideFor(name);
  if (!guide || pendingGuides.has(name) || Date.now() < (guide.retryAt || 0) * 1000) return;
  pendingGuides.add(name);
  try {
    const result = await get('/api/bis/' + encodeURIComponent(name));
    if (result.items) {
      guide.items = result.items;
      guide.choices = result.choices || {};
    }
    if (result.checked) guide.checked = result.checked;
    guide.stale = Boolean(result.stale);
    guide.retryAt = result.retryAt;
  } catch {
    guide.stale = true;
    guide.retryAt = Date.now() / 1000 + 300;
  } finally {
    pendingGuides.delete(name);
  }
  if ($('guideSelect').value === name) drawGuideList();
  render();
  if (selected?.spec === name) drawDetail(selected);
}

function guideTargets(member, guide) {
  if (!guide) return {};
  const targets = {};
  for (const [slot, name] of Object.entries(guide.items)) {
    targets[slot] = guide.choices?.[slot] || [{name, id:guide.sourceItemIds?.[name], alternative:false}];
  }
  const items = Object.fromEntries((member.items || []).map(item => [item.slot, item]));
  if (items.RELIC && !items.RANGED && targets.RANGED) {
    targets.RELIC = targets.RANGED;
    delete targets.RANGED;
  }
  // Ring and trinket positions can be reversed in the character sheet.
  for (const prefix of ['FINGER', 'TRINKET']) {
    const first = prefix + '_1', second = prefix + '_2';
    if (targets[first] && targets[second]) {
      const score = (slot, options) => {
        const match = matchingChoice(items[slot], options);
        return match ? (match.alternative ? 1 : 3) : 0;
      };
      const normal = score(first, targets[first]) + score(second, targets[second]);
      const swapped = score(first, targets[second]) + score(second, targets[first]);
      if (swapped > normal) [targets[first], targets[second]] = [targets[second], targets[first]];
    }
  }
  return targets;
}

function matchingChoice(item, options) {
  if (!item || !options) return null;
  return options.find(choice => Number.isInteger(choice.id) && Number.isInteger(item.id)
    ? choice.id === item.id : choice.name === item.name);
}

function audit(m) {
  if (!m.items) return [];
  const policy = rules[m.spec] || rules[m.role] || {};
  const targets = guideTargets(m, guideFor(m.spec));
  const visible = new Set([...slots, ...Object.keys(targets), ...m.items.map(item => item.slot).filter(Boolean)]);
  return Array.from(visible, slot => {
    const item = m.items.find(i => i.slot === slot);
    // Automatically pass cosmetic equipment slots
if (['SHIRT', 'TABARD'].includes(slot)) {
    return {
        slot,
        item,
        target: null,
        state: 'pass',
        findings: ['Cosmetic slot - automatically passed']
    };
}
    const rule = policy[slot];
    const target = targets[slot];
    const match = matchingChoice(item, target);
    const findings = [];
    let state = 'unknown';
    if (!item) {
      state = m.demo ? 'issue' : 'unknown';
      findings.push(m.demo ? 'Empty standard slot' : 'Slot not returned');
    } else {
      if (rule?.preferred?.includes(item.id)) {
        state = 'pass'; findings.push('Guild preferred item');
      } else if (rule?.alternatives?.includes(item.id)) {
        state = 'pass'; findings.push('Guild alternative');
      } else if (match && !rule?.preferred?.length && !rule?.alternatives?.length) {
        state = 'pass'; findings.push(match.alternative ? 'WoWTBC.GG alternative' : 'WoWTBC.GG primary pick');
      } else {
        findings.push(rule ? 'Item not classified by guild rule' : target ? 'Other equipped item' : 'No configured rule');
      }
      if (rule?.enchant) {
        if (item.enchanted === false) {state = 'issue'; findings.push('Required enchant missing');}
        else if (item.enchanted == null) {state = 'unknown'; findings.push('Enchant data unknown');}
        else findings.push('Enchant present');
      }
    }
    return {slot, item, target, state, findings};
  });
}
function el(tag,txt,cls){const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e}function cell(row,txt,cls){const c=el('td',txt,cls);row.append(c);return c}
function formatGuildRank(rank) {
  if (Number.isInteger(rank) && rank >= 0) return String(rank);
  if (typeof rank === 'string' && rank.trim()) return rank.trim();
  return 'Unavailable';
}
function discordRank(m) {
  return m.discord?.rank || (m.discord ? 'Unavailable' : 'Unlinked');
}

function updateFilter(id, title, values, format = value => value) {
  const select = $(id);
  const old = select.value;
  select.replaceChildren(new Option(title, ''));
  for (const value of [...new Set(values)].sort((a,b) => a.localeCompare(b, undefined, {numeric:true}))) {
    select.add(new Option(format(value), value));
  }
  select.value = values.includes(old) ? old : '';
}

function filteredMembers() {
  updateFilter('discordRankFilter', 'All Discord ranks', members.map(discordRank),
    rank => rank === 'Recruit' ? 'Recruit / Trial' : rank);
  updateFilter('wowRankFilter', 'All WoW ranks', members.map(m => formatGuildRank(m.guildRank)),
    rank => /^\d+$/.test(rank) ? 'Rank ' + rank : rank);
  updateFilter('classFilter', 'All classes', members.map(m => m.cls));
  const query = $('search').value.trim().toLowerCase();
  const result = members.filter(m =>
    (m.name + ' ' + m.cls).toLowerCase().includes(query) &&
    ($('filter').value === 'All roles' || m.role === $('filter').value) &&
    (!$('discordRankFilter').value || discordRank(m) === $('discordRankFilter').value) &&
    (!$('wowRankFilter').value || formatGuildRank(m.guildRank) === $('wowRankFilter').value) &&
    (!$('classFilter').value || m.cls === $('classFilter').value));
  $('memberCount').textContent = result.length + ' of ' + members.length + ' characters';
  return result;
}

for (const id of ['discordRankFilter','wowRankFilter','classFilter']) $(id).onchange = render;
$('clearFilters').onclick = () => {
  for (const id of ['discordRankFilter','wowRankFilter','classFilter','search']) $(id).value = '';
  $('filter').value = 'All roles';
  render();
};
function render() {
  const audits = members.flatMap(audit);
  const metrics = [
    ['Level 60 characters', members.length],
    ['Equipment loaded', members.filter(m => m.items).length],
    ['Known issues', audits.filter(a => a.state === 'issue').length],
    ['Unreviewed slots', audits.filter(a => a.state === 'unknown').length]
  ];
  $('metrics').replaceChildren(...metrics.map(([label, count]) => {
    const card = el('div', '', 'metric');
    card.append(el('small', label), el('strong', count));
    return card;
  }));
  $('rows').replaceChildren();
  filteredMembers().forEach(m=>{let a=audit(m),n=a.filter(x=>x.state==='issue').length,reviewed=a.filter(x=>x.state!=='unknown').length;let row=el('tr','');let c=cell(row,m.name);c.style.color=colors[m.cls]||'#eee';if (officers.includes(m.name.trim().toLowerCase().split(/\s+/)[0])) {
    const officer = document.createElement('span');
    officer.textContent = ' (Officer)';
    officer.style.color = '#D4AF37';
    officer.style.fontSize = '11px';
    officer.style.fontWeight = '500';
    officer.style.marginLeft = '6px';
    c.append(officer);
}c.append(el('small',m.cls+' • Level '+m.level));cell(row,formatGuildRank(m.guildRank));cell(row,m.discord?.rank || (m.discord ? 'Unavailable' : 'Unlinked'));cell(row,m.role);cell(row,m.items?reviewed+'/'+a.length:'Not loaded');cell(row,m.items?n:'Unknown',n?'warn':'muted');cell(row,!m.items?'Not checked':n?'Needs attention':reviewed===a.length?'Rules passed':'Incomplete review',n?'warn':'muted');let b=el('button','Inspect');b.dataset.character=m.slug;b.onclick=()=>inspect(m);cell(row,'').append(b);$('rows').append(row)})}
function slotLabel(type) {
  const aliases = {FINGER_1:'Ring 1', FINGER_2:'Ring 2', TRINKET_1:'Trinket 1', TRINKET_2:'Trinket 2'};
  if (aliases[type]) return aliases[type];
  const words = type.toLowerCase().replaceAll('_', ' ');
  return words[0].toUpperCase() + words.slice(1);
}

function equipmentItem(row) {
  const localized = value => typeof value === 'string' ? value : value?.en_GB || value?.en_US;
  const lines = [];
  if (Number.isFinite(row.armor?.value)) lines.push(row.armor.value + ' Armor');
  for (const stat of row.stats || []) {
    const label = localized(stat.display?.display_string) || localized(stat.type?.name);
    if (label) lines.push(localized(stat.display?.display_string) || [stat.value, label].join(' '));
  }
  for (const enchant of row.enchantments || []) {
    const label = localized(enchant.display_string);
    if (label) lines.push(label);
  }
  return {
    slot: row.slot?.type,
    id: row.item?.id,
    name: localized(row.name) || localized(row.item?.name) || 'Unnamed item',
    quality: row.quality?.type,
    level: row.level?.value,
    lines,
    enchanted: Array.isArray(row.enchantments) ? row.enchantments.length > 0 : null
  };
}

let previewNumber = 0;
function itemPreview(trigger, column, item, details, loadDetails) {
  const tip = el('div', '', 'item-tooltip');
  tip.popover = 'manual';
  tip.id = 'gear-preview-' + ++previewNumber;
  tip.setAttribute('role','tooltip');
  trigger.setAttribute('aria-describedby',tip.id);
  tip.append(el('strong',item.name));
  if (item.slot) tip.append(el('div',slotLabel(item.slot)));
  if (details.length) tip.append(el('div',details.join(' · ')));
  for (const line of item.lines || []) tip.append(el('div',line,'item-stat'));
  column.append(tip);
  function position() {
    const box = trigger.getBoundingClientRect();
    const left = Math.max(4, Math.min(box.left, innerWidth-tip.offsetWidth-5));
    const top = box.bottom+tip.offsetHeight+6 <= innerHeight ? box.bottom+5 : Math.max(4,box.top-tip.offsetHeight-5);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  let loading = false;
  let timer;
  function show() {
    if (!tip.showPopover) return;
    tip.showPopover();
    position();
    clearTimeout(timer);
    if (!loadDetails || loading) return;
    timer = setTimeout(async () => {
      loading = true;
      try {
        await loadDetails(tip);
        loadDetails = null;
      } catch {
        tip.querySelector('.preview-status').textContent = 'Preview unavailable. Open the item on Wowhead.';
      } finally {
        loading = false;
        if (tip.matches(':popover-open')) position();
      }
    }, 250);
  }
  const hide = () => { clearTimeout(timer); tip.hidePopover?.(); };
  trigger.addEventListener('mouseenter',show);
  trigger.addEventListener('focus',show);
  trigger.addEventListener('mouseleave',hide);
  trigger.addEventListener('blur',hide);
  trigger.addEventListener('keydown',event => { if (event.key === 'Escape') hide(); });
}

function showEquippedItem(row, item, demo) {
  if (!item) return cell(row, demo ? 'Empty' : 'Not returned', 'muted');
  const column = cell(row, '');
  const details = [];
  if (item.quality) {
    details.push(slotLabel(item.quality));
    column.dataset.quality = item.quality;
  }
  if (Number.isInteger(item.level)) details.push('Item level ' + item.level);
  if (Number.isInteger(item.id)) details.push('ID ' + item.id);
  const linked = !demo && Number.isSafeInteger(item.id) && item.id > 0;
  const trigger = el(linked ? 'a' : 'span', item.name, 'gear-item');
  if (linked) {
    trigger.href = 'https://www.wowhead.com/forever/item=' + item.id;
    trigger.target = '_blank';
    trigger.rel = 'noopener noreferrer';
    const icon = document.createElement('img');
    icon.alt = '';
    icon.loading = 'lazy';
    icon.width = icon.height = 32;
    icon.onerror = () => icon.remove();
    icon.src = '/api/item-icon/' + item.id;
    trigger.prepend(icon);
  } else {
    trigger.tabIndex = 0;
  }
  column.append(trigger);
  itemPreview(trigger,column,item,details);
  if (details.length) column.append(el('small', details.join(' · ')));
}
const characterDialog = $('characterDialog');

function closeCharacter() {
  if (!characterDialog.open) return;
  const slug = selected?.slug;
  selected = null;
  characterDialog.close();
  const opener = Array.from($('rows').querySelectorAll('button'))
    .find(button => button.dataset.character === slug);
  (opener || $('search')).focus({preventScroll:true});
}

$('closeCharacter').onclick = closeCharacter;
characterDialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeCharacter();
});
characterDialog.addEventListener('click', event => {
  if (event.target !== characterDialog) return;
  const bounds = characterDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closeCharacter();
});

async function inspect(m) {
  selected = m;
  updateGuide(m.spec);
  $('characterTitle').textContent = m.name + ' / ' + m.cls;
  drawDetail(m);
  if (!characterDialog.open) characterDialog.showModal();
  $('detail').scrollTop = 0;
  if (m.items || !live || m.loadingEquipment) return;
  m.loadingEquipment = true;
  try {
    const data = await get('/api/equipment/' + encodeURIComponent(m.slug));
    if (!Array.isArray(data.equipped_items)) throw Error('Missing equipment array');
    m.items = data.equipped_items.map(equipmentItem);
    render();
    drawDetail(m);
  } catch (error) {
    if (selected === m) {
      const status = $('equipmentStatus');
      if (status) status.textContent = 'Could not load equipment. ' + error.message;
    }
  } finally {
    m.loadingEquipment = false;
  }
}
let discordChoices = null;

function discordPicker(m) {
  const label = el('label', 'Discord member ');
  const select = el('select', '');
  label.append(select);
  const automatic = m.discordLink === 'auto' && m.discord ? ' (' + m.discord.name + ')' : '';
  select.add(new Option('Automatic name match' + automatic, 'auto'));
  select.add(new Option('Keep unlinked', 'unlinked'));
  for (const member of discordChoices) {
    select.add(new Option(member.name + ' (' + member.id + ')', member.id));
  }
  if (m.discordLink && !Array.from(select.options).some(option => option.value === m.discordLink)) {
    select.add(new Option('Previously linked member (' + m.discordLink + ')', m.discordLink));
  }
  select.value = m.discordLink || 'auto';
  select.disabled = Boolean(m.savingLink);
  select.onchange = async () => {
    select.disabled = true;
    m.savingLink = true;
    try {
      const response = await fetch('/api/discord-link', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({character: m.name, selection: select.value})
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Could not save Discord link.');
      m.discord = result.member.discord;
      m.discordLink = result.member.discordLink;
      m.role = localStorage.getItem('role:' + m.slug) || m.discord?.role || 'Unassigned';
      $('notice').textContent = result.status;
      render();
    } catch (error) {
      $('notice').textContent = error.message;
    } finally {
      m.savingLink = false;
      drawDetail(m);
    }
  };
  return label;
}
function specPicker(m) {
  const box = el('label', 'Specialization ');
  const select = el('select', '');
  select.add(new Option('Use role defaults', ''));
  const specs = Object.keys(foreverPreRaid).filter(name => foreverPreRaid[name].class === m.cls);
  const known = new Set([...specs, ...Object.keys(rules).filter(name => !guideFor(name)), m.spec]);
  for (const name of known) if (name) select.add(new Option(name,name));
  const custom = '__custom_spec__';
  select.add(new Option('Enter custom specialization', custom));
  select.value = m.spec || '';
  const input = el('input', '');
  input.hidden = true;
  input.placeholder = 'Custom specialization';
  input.setAttribute('aria-label','Custom specialization');
  function assign(name) {
    m.spec = name;
    updateGuide(name);
    localStorage.setItem('spec:' + m.slug, name);
    render();
    drawDetail(m);
  }
  select.onchange = () => {
    if (select.value !== custom) return assign(select.value);
    input.hidden = false;
    input.focus();
  };
  input.onchange = () => assign(input.value.trim());
  box.append(select, input);
  return box;
}

function guideSource(guide) {
  const link = el('a', 'WoWTBC.GG pre-raid guide');
  link.href = guide.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = 'guide-source';
  const box = el('div', '');
  const date = guide.checked ? new Date(guide.checked * 1000).toLocaleDateString() : '1 Dec 2026';
  const stamp = guide.checked ? 'Checked ' + date : 'Bundled list · ' + date;
  const status = guide.stale ? stamp + ' · Update unavailable' : stamp;
  box.append(link, el('small', status, 'guide-status'));
  return box;
}

function suggestionLink({name, id}) {
  const link = el('a', name, 'gear-item');
  if (Number.isSafeInteger(id) && id > 0) {
    link.href = 'https://www.wowhead.com/forever/item=' + id;
    link.title = 'Open ' + name + ' on Wowhead';
  } else {
    link.href = 'https://www.wowhead.com/forever/search?q=' + encodeURIComponent(name);
    link.title = 'Search Wowhead for ' + name;
  }
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (Number.isSafeInteger(id) && id > 0) {
    const wrapper = el('span', '');
    wrapper.append(link);
    itemPreview(link, wrapper, {name}, [], async tip => {
      const response = await fetch('/api/item-details/' + id, {headers:{'X-Greed-Audit':'item-preview'}});
      if (!response.ok) throw new Error('Item unavailable');
      const item = await response.json();
      const summary = [item.quality, item.subclass, item.inventoryType].filter(Boolean);
      if (item.itemLevel != null) summary.push('Item level ' + item.itemLevel);
      tip.querySelector('.preview-status').textContent = summary.join(' · ');
      for (const stat of item.stats || []) {
        tip.append(el('div', stat.stat + ' ' + stat.value, 'item-stat'));
      }
      if (item.dataNote) tip.append(el('small', item.dataNote));
    });
    wrapper.querySelector('.item-tooltip').append(el('div', 'Loading item details…', 'preview-status'));
    return wrapper;
  }
  return link;
}

function showSuggestions(container, choices) {
  if (!choices?.length) return;
  const primary = choices.find(item => !item.alternative);
  if (primary) container.append(suggestionLink(primary));
  const alternatives = choices.filter(item => item.alternative);
  if (!alternatives.length) return;
  const details = el('details', '', 'suggested-alternatives');
  details.append(el('summary', 'Alternatives (' + alternatives.length + ')'));
  const list = el('ul', '');
  for (const item of alternatives) {
    const row = el('li', '');
    row.append(suggestionLink(item));
    list.append(row);
  }
  details.append(list);
  container.append(details);
}

function drawDetail(m){if(selected!==m)return;let d=$('detail');d.replaceChildren();let h=el('div','','detailhead');let role=el('select','');['Unassigned','Tank','Healer','DPS'].forEach(x=>role.append(new Option(x,x)));if (live) {
  role.prepend(new Option('Automatic (' + (m.discord?.role || 'Unassigned') + ')', 'auto'));
}
const roleKey = 'role:' + m.slug;
role.value = live ? (localStorage.getItem(roleKey) || 'auto') : m.role;
role.onchange = () => {
  if (role.value === 'auto') {
    localStorage.removeItem(roleKey);
    m.role = m.discord?.role || 'Unassigned';
  } else {
    m.role = role.value;
    localStorage.setItem(roleKey, m.role);
  }
  render();
  drawDetail(m);
};role.setAttribute('aria-label','Combat role');h.append(role,specPicker(m));
const guide = guideFor(m.spec);
if (guide) h.append(guideSource(guide));
d.append(h);if(live && discordChoices)d.append(discordPicker(m));if(!m.items){const status=el('p','Loading equipment…');status.id='equipmentStatus';status.setAttribute('role','status');d.append(status);return}let t=el('table',''),head=el('tr','');['Slot','Equipped item',...(guide ? ['Pre-raid suggestion'] : []),'Result','Findings'].forEach(x=>head.append(el('th',x)));t.append(head);audit(m).forEach(a=>{let r=el('tr','');cell(r,slotLabel(a.slot));showEquippedItem(r,a.item,m.demo);if(guide)showSuggestions(cell(r,''),a.target);cell(r,a.state==='pass'?'Pass':a.state==='issue'?'Issue':'Unknown',a.state==='pass'?'ok':a.state==='issue'?'warn':'muted');cell(r,a.findings.join('; '));t.append(r)});let wrap=el('div','','tablewrap');wrap.append(t);d.append(wrap)}
async function get(path){let r=await fetch(path),d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d}
$('sync').onclick=async()=>{let b=$('sync');b.disabled=true;try{let d=await get('/api/roster');if(!Array.isArray(d.members))throw Error('Roster response has no members array');discordChoices=d.discordChoices?.slice().sort((a,b)=>a.name.localeCompare(b.name));members=d.members.filter(x=>x.character?.level===60).map(x=>{let c=x.character;let name=[c.name,c.surname].filter(Boolean).join(' '),slug=c.key?.href?.match(/\/character\/([^/?]+)/)?.[1]||name.toLowerCase().replaceAll(' ','-');return {name,slug,guildRank:x.rank,discord:x.discord,discordLink:x.discordLink,cls:c.playable_class?.name||({1:'Warrior',2:'Paladin',3:'Hunter',4:'Rogue',5:'Priest',7:'Shaman',8:'Mage',9:'Warlock',11:'Druid'}[c.playable_class?.id])||'Unknown',level:c.level,role:localStorage.getItem('role:'+slug)||x.discord?.role||'Unassigned',spec:localStorage.getItem('spec:'+slug)||'',items:null}});live=true;previousRules=d.itemRules??null;rules=previousRules??JSON.parse(localStorage.getItem('greedLiveRules')||'{}');refreshRuleEditor();$('ruleText').value=JSON.stringify(rules,null,2);$('mode').textContent='LIVE ROSTER';$('notice').textContent='Roster synced. Inspect a character to load equipment. Manage preferred items and alternatives in Audit rules. ' + (d.discordStatus || 'Restart the audit server to load Discord roles.');closeCharacter();render()}catch(e){$('notice').textContent=e.message+'; existing data retained.'}finally{b.disabled=false}};
$('search').oninput=render;$('filter').onchange=render;$('ruleText').value=JSON.stringify(rules,null,2);$('rulesNav').onclick=()=>{refreshRuleEditor();$('rules').hidden=false;$('roster').hidden=true;closeCharacter();$('rulesNav').classList.add('active');$('rosterNav').classList.remove('active')};$('rosterNav').onclick=()=>{$('rules').hidden=true;$('roster').hidden=false;$('rosterNav').classList.add('active');$('rulesNav').classList.remove('active')};render();

const ruleSlots = [...slots, 'OFF_HAND', 'RANGED', 'TABARD', 'SHIRT'];
$('ruleSlot').replaceChildren(...ruleSlots.map(slot => new Option(slotLabel(slot), slot)));

function refreshRuleEditor() {
  const profiles = new Set(['Tank','Healer','DPS', ...Object.keys(rules), ...Object.keys(foreverPreRaid)]);
  $('ruleProfiles').replaceChildren(...Array.from(profiles, name => new Option(name, name)));
  if (!$('ruleProfile').value) $('ruleProfile').value = 'Tank';
  const rule = Object.hasOwn(rules, $('ruleProfile').value.trim())
    ? rules[$('ruleProfile').value.trim()][$('ruleSlot').value] : null;
  $('preferredIds').value = (rule?.preferred || []).join(', ');
  $('alternativeIds').value = (rule?.alternatives || []).join(', ');
  $('requireEnchant').checked = Boolean(rule?.enchant);
  $('resetRules').hidden = live;
  $('ruleText').value = JSON.stringify(rules, null, 2);
}

function itemIds(input) {
  const parts = input.trim().split(/[\s,]+/).filter(Boolean);
  if (parts.some(id => !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0))
    throw Error('Enter positive numeric item IDs separated by commas.');
  return [...new Set(parts.map(Number))];
}

async function storeRules(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw Error('Expected rules object.');
  for (const [profile, policy] of Object.entries(candidate)) {
    if (!profile.trim() || !policy || typeof policy !== 'object' || Array.isArray(policy)) throw Error('Invalid profile.');
    for (const [slot, rule] of Object.entries(policy)) {
      if (!ruleSlots.includes(slot) || !rule || typeof rule !== 'object' || Array.isArray(rule)) throw Error('Invalid slot rule.');
      for (const key of ['preferred','alternatives']) {
        if (key in rule && (!Array.isArray(rule[key]) || rule[key].some(id => !Number.isSafeInteger(id) || id <= 0))) throw Error('Invalid item IDs.');
      }
      if ('enchant' in rule && typeof rule.enchant !== 'boolean') throw Error('Invalid enchant requirement.');
    }
  }
  if (live) {
    const response = await fetch('/api/item-rules', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({rules:candidate, previous:previousRules})
    });
    if (!response.ok) throw Error((await response.json()).error || 'Could not save rules.');
    previousRules = candidate;
  } else {
    localStorage.setItem('greedRules', JSON.stringify(candidate));
  }
  rules = candidate;
  refreshRuleEditor();
  render();
  if (selected) drawDetail(selected);
  $('ruleMsg').textContent = live ? 'Guild item rules saved.' : 'Demo rules saved in this browser.';
}

$('ruleProfile').onchange = refreshRuleEditor;
$('ruleSlot').onchange = refreshRuleEditor;
$('slotForm').onsubmit = async event => {
  event.preventDefault();
  try {
    const profile = $('ruleProfile').value.trim(), slot = $('ruleSlot').value;
    if (!profile) throw Error('Enter a role or specialization.');
    const policy = Object.hasOwn(rules,profile) ? rules[profile] : {};
    const rule = {...policy[slot], preferred:itemIds($('preferredIds').value),
      alternatives:itemIds($('alternativeIds').value), enchant:$('requireEnchant').checked};
    await storeRules({...rules, [profile]:{...policy,[slot]:rule}});
  } catch (error) { $('ruleMsg').textContent = error.message; }
};
$('saveRules').onclick = async () => {
  try { await storeRules(JSON.parse($('ruleText').value)); }
  catch (error) { $('ruleMsg').textContent = error.message; }
};
$('resetRules').onclick = () => storeRules(demoRules);
refreshRuleEditor();

async function loadRosterOnOpen() {
  try {
    const status = await get('/api/status');
    if (status.configured && !live && !$('sync').disabled) $('sync').click();
  } catch (error) {
    $('notice').textContent = 'Could not check the Blizzard connection. Use Sync Blizzard roster to retry.';
  }
}
loadRosterOnOpen();

const guideSelect = $('guideSelect');
guideSelect.add(new Option('Choose a specialization', ''));
for (const name of Object.keys(foreverPreRaid)) guideSelect.add(new Option(name, name));
function drawGuideList() {
  const panel = $('guideList');
  panel.replaceChildren();
  const guide = guideFor(guideSelect.value);
  if (!guide) return;
  const list = el('dl', '', 'guide-items');
  for (const [slot, name] of Object.entries(guide.items)) {
    const value = el('dd', '');
    showSuggestions(value, guide.choices?.[slot] || [{name, id:guide.sourceItemIds?.[name]}]);
    list.append(el('dt', slotLabel(slot)), value);
  }
  panel.append(guideSource(guide), list);
}
guideSelect.onchange = () => {
  drawGuideList();
  updateGuide(guideSelect.value);
};
