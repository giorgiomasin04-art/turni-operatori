const defaultProfile = { name: '', id: '' };
const seedShifts = [];

const DB_NAME = 'turni-archivio';
const DB_VERSION = 1;
let db;
let profile = defaultProfile;
let shifts = [];
let selectedPerson = '';
let cursor = new Date(2026, 11, 1);
const $ = (id) => document.getElementById(id);
const dialogs = { day: $('dayDialog'), import: $('importDialog'), profile: $('profileDialog') };

function normalizeName(value) { return (value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('it'); }
function personKey(shift) { return shift.personId || (shift.matricola ? `m:${String(shift.matricola).trim()}` : `n:${normalizeName(shift.name)}`); }
function normalizeShift(shift) {
  const name = (shift.name || '').trim();
  const isCurrentProfile = normalizeName(name) === normalizeName(profile.name) && Boolean(profile.id);
  const matricola = isCurrentProfile ? String(profile.id).trim() : String(shift.matricola || '').trim();
  const clean = { ...shift, name, matricola, code:(shift.code || 'Servizio').trim(), start:(shift.start || '').trim(), end:(shift.end || '').trim(), service:(shift.service || '').trim() };
  return { ...clean, personId:isCurrentProfile ? `m:${matricola}` : personKey(clean) };
}
function shiftKey(shift) { return [personKey(shift), shift.date, shift.code, shift.start, shift.end, normalize(shift.service)].join('|'); }
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => { const database = request.result; if (!database.objectStoreNames.contains('state')) database.createObjectStore('state'); if (!database.objectStoreNames.contains('files')) database.createObjectStore('files', { keyPath:'id', autoIncrement:true }); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
function dbRequest(store, method, value, key) {
  return new Promise((resolve, reject) => { const request = db.transaction(store, method === 'get' || method === 'getAll' ? 'readonly' : 'readwrite').objectStore(store)[method](...(key === undefined ? [value] : [value, key])); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
async function loadAppState() {
  try {
    db = await openDatabase();
    const stored = await dbRequest('state', 'get', 'app');
    if (stored) { profile = stored.profile || defaultProfile; shifts = (stored.shifts || seedShifts).map(normalizeShift); selectedPerson = stored.selectedPerson || selectedPerson; return; }
    const legacyProfile = JSON.parse(localStorage.getItem('turni-profile') || 'null');
    const legacyShifts = JSON.parse(localStorage.getItem('turni-shifts') || 'null');
    profile = legacyProfile || defaultProfile; shifts = (legacyShifts || seedShifts).map(normalizeShift); selectedPerson = localStorage.getItem('turni-selected-person') || selectedPerson;
    await save();
  } catch { profile = JSON.parse(localStorage.getItem('turni-profile') || 'null') || defaultProfile; shifts = (JSON.parse(localStorage.getItem('turni-shifts') || 'null') || seedShifts).map(normalizeShift); }
}
async function save() {
  const state = { profile, shifts, selectedPerson };
  if (db) { await dbRequest('state', 'put', state, 'app'); }
  else { localStorage.setItem('turni-profile', JSON.stringify(profile)); localStorage.setItem('turni-shifts', JSON.stringify(shifts)); localStorage.setItem('turni-selected-person', selectedPerson); }
}
function iso(year, month, day) { return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`; }
function colorFor(shift) { if (!shift.start) return shift.code.toLowerCase().includes('riposo') ? 'var(--off)' : 'var(--green)'; const h = Number(shift.start.slice(0, 2)); if (h >= 20 || h < 6) return 'var(--night)'; if (h >= 14) return 'var(--evening)'; if (h >= 10) return 'var(--afternoon)'; return shift.end >= '16:00' ? 'var(--long)' : 'var(--morning)'; }
function displayCode(shift) { return shift.code === 'Servizio' ? 'Servizio' : shift.code; }
function getPeople() { const people = new Map(); shifts.forEach(shift => { const id = personKey(shift); if (!people.has(id)) people.set(id, { id, name:shift.name || 'Operatore senza nome', matricola:shift.matricola }); }); return [...people.values()].sort((a,b) => a.name.localeCompare(b.name, 'it')); }
function resolveSelectedPerson(people) { if (people.some(person => person.id === selectedPerson)) return; const legacy = people.find(person => normalizeName(person.name) === normalizeName(selectedPerson)); const mine = people.find(person => person.matricola === profile.id || normalizeName(person.name) === normalizeName(profile.name)); selectedPerson = (legacy || mine || people[0] || { id:personKey(profile) }).id; }
function render() {
  const people = getPeople(); resolveSelectedPerson(people);
  $('personSelect').replaceChildren(...people.map(person => { const option = document.createElement('option'); option.value = person.id; option.textContent = person.matricola ? `${person.name} (${person.matricola})` : person.name; option.selected = person.id === selectedPerson; return option; }));
  $('monthTitle').textContent = cursor.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const year = cursor.getFullYear(), month = cursor.getMonth(), monthPrefix = `${year}-${String(month + 1).padStart(2,'0')}`;
  const days = new Date(year, month + 1, 0).getDate(), first = (new Date(year, month, 1).getDay() + 6) % 7;
  const mine = shifts.filter(shift => personKey(shift) === selectedPerson && shift.date.startsWith(monthPrefix));
  const worked = mine.filter(shift => shift.start).length, rest = mine.filter(shift => /riposo|recupero/i.test(shift.code)).length;
  $('summary').innerHTML = `<div class="summary-card"><b>${worked}</b><span>turni con orario</span></div><div class="summary-card light"><b>${rest}</b><span>riposi e recuperi</span></div>`;
  $('calendar').innerHTML = '';
  for (let i = 0; i < first; i++) $('calendar').insertAdjacentHTML('beforeend','<div class="day empty"></div>');
  for (let day = 1; day <= days; day++) {
    const date = iso(year, month, day), daily = mine.filter(shift => shift.date === date).sort((a,b) => (a.start || '99:99').localeCompare(b.start || '99:99'));
    const today = iso(new Date().getFullYear(),new Date().getMonth(),new Date().getDate()) === date, primary = daily[0];
    const button = document.createElement('button'); button.className = `day ${primary && !primary.start ? 'off':''} ${today ? 'today':''}`;
    const colors = daily.map(colorFor); const fill = colors.length > 1 ? `linear-gradient(90deg, ${colors.map((color,index) => `${color} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`).join(', ')})` : colors[0];
    button.innerHTML = `<span class="day-number">${day}</span>${primary ? `<span class="shift-dot" style="background:${fill}"></span><span class="shift-label">${displayCode(primary)}${daily.length > 1 ? ` +${daily.length - 1}` : ''}</span>`:''}`;
    if (daily.length) button.addEventListener('click', () => openDay(daily));
    $('calendar').appendChild(button);
  }
  const legend = [['Mattina','var(--morning)'],['Lungo','var(--long)'],['Pomeriggio','var(--afternoon)'],['Serale','var(--evening)'],['Notte','var(--night)'],['Riposo','var(--off)']];
  $('legendItems').innerHTML = legend.map(([name,color]) => `<span class="legend-item"><i style="background:${color}"></i>${name}</span>`).join('');
}
function normalize(value) { return (value || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function dutyType(value) { return normalize(value).replace(/\d+/g, ''); }
function sameHours(a, b) { return Boolean(a.start && a.end && b.start && b.end && a.start === b.start && a.end === b.end); }
function sameShiftType(a, b) {
  if (a.service && b.service) return dutyType(a.service) === dutyType(b.service);
  return Boolean(a.code && a.code !== 'Servizio' && a.code === b.code);
}
function isCoworker(candidate, daily) { return daily.some(shift => sameHours(shift, candidate) && sameShiftType(shift, candidate)); }
function openDay(daily) {
  const date = daily[0].date, ownKey = personKey(daily[0]);
  const coworkers = shifts.filter(shift => shift.date === date && personKey(shift) !== ownKey && isCoworker(shift, daily)).filter((shift, index, list) => index === list.findIndex(other => shiftKey(other) === shiftKey(shift)));
  const when = new Date(`${date}T12:00:00`).toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long'});
  const cards = daily.map(shift => `<div class="shift-detail" style="background:${colorFor(shift)}"><h3>${displayCode(shift)}</h3><p><b>${shift.start ? `${shift.start} - ${shift.end}` : 'Orario non indicato nella programmazione'}</b></p><p>${shift.service || 'Nessun servizio associato'}</p></div>`).join('');
  $('dayDetail').innerHTML = `<p class="detail-date">${when}</p>${cards}<section class="team"><h3>Operatori con lo stesso turno</h3>${coworkers.length ? `<ul>${coworkers.map(shift => `<li><b>${shift.name}</b>${shift.start ? ` · ${shift.code} ${shift.start}-${shift.end}`:''}</li>`).join('')}</ul>` : '<p class="muted">Non risultano altri operatori con la stessa fascia oraria e lo stesso tipo di servizio.</p>'}</section>`;
  dialogs.day.showModal();
}
function parseCsv(text) {
  const rows = text.trim().split(/\r?\n/).map(line => line.split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/).map(v=>v.trim().replace(/^"|"$/g,'')));
  const head = rows.shift().map(x=>x.toLowerCase()); const required = ['data','nome']; if (!required.every(x=>head.includes(x))) throw new Error('Nel CSV servono almeno le colonne data e nome.');
  return rows.filter(row=>row.length>1).map(row => { const at = n => row[head.indexOf(n)] || ''; return { date:at('data'),name:at('nome'),matricola:at('matricola'),code:at('codice') || at('turno'),start:at('inizio'),end:at('fine'),service:at('servizio') || at('sede') }; }).filter(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.date));
}
async function inflatePdfStream(bytes) {
  if (!('DecompressionStream' in window)) throw new Error('Il browser non supporta la lettura dei PDF. Apri l\'app con un browser aggiornato.');
  const data = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  return new TextDecoder('windows-1252').decode(data);
}
function pdfText(value) {
  return value.replace(/\\([nrtbf()\\])/g, (_, c) => ({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'}[c] || c)).replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
}
function extractTextRows(content) {
  return [...content.matchAll(/BT\s*([\s\S]*?)ET/g)].map(match => {
    const block = match[1], point = block.match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/);
    const text = [...block.matchAll(/\((?:\\.|[^\\)])*\)/g)].map(part => pdfText(part[0].slice(1, -1))).join('').trim();
    return { x: Number(point?.[1] || 0), y: Number(point?.[2] || 0), text };
  }).filter(row => row.text);
}
function closestDate(x, dates) { return dates.reduce((best, date) => Math.abs(date.x - x) < Math.abs(best.x - x) ? date : best); }
function dutyFromCells(cells) {
  const codeRow = cells.find(c => /\b[A-Z]{2,}[A-Z0-9]*\s*\[\d{2}:\d{2}-\d{2}:\d{2}/.test(c.text));
  const statusRow = cells.find(c => /riposo|recupero|ferie|assenza|congedo|non lavora/i.test(c.text));
  const time = codeRow?.text.match(/([A-Z]{2,}[A-Z0-9]*)\s*\[(\d{2}:\d{2})-(\d{2}:\d{2})/);
  const service = cells.filter(c => c !== codeRow && c !== statusRow && !/^ferretto|^mattina$/i.test(c.text)).map(c => c.text).join(' · ');
  if (time) return { code: time[1], start: time[2], end: time[3], service };
  if (statusRow) return { code: statusRow.text, start:'', end:'', service:'' };
  if (service) return { code:'Servizio', start:'', end:'', service };
  return null;
}
async function parseSchedulePdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = ''; for (let start = 0; start < bytes.length; start += 0x8000) raw += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  const objects = new Map([...raw.matchAll(/(\d+)\s+0\s+obj\s*([\s\S]*?)\r?\nendobj/g)].map(match => [Number(match[1]), match[2]]));
  const pages = [...objects.values()].filter(body => /\/Type\/Page\b/.test(body)).map(body => Number(body.match(/\/Contents\s+(\d+)\s+0\s+R/)?.[1])).filter(Boolean);
  const imported = [];
  for (const pageId of pages) {
    const body = objects.get(pageId) || '', stream = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/); if (!stream || !/\/FlateDecode/.test(body)) continue;
    let content; try { content = await inflatePdfStream(Uint8Array.from(stream[1], char => char.charCodeAt(0) & 255)); } catch { continue; }
    const rows = extractTextRows(content);
    const dateHeaders = rows.filter(r => /\d{2}\/\d{2}\/\d{4}/.test(r.text)).map(r => ({ x:r.x, date:r.text.match(/(\d{2})\/(\d{2})\/(\d{4})/)?.slice(1).reverse().join('-') }));
    if (!dateHeaders.length) continue;
    rows.filter(r => /^(.+?)\s*\((\d{3,})\)$/.test(r.text) && r.x < 450).forEach(person => {
      const [,name,matricola] = person.text.match(/^(.+?)\s*\((\d{3,})\)$/);
      const byDay = new Map();
      rows.filter(r => Math.abs(r.y - person.y) <= 17 && r.x > 350 && !/\d{2}\/\d{2}\/\d{4}/.test(r.text)).forEach(cell => {
        const header = closestDate(cell.x, dateHeaders); if (!byDay.has(header.date)) byDay.set(header.date, []); byDay.get(header.date).push(cell);
      });
      byDay.forEach((cells,date) => { const duty = dutyFromCells(cells); if (duty) imported.push({date,name:name.trim(),matricola,...duty}); });
    });
  }
  if (!imported.length) throw new Error('Non riesco a leggere questo PDF. Prova il CSV se il documento e\' una scansione o un formato diverso.');
  return imported;
}
async function importFile(file) {
  const lower = file.name.toLowerCase(), text = lower.endsWith('.pdf') ? null : await file.text();
  const incoming = (lower.endsWith('.pdf') ? await parseSchedulePdf(file) : lower.endsWith('.json') ? JSON.parse(text) : parseCsv(text)).map(normalizeShift);
  if (!Array.isArray(incoming) || !incoming.length) throw new Error('Non trovo turni validi nel file.');
  const affectedDays = new Set(incoming.map(shift => `${personKey(shift)}|${shift.date}`));
  const importedKeys = new Set();
  const cleanIncoming = incoming.filter(shift => { const key = shiftKey(shift); if (importedKeys.has(key)) return false; importedKeys.add(key); return true; });
  shifts = [...shifts.filter(shift => !affectedDays.has(`${personKey(shift)}|${shift.date}`)), ...cleanIncoming];
  await save();
  if (db) await saveUploadedFile(file);
  render(); await refreshStorageInfo();
  return cleanIncoming.length;
}
async function saveUploadedFile(file) {
  const alreadyStored = await dbRequest('files', 'getAll');
  const same = alreadyStored.find(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified);
  if (!same) await dbRequest('files', 'add', { name:file.name, type:file.type || 'file', size:file.size, lastModified:file.lastModified, addedAt:Date.now(), blob:file });
}
function formatBytes(bytes) { if (!Number.isFinite(bytes)) return 'non disponibile'; if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
async function refreshStorageInfo() {
  const usage = $('storageUsage'), list = $('storedFiles');
  if (!db) { usage.textContent = 'Archivio base attivo sul dispositivo.'; list.textContent = ''; return; }
  try {
    const [estimate, files] = await Promise.all([navigator.storage?.estimate?.() || {}, dbRequest('files', 'getAll')]);
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    usage.textContent = `${formatBytes(estimate.usage || 0)} usati su ${formatBytes(estimate.quota || 0)}${persisted ? ' · archivio protetto' : ''}`;
    list.replaceChildren(...files.sort((a,b) => b.addedAt - a.addedAt).map(file => {
      const row = document.createElement('div'); row.className = 'stored-file';
      const text = document.createElement('p'); const title = document.createElement('b'); title.textContent = file.name; text.append(title, document.createTextNode(`${formatBytes(file.size)} · salvato nell'app`));
      const remove = document.createElement('button'); remove.className = 'delete-file'; remove.type = 'button'; remove.textContent = 'Rimuovi'; remove.onclick = async () => { await dbRequest('files', 'delete', file.id); await refreshStorageInfo(); };
      row.append(text, remove); return row;
    }));
  } catch { usage.textContent = 'Impossibile leggere lo spazio disponibile, ma i turni restano salvati.'; }
}
async function requestPersistentStorage() {
  if (!navigator.storage?.persist) { $('storageUsage').textContent = 'Questo browser non consente di proteggere l’archivio.'; return; }
  const granted = await navigator.storage.persist();
  $('storageUsage').textContent = granted ? 'Archivio protetto: i file rimangono disponibili anche con poco spazio.' : 'Il browser non ha potuto proteggere l’archivio; puoi comunque caricare i file.';
  await refreshStorageInfo();
}
$('previousMonth').onclick=()=>{cursor.setMonth(cursor.getMonth()-1);render()}; $('nextMonth').onclick=()=>{cursor.setMonth(cursor.getMonth()+1);render()};
document.querySelectorAll('.nav-item').forEach(btn=>btn.onclick=async ()=>{document.querySelectorAll('.nav-item').forEach(b=>b.classList.remove('active'));btn.classList.add('active'); if(btn.dataset.panel==='importPanel') { dialogs.import.showModal(); await refreshStorageInfo(); } if(btn.dataset.panel==='profilePanel') openProfile();});
$('profileButton').onclick=openProfile; function openProfile(){ $('profileName').value=profile.name; $('profileId').value=profile.id; dialogs.profile.showModal(); }
$('closeDayDialog').onclick=()=>dialogs.day.close(); $('closeImportDialog').onclick=()=>dialogs.import.close(); $('closeProfileDialog').onclick=()=>dialogs.profile.close();
$('profileForm').onsubmit=async e=>{e.preventDefault();profile={name:$('profileName').value.trim(),id:$('profileId').value.trim()};shifts=shifts.map(normalizeShift);selectedPerson=personKey({name:profile.name,matricola:profile.id});await save();render();dialogs.profile.close();};
$('personSelect').onchange = async e => { selectedPerson = e.target.value; await save(); render(); };
$('requestStorage').onclick = requestPersistentStorage;
$('scheduleFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const count=await importFile(file);$('importMessage').style.color='#138857';$('importMessage').textContent=`Importati ${count} turni. Calendario aggiornato.`;}catch(err){$('importMessage').textContent=err.message;$('importMessage').style.color='#c0394b';}e.target.value='';};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js');
async function boot() { await loadAppState(); render(); await refreshStorageInfo(); }
boot();
