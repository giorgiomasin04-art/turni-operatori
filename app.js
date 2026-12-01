const defaultProfile = { name: '', id: '' };
const DB_NAME = 'turni-archivio';
const DB_VERSION = 1;
let db;
let profile = { ...defaultProfile };
let shifts = [];
let selectedPerson = '';
let cursor = new Date();
cursor.setDate(1);

const $ = (id) => document.getElementById(id);
const dialogs = { day: $('dayDialog'), import: $('importDialog'), profile: $('profileDialog') };

function cleanText(value) { return String(value ?? '').trim().replace(/\s+/g, ' '); }
function normalizedText(value) { return cleanText(value).toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }
function normalizeName(value) { return cleanText(value).toLocaleLowerCase('it'); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char])); }
function normalizeDate(value) {
  const text = cleanText(value);
  const match = text.match(/^(?:(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})|(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}))$/);
  if (!match) return '';
  const year = Number(match[1] || match[6]), month = Number(match[2] || match[5]), day = Number(match[3] || match[4]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
}
function normalizeTime(value) {
  const match = cleanText(value).match(/^(\d{1,2})[:.](\d{2})$/);
  if (!match) return '';
  const hour = Number(match[1]), minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : '';
}
function personKey(shift) { return shift.personId || (shift.matricola ? `m:${cleanText(shift.matricola)}` : `n:${normalizeName(shift.name)}`); }
function profileKey() { return profile.id ? `m:${cleanText(profile.id)}` : (profile.name ? `n:${normalizeName(profile.name)}` : ''); }
function normalizeShift(shift) {
  const name = cleanText(shift.name);
  const isCurrentProfile = Boolean(profile.id && profile.name && name && normalizeName(name) === normalizeName(profile.name));
  const matricola = isCurrentProfile ? cleanText(profile.id) : cleanText(shift.matricola);
  const clean = { ...shift, date:normalizeDate(shift.date), name, matricola, code:cleanText(shift.code || 'Servizio'), start:normalizeTime(shift.start), end:normalizeTime(shift.end), service:cleanText(shift.service) };
  return { ...clean, personId:isCurrentProfile ? `m:${matricola}` : personKey(clean) };
}
function isValidShift(shift) { return Boolean(shift.date && shift.name); }
function serviceKey(shift) { return normalizedText(shift.service); }
function codeKey(shift) { return normalizedText(shift.code); }
function shiftKey(shift) { return [personKey(shift), shift.date, codeKey(shift), shift.start, shift.end, serviceKey(shift)].join('|'); }
function iso(year, month, day) { return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`; }
function setCursor(date) { const parsed = new Date(`${date}T12:00:00`); if (!Number.isNaN(parsed.getTime())) { parsed.setDate(1); cursor = parsed; } }

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains('state')) database.createObjectStore('state');
      if (!database.objectStoreNames.contains('files')) database.createObjectStore('files', { keyPath:'id', autoIncrement:true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function dbRequest(store, method, value, key) {
  return new Promise((resolve, reject) => {
    const mode = ['get', 'getAll'].includes(method) ? 'readonly' : 'readwrite';
    const request = db.transaction(store, mode).objectStore(store)[method](...(key === undefined ? [value] : [value, key]));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function restoreState(storedProfile, storedShifts, storedSelection) {
  profile = { ...defaultProfile, ...(storedProfile || {}) };
  shifts = Array.isArray(storedShifts) ? storedShifts.map(normalizeShift).filter(isValidShift) : [];
  selectedPerson = storedSelection || profileKey();
}
async function loadAppState() {
  try {
    db = await openDatabase();
    const stored = await dbRequest('state', 'get', 'app');
    if (stored) { restoreState(stored.profile, stored.shifts, stored.selectedPerson); return; }
    restoreState(JSON.parse(localStorage.getItem('turni-profile') || 'null'), JSON.parse(localStorage.getItem('turni-shifts') || 'null'), localStorage.getItem('turni-selected-person'));
    await save();
  } catch {
    restoreState(JSON.parse(localStorage.getItem('turni-profile') || 'null'), JSON.parse(localStorage.getItem('turni-shifts') || 'null'), localStorage.getItem('turni-selected-person'));
  }
}
async function save() {
  const state = { profile, shifts, selectedPerson };
  if (db) await dbRequest('state', 'put', state, 'app');
  else {
    localStorage.setItem('turni-profile', JSON.stringify(profile));
    localStorage.setItem('turni-shifts', JSON.stringify(shifts));
    localStorage.setItem('turni-selected-person', selectedPerson);
  }
}

function colorFor(shift) {
  if (!shift.start) return /riposo|recupero/i.test(shift.code) ? 'var(--off)' : 'var(--green)';
  const hour = Number(shift.start.slice(0, 2));
  if (hour >= 20 || hour < 6) return 'var(--night)';
  if (hour >= 14) return 'var(--evening)';
  if (hour >= 10) return 'var(--afternoon)';
  return shift.end >= '16:00' ? 'var(--long)' : 'var(--morning)';
}
function displayCode(shift) { return shift.code || 'Servizio'; }
function getPeople() {
  const people = new Map();
  shifts.forEach(shift => {
    const id = personKey(shift);
    if (!people.has(id)) people.set(id, { id, name:shift.name, matricola:shift.matricola });
  });
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'it'));
}
function resolveSelectedPerson(people) {
  if (!people.length) { selectedPerson = ''; return; }
  if (people.some(person => person.id === selectedPerson)) return;
  const mine = people.find(person => (profile.id && person.matricola === profile.id) || (profile.name && normalizeName(person.name) === normalizeName(profile.name)));
  selectedPerson = (mine || people[0]).id;
}
function dayDescription(daily) { return daily.map(shift => `${displayCode(shift)}${shift.start ? ` ${shift.start}-${shift.end}` : ''}`).join(', '); }
function render() {
  const people = getPeople();
  resolveSelectedPerson(people);
  const picker = $('personSelect');
  picker.replaceChildren();
  if (!people.length) {
    const option = document.createElement('option'); option.textContent = 'Importa una programmazione'; option.value = ''; picker.append(option); picker.disabled = true;
  } else {
    picker.disabled = false;
    people.forEach(person => {
      const option = document.createElement('option'); option.value = person.id; option.textContent = person.matricola ? `${person.name} (${person.matricola})` : person.name; option.selected = person.id === selectedPerson; picker.append(option);
    });
  }
  $('monthTitle').textContent = cursor.toLocaleDateString('it-IT', { month:'long', year:'numeric' });
  const year = cursor.getFullYear(), month = cursor.getMonth(), prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  const mine = shifts.filter(shift => personKey(shift) === selectedPerson && shift.date.startsWith(prefix));
  const worked = mine.filter(shift => shift.start).length;
  const rest = mine.filter(shift => /riposo|recupero/i.test(shift.code)).length;
  $('summary').innerHTML = `<div class="summary-card"><b>${worked}</b><span>turni con orario</span></div><div class="summary-card light"><b>${rest}</b><span>riposi e recuperi</span></div>`;
  const calendar = $('calendar'); calendar.replaceChildren();
  const first = (new Date(year, month, 1).getDay() + 6) % 7;
  for (let i = 0; i < first; i++) calendar.insertAdjacentHTML('beforeend', '<div class="day empty"></div>');
  const totalDays = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= totalDays; day++) {
    const date = iso(year, month, day);
    const daily = mine.filter(shift => shift.date === date).sort((a, b) => (a.start || '99:99').localeCompare(b.start || '99:99'));
    const primary = daily[0];
    const today = iso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) === date;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `day ${primary && !primary.start ? 'off' : ''} ${today ? 'today' : ''}`;
    button.setAttribute('aria-label', daily.length ? `${date}: ${dayDescription(daily)}` : date);
    const colors = daily.map(colorFor);
    const fill = colors.length > 1 ? `linear-gradient(90deg, ${colors.map((color, index) => `${color} ${index / colors.length * 100}% ${(index + 1) / colors.length * 100}%`).join(', ')})` : colors[0];
    button.innerHTML = `<span class="day-number">${day}</span>${primary ? `<span class="shift-dot" style="background:${fill}"></span><span class="shift-label">${escapeHtml(displayCode(primary))}${daily.length > 1 ? ` +${daily.length - 1}` : ''}</span>` : ''}`;
    if (daily.length) button.addEventListener('click', () => openDay(daily));
    calendar.append(button);
  }
  const legend = [['Mattina','var(--morning)'],['Lungo','var(--long)'],['Pomeriggio','var(--afternoon)'],['Serale','var(--evening)'],['Notte','var(--night)'],['Riposo','var(--off)']];
  $('legendItems').innerHTML = legend.map(([name, color]) => `<span class="legend-item"><i style="background:${color}"></i>${name}</span>`).join('');
}

function sameHours(a, b) { return Boolean(a.start && a.end && b.start && b.end && a.start === b.start && a.end === b.end); }
function sameShiftType(a, b) {
  const firstService = serviceKey(a), secondService = serviceKey(b);
  if (firstService && secondService) return firstService === secondService;
  const firstCode = codeKey(a), secondCode = codeKey(b);
  return Boolean(firstCode && firstCode !== 'servizio' && firstCode === secondCode);
}
function matchingShift(candidate, daily) { return daily.find(shift => sameHours(shift, candidate) && sameShiftType(shift, candidate)); }
function coworkerGroups(daily) {
  const ownKey = personKey(daily[0]);
  const groups = new Map();
  shifts.filter(shift => shift.date === daily[0].date && personKey(shift) !== ownKey).forEach(candidate => {
    const match = matchingShift(candidate, daily);
    if (!match) return;
    const key = personKey(candidate);
    if (!groups.has(key)) groups.set(key, { ...candidate, matchedTo:match });
  });
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'it'));
}
function openDay(daily) {
  const coworkers = coworkerGroups(daily);
  const date = daily[0].date;
  const when = new Date(`${date}T12:00:00`).toLocaleDateString('it-IT', { weekday:'long', day:'numeric', month:'long' });
  const cards = daily.map(shift => `<div class="shift-detail" style="background:${colorFor(shift)}"><h3>${escapeHtml(displayCode(shift))}</h3><p><b>${shift.start ? `${shift.start} - ${shift.end}` : 'Orario non indicato nella programmazione'}</b></p><p>${escapeHtml(shift.service || 'Nessun servizio associato')}</p></div>`).join('');
  const team = coworkers.length ? `<ul>${coworkers.map(shift => `<li><b>${escapeHtml(shift.name)}</b> · ${escapeHtml(displayCode(shift))} ${shift.start}-${shift.end}<span class="coworker-service">${escapeHtml(shift.service || 'stesso codice turno')}</span></li>`).join('')}</ul>` : '<p class="muted">Non risultano altri operatori con entrambi lo stesso orario e lo stesso servizio.</p>';
  $('dayDetail').innerHTML = `<p class="detail-date">${when}</p>${cards}<section class="team"><h3>Operatori con lo stesso turno</h3>${team}</section>`;
  dialogs.day.showModal();
}

function parseDelimited(text, delimiter) {
  const rows = [], row = [];
  let cell = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index], next = text[index + 1];
    if (char === '"' && quoted && next === '"') { cell += '"'; index++; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (!quoted && char === delimiter) { row.push(cell.trim()); cell = ''; continue; }
    if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && next === '\n') index++;
      row.push(cell.trim()); rows.push(row.splice(0)); cell = ''; continue;
    }
    cell += char;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  if (quoted) throw new Error('Il CSV contiene virgolette non chiuse.');
  return rows.filter(row => row.some(cell => cell));
}
function headerIndex(headers, aliases) { return headers.findIndex(header => aliases.includes(normalizedText(header))); }
function parseCsv(text) {
  const source = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = parseDelimited(source, delimiter);
  if (rows.length < 2) throw new Error('Il CSV non contiene righe di turni.');
  const headers = rows.shift().map(header => normalizedText(header));
  const dateAt = headerIndex(headers, ['data','date']), nameAt = headerIndex(headers, ['nome','nominativo','operatore','name']);
  if (dateAt < 0 || nameAt < 0) throw new Error('Nel CSV servono almeno le colonne data e nome.');
  const at = (row, aliases) => { const index = headerIndex(headers, aliases); return index < 0 ? '' : row[index] || ''; };
  return rows.map(row => ({ date:row[dateAt], name:row[nameAt], matricola:at(row, ['matricola','id','badge']), code:at(row, ['codice','turno','codiceturno']), start:at(row, ['inizio','orainizio','start','dalle']), end:at(row, ['fine','orafine','end','alle']), service:at(row, ['servizio','sede','reparto','attivita']) }));
}
function parseJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Il file JSON non è valido.'); }
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.turni)) return data.turni;
  if (Array.isArray(data?.shifts)) return data.shifts;
  if (Array.isArray(data?.data)) return data.data;
  throw new Error('Nel JSON non trovo un elenco di turni.');
}

async function inflatePdfStream(bytes) {
  if (!('DecompressionStream' in window)) throw new Error('Il browser non supporta la lettura dei PDF. Apri l’app con un browser aggiornato oppure usa il CSV.');
  const data = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  return new TextDecoder('windows-1252').decode(data);
}
function pdfText(value) { return value.replace(/\\([nrtbf()\\])/g, (_, char) => ({ n:'\n', r:'\r', t:'\t', b:'\b', f:'\f' }[char] || char)).replace(/\\([0-7]{1,3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8))); }
function extractTextRows(content) {
  return [...content.matchAll(/BT\s*([\s\S]*?)ET/g)].map(match => {
    const block = match[1], point = block.match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/);
    const text = [...block.matchAll(/\((?:\\.|[^\\)])*\)/g)].map(part => pdfText(part[0].slice(1, -1))).join('').trim();
    return { x:Number(point?.[1] || 0), y:Number(point?.[2] || 0), text };
  }).filter(row => row.text);
}
function closestDate(x, dates) { return dates.reduce((best, date) => Math.abs(date.x - x) < Math.abs(best.x - x) ? date : best); }
function dutyFromCells(cells) {
  const codeRow = cells.find(cell => /\b[A-Z]{2,}[A-Z0-9]*\s*\[\d{1,2}:\d{2}-\d{1,2}:\d{2}/.test(cell.text));
  const statusRow = cells.find(cell => /riposo|recupero|ferie|assenza|congedo|non lavora/i.test(cell.text));
  const time = codeRow?.text.match(/([A-Z]{2,}[A-Z0-9]*)\s*\[(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/);
  const service = cells.filter(cell => cell !== codeRow && cell !== statusRow && !/^ferretto|^mattina$/i.test(cell.text)).map(cell => cleanText(cell.text)).filter(Boolean).join(' · ');
  if (time) return { code:time[1], start:time[2], end:time[3], service };
  if (statusRow) return { code:statusRow.text, start:'', end:'', service:'' };
  if (service) return { code:'Servizio', start:'', end:'', service };
  return null;
}
function contentReferences(pageBody) {
  const array = pageBody.match(/\/Contents\s*\[([\s\S]*?)\]/)?.[1] || '';
  const fromArray = [...array.matchAll(/(\d+)\s+0\s+R/g)].map(match => Number(match[1]));
  if (fromArray.length) return fromArray;
  const single = pageBody.match(/\/Contents\s+(\d+)\s+0\s+R/);
  return single ? [Number(single[1])] : [];
}
async function decodePdfObject(body) {
  const match = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);
  if (!match) return '';
  const bytes = Uint8Array.from(match[1], char => char.charCodeAt(0) & 255);
  if (/\/FlateDecode/.test(body)) return inflatePdfStream(bytes);
  return new TextDecoder('windows-1252').decode(bytes);
}
async function parseSchedulePdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = '';
  for (let start = 0; start < bytes.length; start += 0x8000) raw += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  const objects = new Map([...raw.matchAll(/(\d+)\s+0\s+obj\s*([\s\S]*?)\r?\nendobj/g)].map(match => [Number(match[1]), match[2]]));
  const pages = [...objects.values()].filter(body => /\/Type\s*\/Page\b/.test(body));
  const imported = [];
  for (const page of pages) {
    const texts = [];
    for (const reference of contentReferences(page)) {
      try { texts.push(await decodePdfObject(objects.get(reference) || '')); } catch { /* Ignore unreadable content streams. */ }
    }
    const rows = extractTextRows(texts.join('\n'));
    const dateHeaders = rows.filter(row => /\d{2}\/\d{2}\/\d{4}/.test(row.text)).map(row => ({ x:row.x, date:normalizeDate(row.text.match(/\d{2}\/\d{2}\/\d{4}/)?.[0]) })).filter(row => row.date);
    if (!dateHeaders.length) continue;
    rows.filter(row => /^(.+?)\s*\((\d{3,})\)$/.test(row.text) && row.x < 500).forEach(person => {
      const [, name, matricola] = person.text.match(/^(.+?)\s*\((\d{3,})\)$/);
      const byDay = new Map();
      rows.filter(row => Math.abs(row.y - person.y) <= 17 && row.x > 350 && !/\d{2}\/\d{2}\/\d{4}/.test(row.text)).forEach(cell => {
        const header = closestDate(cell.x, dateHeaders);
        if (!byDay.has(header.date)) byDay.set(header.date, []);
        byDay.get(header.date).push(cell);
      });
      byDay.forEach((cells, date) => { const duty = dutyFromCells(cells); if (duty) imported.push({ date, name:cleanText(name), matricola, ...duty }); });
    });
  }
  if (!imported.length) throw new Error('Non riesco a leggere questo PDF. Deve contenere testo selezionabile; per PDF fotografati o con un formato diverso usa il CSV.');
  return imported;
}

function validateIncoming(rows) {
  if (!Array.isArray(rows)) throw new Error('Il file non contiene un elenco valido di turni.');
  const incoming = rows.map(normalizeShift).filter(isValidShift);
  if (!incoming.length) throw new Error('Non trovo righe valide: controlla data (AAAA-MM-GG o GG/MM/AAAA) e nome dell’operatore.');
  const seen = new Set();
  return incoming.filter(shift => { const key = shiftKey(shift); if (seen.has(key)) return false; seen.add(key); return true; });
}
async function saveUploadedFile(file, shiftCount) {
  const stored = await dbRequest('files', 'getAll');
  for (const previous of stored.filter(item => item.name === file.name)) await dbRequest('files', 'delete', previous.id);
  return dbRequest('files', 'add', { name:file.name, type:file.type || 'file', size:file.size, lastModified:file.lastModified, addedAt:Date.now(), shiftCount, blob:file });
}
async function importFile(file) {
  const lower = file.name.toLowerCase();
  const rows = lower.endsWith('.pdf') ? await parseSchedulePdf(file) : lower.endsWith('.json') ? parseJson(await file.text()) : lower.endsWith('.csv') ? parseCsv(await file.text()) : (() => { throw new Error('Scegli un file PDF, CSV o JSON.'); })();
  const incoming = validateIncoming(rows);
  const affected = new Set(incoming.map(shift => `${personKey(shift)}|${shift.date}`));
  shifts = [...shifts.filter(shift => !affected.has(`${personKey(shift)}|${shift.date}`)), ...incoming];
  const mine = incoming.find(shift => (profile.id && shift.matricola === profile.id) || (profile.name && normalizeName(shift.name) === normalizeName(profile.name)));
  const focus = mine || incoming[0];
  selectedPerson = personKey(focus);
  setCursor(focus.date);
  await save();
  let archived = true;
  if (db) { try { await saveUploadedFile(file, incoming.length); } catch { archived = false; } }
  render();
  await refreshStorageInfo();
  return { count:incoming.length, archived };
}

function formatBytes(bytes) { if (!Number.isFinite(bytes)) return 'non disponibile'; if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
async function refreshStorageInfo() {
  const usage = $('storageUsage'), list = $('storedFiles'), clear = $('clearStoredFiles');
  if (!db) { usage.textContent = 'Archivio base attivo sul dispositivo.'; list.textContent = ''; clear.hidden = true; return; }
  try {
    const [estimate, files] = await Promise.all([navigator.storage?.estimate?.() || {}, dbRequest('files', 'getAll')]);
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    usage.textContent = `${formatBytes(estimate.usage || 0)} usati su ${formatBytes(estimate.quota || 0)}${persisted ? ' · archivio protetto' : ''}`;
    clear.hidden = !files.length;
    list.replaceChildren(...files.sort((a, b) => b.addedAt - a.addedAt).map(file => {
      const row = document.createElement('div'); row.className = 'stored-file';
      const text = document.createElement('p');
      const title = document.createElement('b'); title.textContent = file.name;
      text.append(title, document.createTextNode(`${formatBytes(file.size)} · ${file.shiftCount || 0} turni letti · puoi rimuovere il file senza cancellare i turni`));
      const remove = document.createElement('button'); remove.className = 'delete-file'; remove.type = 'button'; remove.textContent = 'Rimuovi file'; remove.setAttribute('aria-label', `Rimuovi ${file.name}`);
      remove.onclick = async () => { await dbRequest('files', 'delete', file.id); await refreshStorageInfo(); };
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
async function clearStoredFiles() {
  if (!db || !confirm('Vuoi rimuovere tutti i file originali? I turni già importati resteranno nel calendario.')) return;
  await dbRequest('files', 'clear');
  await refreshStorageInfo();
}

$('previousMonth').onclick = () => { cursor.setMonth(cursor.getMonth() - 1); render(); };
$('nextMonth').onclick = () => { cursor.setMonth(cursor.getMonth() + 1); render(); };
document.querySelectorAll('.nav-item').forEach(button => button.onclick = async () => {
  document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
  button.classList.add('active');
  if (button.dataset.panel === 'importPanel') { dialogs.import.showModal(); await refreshStorageInfo(); }
  if (button.dataset.panel === 'profilePanel') openProfile();
});
$('profileButton').onclick = openProfile;
function openProfile() { $('profileName').value = profile.name; $('profileId').value = profile.id; dialogs.profile.showModal(); }
$('closeDayDialog').onclick = () => dialogs.day.close();
$('closeImportDialog').onclick = () => dialogs.import.close();
$('closeProfileDialog').onclick = () => dialogs.profile.close();
$('profileForm').onsubmit = async event => {
  event.preventDefault();
  profile = { name:cleanText($('profileName').value), id:cleanText($('profileId').value) };
  shifts = shifts.map(normalizeShift).filter(isValidShift);
  selectedPerson = profileKey();
  const mine = shifts.find(shift => personKey(shift) === selectedPerson);
  if (mine) setCursor(mine.date);
  await save(); render(); dialogs.profile.close();
};
$('personSelect').onchange = async event => {
  selectedPerson = event.target.value;
  const first = shifts.filter(shift => personKey(shift) === selectedPerson).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (first) setCursor(first.date);
  await save(); render();
};
$('requestStorage').onclick = requestPersistentStorage;
$('clearStoredFiles').onclick = clearStoredFiles;
$('scheduleFile').onchange = async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    const result = await importFile(file);
    $('importMessage').style.color = '#138857';
    $('importMessage').textContent = `Importati ${result.count} turni. Calendario aggiornato.${result.archived ? '' : ' Il file non è stato archiviato per mancanza di spazio, ma i turni sono disponibili.'}`;
  } catch (error) {
    $('importMessage').textContent = error.message || 'Non riesco a leggere il file.';
    $('importMessage').style.color = '#c0394b';
  }
  event.target.value = '';
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./service-worker.js');
async function boot() {
  await loadAppState();
  const first = shifts.find(shift => personKey(shift) === selectedPerson) || shifts[0];
  if (first) setCursor(first.date);
  render();
  await refreshStorageInfo();
}
boot();
