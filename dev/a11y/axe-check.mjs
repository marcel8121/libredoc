// LibreDoc: BITV-/WCAG-Basischeck im echten Browser. Prueft mit axe-core (WCAG 2.0/2.1/2.2 A und AA, Grundlage von BITV 2.0 und EN 301 549)
// die wichtigsten Seiten in hellem und dunklem Farbschema und macht einen Tastaturtest (Sprungmarke, Fokusreihenfolge, sichtbarer Fokus).
//
// Voraussetzungen: frischer Stack (ohne Konto) unter BASE, Chrome mit Debug-Port, axe-core im Ordner AXE_DIR (npm i axe-core):
//   google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
//   docker run --rm --network host -v $PWD/dev/a11y:/w -v /pfad/zu/axe:/axe -w /w -e BASE=http://localhost:3997 -e AXE=/axe/node_modules/axe-core/axe.min.js node:26-slim node axe-check.mjs
// Ausgabe: Zusammenfassung je Seite, Gesamtliste der Verstoesse (JSON in /w/axe-report.json). Rueckgabe 1 bei Verstoessen der Stufe serious/critical.
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:3000';
const DEBUG = process.env.DEBUG_URL || 'http://localhost:9333';
const AXE = fs.readFileSync(process.env.AXE || '/axe/node_modules/axe-core/axe.min.js', 'utf8');
const EMAIL = 'a11y@example.org', PW = 'A11y-Passwort-123!';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const tabs = await (await fetch(DEBUG + '/json')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = async (expression, awaitPromise = true) => { const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
const api = (path, body) => ev(`fetch('/api/${path}',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify(body ?? {})})}).then(async r=>({s:r.status,d:await r.json().catch(()=>null)}))`);
const go = async (path, wait = 4500) => { await send('Page.navigate', { url: BASE + path }); await sleep(wait); };
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

const results = [];
async function runAxe(name, scheme) {
  // Das Farbschema wird beim Laden gelesen: umschalten und neu laden, wenn es nicht passt
  const cur = await ev(`localStorage.getItem('mantine-color-scheme-value')`).catch(() => null);
  if (cur !== scheme) { await ev(`localStorage.setItem('mantine-color-scheme-value','${scheme}')`); await send('Page.reload'); await sleep(5000); }
  await ev(AXE, false);
  const r = await ev(`axe.run(document,{runOnly:{type:'tag',values:${JSON.stringify(TAGS)}},resultTypes:['violations','incomplete']}).then(x=>({v:x.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,url:v.helpUrl,nodes:v.nodes.length,sample:v.nodes.slice(0,3).map(n=>({target:n.target.join(' '),html:n.html.slice(0,160),why:(n.any[0]||n.all[0]||n.none[0]||{}).message}))})),inc:x.incomplete.length}))`);
  results.push({ page: name, scheme, ...r });
  const summary = r.v.map((v) => `${v.id}(${v.impact},${v.nodes})`).join(' ') || 'keine Verstoesse';
  console.log(`${r.v.length ? 'FUND ' : 'OK   '} ${name} [${scheme}] ${summary}${r.inc ? `  (${r.inc} zur manuellen Pruefung)` : ''}`);
}

// 1. Einrichtungsseite und Anmeldung
await ev(`localStorage.clear()`).catch(() => {});
await go('/setup/register'); await ev(`localStorage.clear()`);
await go('/setup/register'); await runAxe('Einrichtung', 'light');
await ev(`fetch('/api/auth/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspaceName:'Barrierefrei',name:'Test Person',email:'${EMAIL}',password:'${PW}'})}).then(r=>r.status)`);
await go('/login'); await runAxe('Anmeldung', 'light'); await runAxe('Anmeldung', 'dark');
await go('/login');
const keyOrder = []; // Tastaturtest auf der Anmeldeseite
await ev(`localStorage.setItem('mantine-color-scheme-value','light')`);

// 2. Anmelden und Inhalte anlegen
console.log('login', JSON.stringify((await api('auth/login', { email: EMAIL, password: PW })).s));
const sp = (await api('spaces/create', { name: 'Handbuch', slug: 'handbuch' })).d.data;
const pg = (await api('pages/create', { spaceId: sp.id, title: 'Erste Seite' })).d.data;
await api('pages/update', { pageId: pg.id, format: 'markdown', operation: 'replace', content: '# Ueberschrift\n\nText mit einem [Link](https://example.org) und **fettem** Text.\n\n- Punkt eins\n- Punkt zwei\n\n| A | B |\n|---|---|\n| 1 | 2 |\n' });
const base = (await api('bases/create', { spaceId: sp.id, title: 'Aufgaben', template: 'kanban' })).d.data;
const info = (await api('bases/info', { pageId: base.id })).d.data;
const nameId = info.properties.find((p) => p.isPrimary).id, stat = info.properties.find((p) => p.name === 'Status' || p.name === 'Status');
for (let i = 0; i < 4; i++) await api('bases/rows/create', { pageId: base.id, cells: { [nameId]: `Aufgabe ${i + 1}`, ...(stat ? { [stat.id]: stat.typeOptions.options[i % 3].id } : {}) } });
const cal = (await api('bases/views/create', { pageId: base.id, name: 'Kalender', type: 'calendar', config: {} })).d.data;
const tbl = info.views.find((v) => v.type === 'table');
const kan = info.views.find((v) => v.type === 'kanban');
await api('announcements/create', { title: 'Wartung', text: 'Am Samstag gibt es eine kurze Wartung.', audience: 'members', color: 'blue' });

// 3. Seiten
const pagesToCheck = [
  ['Startseite', '/home'], ['Bereich', `/s/${sp.slug}`], ['Seite mit Inhalt', `/s/${sp.slug}/p/${pg.slugId}`],
  ['Profil', '/settings/account/profile'], ['Einstellungen: Konto', '/settings/account/preferences'], ['Arbeitsbereich', '/settings/workspace'], ['Mitglieder', '/settings/members'],
  ['Gruppen', '/settings/groups'], ['Bereiche', '/settings/spaces'], ['Rollen', '/settings/roles'], ['Sicherheit', '/settings/security'], ['Audit-Log', '/settings/audit'],
  ['API-Schluessel', '/settings/api-keys'], ['E-Mail-Versand', '/settings/mail'], ['KI-Einstellungen', '/settings/ai'], ['Ankuendigungen', '/settings/announcements'],
  ['Oeffentliche Links', '/settings/sharing'], ['Ueber LibreDoc', '/settings/about'],
];
for (const [name, path] of pagesToCheck) { await go(path, 5000); await runAxe(name, 'light'); }
for (const [name, path] of [['Startseite', '/home'], ['Seite mit Inhalt', `/s/${sp.slug}/p/${pg.slugId}`], ['Sicherheit', '/settings/security'], ['Ueber LibreDoc', '/settings/about']]) { await go(path, 5000); await runAxe(name, 'dark'); }

// Datenbank-Ansichten (die zuletzt gewaehlte Ansicht merkt sich der Client je Seite)
for (const [label, view] of [['Tabelle', tbl], ['Kanban', kan], ['Kalender', cal]]) {
  await ev(`localStorage.setItem('libredoc-base-view:${base.id}','${view.id}')`);
  await go(`/s/${sp.slug}/p/${base.slugId}`, 5500); await runAxe(`Datenbank ${label}`, 'light');
}
// Dialoge: Suche und Zeile oeffnen
await go('/home', 4000); await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', modifiers: 2, windowsVirtualKeyCode: 75 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', modifiers: 2 }); await sleep(1500);
await runAxe('Suchdialog', 'light');

// 4. Tastaturtest
console.log('\n== Tastaturtest (/home) ==');
await go('/home', 5000); await ev(`document.activeElement && document.activeElement.blur(); window.scrollTo(0,0)`);
const stops = []; let noFocusRing = 0, bodyStops = 0;
for (let i = 0; i < 45; i++) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await sleep(60);
  const s = await ev(`(()=>{const e=document.activeElement;if(!e||e===document.body)return null;const cs=getComputedStyle(e);const label=(e.getAttribute('aria-label')||e.innerText||e.getAttribute('title')||e.getAttribute('placeholder')||e.tagName).trim().replace(/\\s+/g,' ').slice(0,40);const ring=(cs.outlineStyle!=='none'&&parseFloat(cs.outlineWidth)>0)||(cs.boxShadow&&cs.boxShadow!=='none');return {tag:e.tagName.toLowerCase(),label,ring:!!ring,vis:e.getBoundingClientRect().width>0}})()`, false);
  if (!s) { bodyStops++; continue; }
  stops.push(s); if (!s.ring) { noFocusRing++; console.log('   ohne sichtbaren Fokusrahmen:', `${s.tag}:${s.label}`); }
}
console.log('erste Haltepunkte:', stops.slice(0, 6).map((s) => `${s.tag}:${s.label}`).join(' | '));
const distinct = new Set(stops.map((s) => `${s.tag}:${s.label}`)).size;
const kb = {
  firstIsSkipLink: /skip|main content|inhalt/i.test(stops[0]?.label || ''),
  distinctStops: distinct, bodyStops, withoutFocusRing: noFocusRing, total: stops.length,
};
console.log(JSON.stringify(kb));

// 5. Auswertung
const all = results.flatMap((r) => r.v.map((v) => ({ page: r.page, scheme: r.scheme, ...v })));
const byRule = {};
for (const v of all) { (byRule[v.id] ??= { impact: v.impact, help: v.help, url: v.url, pages: new Set(), nodes: 0, sample: v.sample[0] }); byRule[v.id].pages.add(`${v.page}[${v.scheme}]`); byRule[v.id].nodes += v.nodes; }
console.log('\n== Verstoesse nach Regel ==');
for (const [rule, v] of Object.entries(byRule).sort((a, b) => ['critical', 'serious', 'moderate', 'minor'].indexOf(a[1].impact) - ['critical', 'serious', 'moderate', 'minor'].indexOf(b[1].impact))) {
  console.log(`${v.impact.padEnd(8)} ${rule}: ${v.help} (${v.nodes} Stellen, ${v.pages.size} Seiten)`);
  console.log(`         z. B. ${v.sample?.target} -> ${(v.sample?.why || '').slice(0, 130)}`);
}
fs.writeFileSync('/w/axe-report.json', JSON.stringify({ results, keyboard: kb, rules: Object.fromEntries(Object.entries(byRule).map(([k, v]) => [k, { ...v, pages: [...v.pages] }])) }, null, 1));
ws.close();
const serious = Object.values(byRule).filter((v) => v.impact === 'serious' || v.impact === 'critical').length;
console.log(`\nSeiten geprueft: ${results.length}, Regeln mit Verstoessen: ${Object.keys(byRule).length}, davon serious/critical: ${serious}`);
process.exit(serious ? 1 : 0);
