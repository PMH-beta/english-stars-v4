// Nur für die Probe im iPhone-Simulator: ios-probe.mjs setzt dieses Skript vor die App. Es ist nie im Paket.
// Ersetzt die Datenbank durch eine leere im Speicher (nichts geht raus), klickt sich durch die App,
// misst die Abstände zu den Handyleisten und lässt den Mac nach jedem Schritt ein Foto machen.
(() => {
  const MAC = 'http://localhost:5199/', echt = window.fetch.bind(window), warte = (ms) => new Promise((r) => setTimeout(r, ms));
  const melde = (art, was) => echt(MAC + 'melden', { method: 'POST', body: JSON.stringify({ art, was }) }).catch(() => {});
  const ok = (t, b, w = '') => melde(b ? 'ok' : 'FEHLER', t + (b && !w ? '' : ' · ' + (typeof w === 'string' ? w : JSON.stringify(w))));
  const foto = async (name) => { await warte(350); await echt(MAC + 'foto?name=' + name).catch(() => {}); };
  const bis = async (f, ms = 15000) => { const t = Date.now(); let r; while (!(r = await f()) && Date.now() - t < ms) await warte(100); return r; };
  const $ = (id) => document.getElementById(id), da = (id) => !!$(id)?.offsetWidth;
  addEventListener('error', (e) => melde('FEHLER', 'JS: ' + e.message + ' ' + (e.filename || '').split('/').pop() + ':' + e.lineno));
  addEventListener('unhandledrejection', (e) => melde('FEHLER', 'JS (Promise): ' + (e.reason?.stack || e.reason)));
  for (const k of ['warn', 'error']) { const f = console[k]; console[k] = (...a) => { melde('konsole', k + ': ' + a.map((x) => x?.message || String(x)).join(' ').slice(0, 300)); f.apply(console, a); }; }

  // ── Datenbank im Speicher ──
  const UID = 'de7bcd04-0000-4000-8000-000000000001', db = { profiles: [{ id: UID, player_name: 'Mia', updated_at: '2026-01-01T00:00:00.000Z' }] };
  const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const nutzer = { id: UID, email: 'test@example.invalid', aud: 'authenticated', role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' };
  const antwort = (status, inhalt, kopf = {}) => new Response(inhalt === undefined ? null : JSON.stringify(inhalt), { status, headers: { 'content-type': 'application/json', ...kopf } });
  const passt = (z, sp) => sp.every(([k, v]) => ['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k) || (v.startsWith('eq.') ? String(z[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(z[k])) : true));
  const datenbank = async (req) => {
    const u = new URL(req.url), p = u.pathname, m = req.method;
    if (p.startsWith('/auth/v1/token')) { const exp = Math.floor(Date.now() / 1000) + 86400; return antwort(200, { access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: UID, exp, role: 'authenticated', aud: 'authenticated' }) + '.c2lnbmF0dXI', refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: nutzer }); }
    if (p.startsWith('/auth/v1/user')) return antwort(200, nutzer);
    if (p.startsWith('/auth/v1/')) return antwort(200, {});
    if (p.startsWith('/rest/v1/rpc/')) return antwort(200, p.endsWith('count') ? 0 : []);
    const t = p.replace('/rest/v1/', ''), zeilen = (db[t] = db[t] || []), sp = [...u.searchParams], einzeln = (req.headers.get('accept') || '').includes('vnd.pgrst.object');
    let r = [];
    if (m === 'GET' || m === 'HEAD') r = zeilen.filter((z) => passt(z, sp)).slice(+(u.searchParams.get('offset') || 0));
    else if (m === 'DELETE') { r = zeilen.filter((z) => passt(z, sp)); db[t] = zeilen.filter((z) => !passt(z, sp)); }
    else {
      const neu = [].concat(JSON.parse((await req.text()) || '[]')), c = (u.searchParams.get('on_conflict') || 'id').split(',');
      if (m === 'PATCH') zeilen.forEach((z, i) => { if (passt(z, sp)) r.push((zeilen[i] = { ...z, ...neu[0] })); });
      else for (const z of neu) { z.id = z.id || crypto.randomUUID(); z.updated_at = new Date().toISOString(); const i = zeilen.findIndex((x) => c.every((k) => x[k] !== undefined && String(x[k]) === String(z[k]))); if (i >= 0) r.push((zeilen[i] = { ...zeilen[i], ...z })); else { zeilen.push(z); r.push(z); } }
    }
    return antwort(m === 'POST' ? 201 : 200, einzeln ? r[0] ?? null : r, { 'content-range': `0-${Math.max(0, r.length - 1)}/${r.length}` });
  };
  window.fetch = (a, b) => { const req = new Request(a, b); return /supabase\.co/.test(req.url) ? datenbank(req).catch((e) => { melde('FEHLER', 'Nachbau: ' + e.message); throw new TypeError('Load failed'); }) : echt(a, b); };
  const WS = window.WebSocket; window.WebSocket = function (url, p) { return new WS(/supabase/.test(url) ? 'ws://localhost:9/' : url, p); }; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

  // ── Messen: Was steht unter der Uhr oder unter dem Strich? ──
  const messen = async (name) => {
    const { handyRand } = await import(new URL('src/modules/config.js', document.baseURI)), { oben, unten } = handyRand(), f = [];
    for (const e of [...document.querySelectorAll('.p-screen, body > .p-dlg-grund, #cf-overlay, .rest-ov')].filter((x) => x.offsetWidth).flatMap((s) => [...s.querySelectorAll('button, input, a, h1, h2, h3, .p-kopf *, img, canvas')])) {
      const b = e.getBoundingClientRect(), n = (e.id || String(e.className) || e.tagName).slice(0, 30);
      if (b.width < 4 || b.height < 4 || b.bottom < 0 || getComputedStyle(e).visibility === 'hidden' || e.closest('#cf-overlay, .rest-ov') && /IMG|CANVAS/.test(e.tagName)) continue;
      if (scrollY === 0 && b.top < oben - 1) f.push(`${n} oben ${Math.round(b.top)}`);
      if (b.left < -1 && getComputedStyle(e).position !== 'absolute' || b.right > innerWidth + 1) f.push(`${n} seitlich ${Math.round(b.left)}–${Math.round(b.right)}`);
    }
    const breit = document.documentElement.scrollWidth > innerWidth;
    ok(name + ': nichts unter der Uhr, nichts ragt heraus', !f.length && !breit, f.length || breit ? { f: [...new Set(f)].slice(0, 5), breit } : '');
  };
  const szene = async (name, f, rollen = []) => {
    try {
      document.querySelectorAll('body > .p-dlg-grund').forEach((x) => x.remove()); scrollTo(0, 0);
      await f(); await warte(900); await messen(name); await foto(name);
      for (const y of rollen) { scrollTo(0, y); await foto(name + '-' + y); }
      scrollTo(0, 0);
    } catch (e) { ok('Szene ' + name, false, e.stack || String(e)); }
  };

  async function technik() {
    const C = window.Capacitor, stand = await (await echt('app/stand.json')).json(), mp3 = Object.keys(stand.dateien).filter((p) => p.endsWith('.mp3'))[0];
    const r = await echt(mp3), b = await r.blob(); ok('Musik-Datei ladbar', (r.ok || r.status === 0) && b.size > 1000, { datei: mp3, status: r.status, bytes: b.size });
    ok('Musik läuft', !!(await bis(() => window._musicAudio && !window._musicAudio.paused, 6000)));
    ok('sicherer Kontext, Verschlüsselung', isSecureContext && !!crypto.subtle);
    const stimmen = await bis(() => { const s = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')); return s.length && s; }, 5000); ok('englische Stimmen', !!stimmen, stimmen ? stimmen.length + ' · ' + stimmen[0].name : 'keine');
    ok('Erweiterungen da', ['Stand', 'AppleAnmelden', 'App', 'Browser', 'SystemBars'].every((p) => C.isPluginAvailable(p)), ['Stand', 'AppleAnmelden', 'App', 'Browser', 'SystemBars'].filter((p) => !C.isPluginAvailable(p)).join());
    ok('Test-Helfer nicht in der App', !window.talerTest);
    const ein = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').length; melde('info', 'Mikrofone im Simulator: ' + ein);
    try { const s = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }), warte(8000).then(() => { throw new Error('keine Antwort'); })]); ok('Mikrofon', s.getAudioTracks().length === 1); s.getTracks().forEach((t) => t.stop()); } catch (e) { ok('Mikrofon', false, String(e)); }
    const t = performance.now(), modell = await Promise.race([window._voskLoad(), warte(60000)]); ok('Spracherkennung lädt', !!modell, Math.round(performance.now() - t) + ' ms');
    try { await C.Plugins.Browser.open({ url: MAC + 'hallo' }); await foto('browser'); await C.Plugins.Browser.close(); ok('Safari-Fenster in der App auf und zu', true); } catch (e) { ok('Safari-Fenster in der App auf und zu', false, String(e?.message || e)); }
  }
  async function scannen() {
    const { paddleErkennen, paddleBereit } = await import(new URL('src/modules/scan-paddle.js', document.baseURI)), t = performance.now();
    ok('Foto-Erkennung lädt', !!(await bis(() => paddleBereit(), 60000)), Math.round(performance.now() - t) + ' ms');
    const c = document.createElement('canvas'); c.width = 700; c.height = 260; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 700, 260); x.fillStyle = '#111'; x.font = '48px Helvetica'; x.fillText('window', 40, 100); x.fillText('Fenster', 380, 100); x.fillText('garden', 40, 200); x.fillText('Garten', 380, 200);
    const e = JSON.stringify(await paddleErkennen(x.getImageData(0, 0, 700, 260))); ok('Foto-Erkennung liest', /window/.test(e) && /Garten/.test(e), e.slice(0, 160));
  }
  async function karte(typ) {
    window.showMenu(); window.setActiveMode('campaign'); await warte(200);
    const K = window.SD.campaign; if (!K.run) window.startCampaignRun(); if (!K.run) return false;
    const alle = Object.values(K.run.map.nodes), k = alle.find((x) => x.type === typ) || alle.find((x) => x.type === 'fight'); k.type = typ; K.run.fight = null;
    K.run.pos = alle.find((x) => x.next.includes(k.id))?.id ?? null; window.campaignNode(k.id); return true;
  }

  async function rundgang() {
    await bis(() => da('auth-screen') || da('menu-screen')); await messen('Anmelden'); ok('„Mit Apple anmelden“ sichtbar', da('auth-apple-btn')); await foto('anmelden');
    window.authToggleMode(); await warte(400); await messen('Registrieren'); await foto('registrieren'); window.authToggleMode(); await warte(300);
    $('auth-email').value = nutzer.email; $('auth-password').value = 'geheim123'; $('auth-submit-btn').click();
    ok('Angemeldet, „Los geht’s“ da', !!(await bis(() => da('loading-start-btn')))); await foto('losgehts'); $('loading-start-btn').click(); ok('Menü', !!(await bis(() => da('menu-screen'))));
    window.SD.tourSeen = true; Object.assign(window.SD.campaign, { tourSeen: true, schuljahr: { rolle: 'frei', starts: [] } });
    const { createDeck } = await import(new URL('src/modules/decks.js', document.baseURI)), { statKeyFor } = await import(new URL('src/modules/stats.js', document.baseURI)), { talerTest } = await import(new URL('src/modules/campaign.js', document.baseURI));
    const W = 'Hund dog Katze cat Haus house Baum tree Schule school Freund friend Brot bread Buch book Bett bed Tisch table Stuhl chair Fenster window Regen rain Schnee snow Wind wind Sonne sun'.split(' '), V = W.flatMap((w, i) => (i % 2 ? [] : [{ de: w, en: W[i + 1] }]));
    let id; for (const n of ['Tiere', 'Schule', 'Wetter', 'Garten', 'Küche', 'Stadt', 'Reise', 'Sport']) { id = createDeck(n); const d = window.SD.decks[id]; d.vocab = V.map((v) => ({ ...v })); d.deckPath = 'custom'; for (const v of V) (d.wordStats = d.wordStats || {})[statKeyFor(v.de, v.en, '_mc')] = { asked: 3, correct: 3, wrong: 0, recent: '111' }; }
    talerTest(50); window.persist(); window.showMenu(); window.setActiveMode('vocab');
    await technik();
    await szene('vokabeln', () => { window.showMenu(); window.setActiveMode('vocab'); }, [60, 200]);
    await szene('profil', () => window.showProfile(), [60, 260]);
    await szene('verwalten', () => window.openVocabManager(id), [70, 300]);
    await szene('einstellungen', () => window.showEinstellungen(), [80]);
    await szene('figur', () => window.showCharacter());
    await szene('formen', () => { window.showMenu(); window.setActiveMode('irregular'); }, [200]);
    await szene('ueben', () => window.startGameWithDeck(id, 'vocab'));
    await szene('ende', () => window.showScreen('end-screen'));
    await szene('dialog', () => { window.showMenu(); window.esConfirm({ icon: '🔑', title: 'Lang', body: 'Text '.repeat(250) }); });
    await szene('karte', async () => { window.showMenu(); window.setActiveMode('campaign'); await warte(200); if (!window.SD.campaign.run) window.startCampaignRun(); }, [200]);
    await szene('feuer', () => karte('rest')); document.querySelectorAll('.rest-ov').forEach((x) => x.remove());
    await szene('tour', () => { window.showMenu(); window.tourAnsehen(); }); document.body.classList.remove('tour-aktiv');
    await szene('scan', () => { window.openVocabManager(id); window.vmTab('scan'); }); await scannen();
    await szene('kampf', async () => { await karte('fight'); await warte(3500); ok('Kampf offen', !!$('cf-overlay')); const o = $('cf-overlay'); ok('Kampf passt ohne Rollen', !o || o.scrollHeight <= o.clientHeight + 1, o ? [o.scrollHeight, o.clientHeight] : ''); });
    const C = window.Capacitor;
    const adresse = new Promise((r) => C.Plugins.App.addListener('appUrlOpen', (e) => r(e.url))); melde('info', 'openurl: ' + await (await echt(MAC + 'adresse')).text()); await foto('ruecksprung'); ok('Rücksprung in die App (Google-Anmeldung)', (await Promise.race([adresse, warte(25000)])) === 'de.vondu.app://anmeldung?error=access_denied');
  }

  addEventListener('load', async () => {
    let v = '?'; try { v = (await import(new URL('src/modules/config.js', document.baseURI))).APP_VERSION; } catch (e) { melde('FEHLER', String(e)); }
    const s = getComputedStyle(document.documentElement);
    const { aufgabe } = await (await echt(MAC + 'melden', { method: 'POST', body: JSON.stringify({ art: 'start', was: { version: v, adresse: location.href, klassen: document.documentElement.className, oben: s.getPropertyValue('--rand-o'), unten: s.getPropertyValue('--rand-u'), breite: innerWidth, hoehe: innerHeight, geraet: navigator.userAgent } }) })).json();
    if (aufgabe !== 'rundgang') return;
    try { await rundgang(); } catch (e) { ok('Rundgang', false, e.stack || String(e)); }
    melde('fertig', '');
  });
})();
