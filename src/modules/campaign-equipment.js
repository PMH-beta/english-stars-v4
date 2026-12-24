// src/modules/campaign-equipment.js
// Ausrüstung der Kampagne: 9 Slots, ALLE Items kommen aus der Schmiede.
// Es gibt KEIN Inventar und KEINE Baupläne: Items werden live aus dem
// Schmiede-Stand abgeleitet (wie Waffen seit Phase 1) — eine Station baut das
// vom Kind gewählte Objekt (Waffe ODER Rüstungsteil) in zwei Materialien:
// seit 16.12.2026 nur 🥇 Gold (Simple Past und Past Participle gemischt); alle 5 Teile fertig
// (inkl. Verzaubern-Slot) = ✨ Verzaubert. Angelegt wird per Item-Id
// `f:<stationIdx>:<past|pp>` in SD.campaign.equipment (profiles.campaign jsonb).
//
// Tränke (💎 Schatz): 3 zufällige zur Wahl, run-gebunden (run.potions), im
// Kampf spielbar — Definitionen hier, Kampf-Logik in campaign-fight.js.

import { handyRand } from './config.js';
import { HP_MAX, FIST_DMG, WEAPON_BASE_DMG, WEAPON_GOLD_BONUS, EQUIP_EFFECT, RUESTUNG_SCHUTZ, TALISMAN_BONUS, RING_POTION_BONUS, RING_POTION_BONUS_GOLD, RING_GOLD_NEHMEN, COMPANION_GUARDS, WEAPON_PERK, PERK_SCHWERT_DMG, PERK_DOLCH_DODGE, PERK_SPEER_BOSS, PERK_AXT_ELITE, PERK_HAMMER_MULT, PERK_STAB_MS, PERK_BOGEN_FIGHT, PERK_KOLBEN_GUARD, POTION_CHOICES, POTION_HEAL, POTION_POWER, POTION_TIME_MS, POTION_TIME_WAVES, TEIL_WIRKUNG } from './campaign-balance.js';
import { getConstellations, forgeObject, objektName, FORGE_OBJECTS } from './irregular-verbs.js';
import { schrittLit, SLOTS_PER_FORM } from './irregular-game.js';
import { stageHTMLFor, petSVG, ensureAvatar } from './avatar.js';
import { paintStages } from './hero.js';
import { itemTag } from './world.js';
import { raumMalen } from './raum.js';
import { persist } from './storage.js';
import { markDirty } from './sync.js';
import { commitDirty } from './dialog.js';
import { iconHTML } from './pixel-icons.js';

// px = Pixelsymbol des leeren Fachs (Pastell-Design); icon bleibt als Notnagel
// fuer Stellen, die noch Text erwarten.
// kurz = Beschriftung unter dem Fach (8.1), mehrzahl = Kopf der Tasche („Waffen · 4“).
export const SLOTS = {
  weapon:    { icon: '⚔️', px: 'sword',  name: 'Waffe',       kurz: 'Waffe',    mehrzahl: 'Waffen',     desc: 'Schaden pro gewonnener Welle' },
  head:      { icon: '🪖', px: 'helm',   name: 'Helm',        kurz: 'Helm',     mehrzahl: 'Helme',      desc: 'wehrt verlorene Wellen ab' },
  body:      { icon: '🛡️', px: 'shield', name: 'Rüstung',     kurz: 'Rüstung',  mehrzahl: 'Rüstungen',  desc: 'mehr Leben, weniger Schaden' },
  arms:      { icon: '🧤', px: 'glove',  name: 'Handschuhe',  kurz: 'Handsch.', mehrzahl: 'Handschuhe', desc: 'mehr Zeit pro Minispiel' },
  legs:      { icon: '🥾', px: 'boots',  name: 'Stiefel',     kurz: 'Stiefel',  mehrzahl: 'Stiefel',    desc: 'Chance auszuweichen' },
  talisman:  { icon: '🧿', px: 'orb',    name: 'Talisman',    kurz: 'Talisman', mehrzahl: 'Talismane',  desc: `+${TALISMAN_BONUS.gold} Schaden in Formen-Wellen` },   // nur Gold (16.12.2026)
  ring1:     { icon: '💍', px: 'ring',   name: 'Ring',        kurz: 'Ring',     mehrzahl: 'Ringe',      desc: 'mehr Trank-Auswahl am Schatz' },
  companion: { icon: '🐾', px: 'paw',    name: 'Gefährte',    kurz: 'Gefährte', mehrzahl: 'Gefährten',  desc: 'fängt Fehlgriffe im Buchstabensturm ab' },
};
const SLOT_TYPE = { ring1: 'ring' };   // sonst = Slot-Key selbst

// Vorteil-Text eines Objekts (Objekt-Wahl in der Schmiede + Picker hier).
export function objectPerkText(ob) {
  if (ob.slot === 'weapon') return WEAPON_PERK[ob.type]?.text || '';
  const tw = TEIL_WIRKUNG[ob.type]?.gold;   // nur Gold (16.12.2026)
  if (tw) {   // Formen ×3: Wirkung des Fachs, dazu die Nebenwirkung
    const haupt = ob.slot === 'talisman' ? 'mehr Schaden in Formen-Wellen' : SLOTS[ob.slot === 'ring' ? 'ring1' : ob.slot]?.desc;
    const neben = Object.keys(tw).filter((k) => !_HAUPT[ob.slot]?.includes(k)).map((k) => _WIRK[k].kurz);
    return neben.length ? `${haupt}, dazu ${neben.join(' und ')}` : haupt;
  }
  const slotKey = ob.slot === 'ring' ? 'ring1' : ob.slot === 'companion' ? 'companion' : ob.slot;
  return SLOTS[slotKey]?.desc || '';
}

// Text ohne Emojis (die Vorteil-Texte tragen noch „🌀-Elite", „👾 Wortgeister").
export const ohneEmoji = (t) => String(t || '').replace(/\p{Extended_Pictographic}\uFE0F?-?\s*/gu, '').trim();

// Werte eines Schmiede-Objekts in einer Form für die Info 5.2 (F-09): Zeilen
// { px, label, wert, sub }. Fertig heißt immer „verzaubert" (alle 5 Teile).
export function objectInfoRows(type, which, fertig) {
  const ob = { type, slot: (forgeSlotOf(type)) };
  const gold = which === 'pp';
  const bald = fertig >= SLOTS_PER_FORM ? '' : `sobald alle ${SLOTS_PER_FORM} Teile fertig sind`;
  if (ob.slot === 'weapon') {
    const dmg = WEAPON_BASE_DMG + SLOTS_PER_FORM + (type === 'schwert' ? PERK_SCHWERT_DMG : 0) + (gold ? WEAPON_GOLD_BONUS : 0);
    const perkPx = { dolch: 'boots', speer: 'crown', axt: 'orb', stab: 'glove', streitkolben: 'helm' }[type] || 'sword';
    const vt = waffenVorteil(type);   // mit Feld der Karte, wenn der Vorteil nur gegen eine Gegner-Art wirkt
    const rows = [
      { px: 'sword', label: 'Schaden', wert: String(dmg), sub: bald },
      { px: vt?.px || perkPx, knoten: vt?.knoten, label: 'Eigenschaft', wert: vt?.text || ohneEmoji(WEAPON_PERK[type]?.text) },
    ];
    if (!gold) rows.push({ px: 'coin', label: 'Gold-Fassung', wert: `+${WEAPON_GOLD_BONUS} Schaden`, sub: 'mit dem Past Participle' });
    rows.push({ px: 'glove', label: 'Ohne Waffe (Faust)', wert: String(FIST_DMG) });
    return rows;
  }
  if (TEIL_WIRKUNG[type]) {   // Formen ×3: eigene Wirkung, erste Zeile = Hauptwirkung
    const rows = _wirkZeilen(_teilWirkung(type, which)).map((z, i) => ({ px: z.px, label: i ? 'Dazu' : 'Wirkung', wert: z.text, sub: i ? '' : bald }));
    if (!gold) rows.push({ px: 'coin', label: 'Gold-Fassung', wert: _wirkZeilen(_teilWirkung(type, 'pp')).map((z) => z.text).join(', '), sub: 'mit dem Past Participle' });
    return rows;
  }
  const slotKey = ob.slot === 'ring' ? 'ring1' : ob.slot;
  const wert = (w) => {
    const it = { which: w, tier: 'verzaubert' };
    if (ob.slot === 'head') return `${_equipVal('head', it)}× Abwehr`;
    if (ob.slot === 'body') return _ruestungText(it);
    if (ob.slot === 'arms') return `+${_equipVal('arms', it) / 1000} s Zeit`;
    if (ob.slot === 'legs') return `+${Math.round(_equipVal('legs', it) * 100)} % Ausweichen`;
    if (ob.slot === 'talisman') return _formenText(_taliBonus(it));
    if (ob.slot === 'ring') return _ringText({ which: w });
    if (ob.slot === 'companion') return _gefaehrteText(COMPANION_GUARDS[w === 'past' ? 'stahl' : 'gold']);
    return '';
  };
  const rows = [{ px: SLOTS[slotKey]?.px || 'star', label: 'Wirkung', wert: wert(which), sub: bald }];
  if (!gold && wert('pp') !== wert('past')) rows.push({ px: 'coin', label: ['gefaehrte', 'talisman', 'ring'].includes(type) ? objektName(type, 'pp') : 'Gold-Fassung', wert: wert('pp'), sub: 'mit dem Past Participle' });
  return rows;
}
// Fach eines Objekt-Typs (Waffe oder Rüstungsteil) — wie forgeObject().slot.
function forgeSlotOf(type) {
  return FORGE_OBJECTS.find((o) => o.type === type)?.slot || 'weapon';   // Formen ×3: auch die neuen Teile
}

// ── SD-Zugriff (mit Default-Reparatur, wie campaign.js _camp) ────────────────
function _eq() {
  const SD = window.SD;
  if (!SD.campaign || typeof SD.campaign !== 'object') SD.campaign = { claimed: [], talerSpent: 0, run: null };
  const c = SD.campaign;
  if (!c.equipment || typeof c.equipment !== 'object') c.equipment = {};
  // Es gibt nur noch EINEN Ring-Slot — alten ring2-Stand nach ring1 retten.
  if (c.equipment.ring2) {
    if (!c.equipment.ring1) c.equipment.ring1 = c.equipment.ring2;
    delete c.equipment.ring2;
  }
  // Nur Gold (16.12.2026): ein angelegtes Stahl-Teil wird zum Gold-Teil derselben Station.
  for (const k of Object.keys(c.equipment)) {
    const v = c.equipment[k];
    if (typeof v === 'string' && /^f:\d+:past$/.test(v)) c.equipment[k] = v.slice(0, -4) + 'pp';
  }
  return c;
}
function _save() {
  persist(window.SD);
  if (window.currentUser) { markDirty('profile'); commitDirty(); }
}

// ── Geschmiedete Items (live abgeleitet, keine Persistenz) ───────────────────
// Pro Station ein Item — erst wenn ALLE 5 Teile fertig geschmiedet sind
// (halbfertige Werkstücke sind noch keine Ausrüstung). Fertig = Stufe „verzaubert".
// Seit 16.12.2026 nur noch Gold (Nutzer: „Stahl und Gold weglassen“): je Station EIN
// Teil, which = 'pp', Id f:<idx>:pp — so bleiben angelegte Gold-Teile gültig, alte
// Stahl-Ids (f:<idx>:past) stellt _eq() auf Gold um. Waffen: Schaden = Basis + Teile
// (+ Schwert-Vorteil) + Gold.
export function forgedItems() {
  const out = [];
  for (const c of getConstellations()) {
    for (const which of ['pp']) {
      let lit = 0;
      for (let i = 0; i < SLOTS_PER_FORM; i++) if (schrittLit(c.verbs, i)) lit++;
      if (lit < SLOTS_PER_FORM) continue;
      const ob = forgeObject(c.idx, which);
      const tier = 'verzaubert';
      // Name trägt IMMER die Form (Stahl/Gold, bei Schmuck Silber/Gold, objektName) —
      // „Verzaubert" ist nur die Ausbaustufe (✨-Suffix), sonst wären zwei fertige
      // Teile ununterscheidbar.
      const item = {
        id: `f:${c.idx}:${which}`,
        type: ob.type, slot: ob.slot, icon: ob.icon,
        name: `${objektName(ob.type, which)}${tier === 'verzaubert' ? ' ✨' : ''}`,
        station: c.name, which, tier, parts: lit,
      };
      if (ob.slot === 'weapon') {
        item.dmg = WEAPON_BASE_DMG + lit + (ob.type === 'schwert' ? PERK_SCHWERT_DMG : 0)
          + (which === 'pp' ? WEAPON_GOLD_BONUS : 0);   // Gold = stärkeres Material
      }
      out.push(item);
    }
  }
  return out;
}
function _itemById(id) { return id ? forgedItems().find(i => i.id === id) : null; }

// Angelegte Waffe — Auswahl aus dem Waffen-Slot, sonst automatisch die beste;
// ganz ohne Schmiede-Fortschritt kämpft die Faust. equipment.weapon = 'none'
// heißt: bewusst abgelegt → Slot bleibt LEER (Faust), keine Auto-Beste mehr.
// Parametrisiert über die equipment-Map, damit die Profil-Vorschau mitrechnet.
const FIST = { dmg: FIST_DMG, icon: '👊', name: 'Faust', type: null, which: null, parts: 0 };
function _weaponOf(equipment) {
  if (equipment.weapon === 'none') return { ...FIST };
  const sel = _itemById(equipment.weapon);
  if (sel && sel.slot === 'weapon') return sel;
  let best = { ...FIST };
  for (const w of forgedItems()) if (w.slot === 'weapon' && w.dmg > best.dmg) best = w;
  return best;
}
export function equippedWeapon() { return _weaponOf(_eq().equipment); }

// Trägt das Kind dieses Item? Die automatisch angelegte beste Waffe zählt mit —
// sonst hieße ihr Knopf „Anlegen", obwohl sie längst in der Hand liegt.
function _wornKeyOf(c, it) {
  const k = Object.keys(SLOTS).find(key => c.equipment[key] === it.id);
  if (k) return k;
  if (it.slot === 'weapon' && c.equipment.weapon !== 'none' && _weaponOf(c.equipment).id === it.id) return 'weapon';
  return null;
}

// ── Effekte der angelegten Items (vom Kampf & den Drops gelesen) ─────────────
// Rüstungs-Wirkung = Material (Stahl/Gold) + Verzaubert-Bonus obendrauf.
function _equipVal(slot, it) {
  const e = EQUIP_EFFECT[slot];
  return e[it.which === 'past' ? 'stahl' : 'gold'] + (it.tier === 'verzaubert' ? e.verzaubert : 0);
}
// Talisman und Ring nach Material (F-100): Sonnen-Talisman und Kronenring wirken
// stärker als die Silber-Versionen.
const _taliBonus = (it) => TALISMAN_BONUS[it.which === 'pp' ? 'gold' : 'stahl'];
// B-04 (10.12.2026): Rüstung = mehr Leben UND Schutz (weniger Schaden je Treffer).
const _schutz = (it) => RUESTUNG_SCHUTZ[it.which === 'pp' ? 'gold' : 'stahl'];
const _ruestungText = (it) => `+${_equipVal('body', it)} Leben, −${_schutz(it)} Schaden je Treffer`;
const _ringBonus = (it) => (it.which === 'pp' ? RING_POTION_BONUS_GOLD : RING_POTION_BONUS);
const _formenText = (n) => `+${n} Schaden in Formen-Wellen`;
const _trankText = (n) => `+${n} ${n === 1 ? 'Trank' : 'Tränke'} zur Wahl`;
const _ringNehmen = (it) => (it.which === 'pp' ? RING_GOLD_NEHMEN : 1);
const _ringText = (it) => _trankText(_ringBonus(it)) + (_ringNehmen(it) > 1 ? `, ${_ringNehmen(it)} nehmen` : '');
// K-6 (24.11.2026): der Gefährte fängt nur im Buchstabensturm — der Text sagt es jetzt.
const _gefaehrteText = (n) => `fängt ${n} Fehler pro Kampf im Buchstabensturm`;

// Formen ×3 (16.12.2026): die neuen Teile wirken nach TEIL_WIRKUNG (campaign-balance.js),
// je Material. Hauptwirkung je Fach — sie steht zuerst, der Rest ist die Nebenwirkung.
const _HAUPT = { head: ['abwehr'], body: ['leben', 'schutz'], arms: ['zeit'], legs: ['ausweichen'], ring: ['trank'], talisman: ['formen'], companion: ['fang'] };
const _sek = (ms) => String(ms / 1000).replace('.', ',');
const _WIRK = {   // Symbol, Text mit Zahl (Karte, Info), kurz ohne Zahl (Objekt-Wahl)
  abwehr:     { px: 'helm',   text: (n) => `${n}× Abwehr`,                         kurz: 'Abwehr' },
  leben:      { px: 'heart',  text: (n) => `+${n} Leben`,                          kurz: 'mehr Leben' },
  schutz:     { px: 'shield', text: (n) => `−${n} Schaden je Treffer`,              kurz: 'weniger Schaden' },
  zeit:       { px: 'glove',  text: (n) => `+${_sek(n)} s Zeit`,                    kurz: 'mehr Zeit' },
  ausweichen: { px: 'boots',  text: (n) => `+${Math.round(n * 100)} % Ausweichen`,  kurz: 'Ausweichen' },
  formen:     { px: 'orb',    text: (n) => _formenText(n),                          kurz: 'Schaden in Formen-Wellen' },
  trank:      { px: 'potion', text: (n) => _trankText(n),                           kurz: 'mehr Trank-Auswahl' },
  fang:       { px: 'paw',    text: (n) => _gefaehrteText(n),                       kurz: 'Gefährte fängt Fehler' },
};
const _teilWirkung = (type, which) => TEIL_WIRKUNG[type]?.[which === 'pp' ? 'gold' : 'stahl'] || null;
const _teilName = (type) => FORGE_OBJECTS.find((o) => o.type === type)?.name || type;
// Zeilen einer Wirkung; Leben und Schutz stehen wie bei der Rüstung in einer Zeile.
function _wirkZeilen(w) {
  if (!w) return [];
  const beide = w.leben && w.schutz;
  const out = beide ? [{ px: 'heart', text: `+${w.leben} Leben, −${w.schutz} Schaden je Treffer` }] : [];
  for (const [k, n] of Object.entries(w)) {
    if (!n || (beide && (k === 'leben' || k === 'schutz'))) continue;
    out.push({ px: _WIRK[k].px, text: _WIRK[k].text(n) });
  }
  return out;
}
// fake = { key, it }: dieses Teil gilt als angelegt (Vorschau eines noch nicht begonnenen Teils).
function _effectsOf(equipment, fake) {
  const get = (k) => {
    if (fake && fake.key === k) return fake.it;
    const it = _itemById(equipment[k]);
    return (it && it.slot === (SLOT_TYPE[k] || k)) ? it : null;
  };
  // ausweichQuellen/abwehrQuellen: [Name, Anteil] in der Reihenfolge, in der der Kampf
  // sie prüft — nur für die Meldung („Ausgewichen! · Umhangrüstung“).
  const eff = { hpBonus: 0, schutz: 0, timeBonusMs: 0, dodge: 0, headGuards: 0, talisman: false, talismanBonus: 0, companionGuards: 0, potionBonus: 0, potionNehmen: 1, ausweichQuellen: [], abwehrQuellen: [] };
  // Formen ×3: ein neues Teil wirkt nach TEIL_WIRKUNG; true = erledigt.
  const neu = (it) => {
    const w = _teilWirkung(it.type, it.which);
    if (!w) return false;
    eff.hpBonus += w.leben || 0; eff.schutz += w.schutz || 0; eff.timeBonusMs += w.zeit || 0;
    eff.dodge += w.ausweichen || 0; eff.headGuards += w.abwehr || 0; eff.talismanBonus += w.formen || 0;
    eff.potionBonus += w.trank || 0; eff.companionGuards += w.fang || 0;
    if (w.ausweichen) eff.ausweichQuellen.push([_teilName(it.type), w.ausweichen]);
    if (w.abwehr) eff.abwehrQuellen.push([_teilName(it.type), w.abwehr]);
    return true;
  };
  const legs = get('legs');
  if (legs && !neu(legs)) { eff.dodge += _equipVal('legs', legs); eff.ausweichQuellen.push(['Stiefel', _equipVal('legs', legs)]); }
  const head = get('head');
  if (head && !neu(head)) { eff.headGuards += _equipVal('head', head); eff.abwehrQuellen.push(['Helm', _equipVal('head', head)]); }
  const body = get('body'); if (body && !neu(body)) { eff.hpBonus += _equipVal('body', body); eff.schutz += _schutz(body); }
  const arms = get('arms'); if (arms && !neu(arms)) eff.timeBonusMs += _equipVal('arms', arms);
  const tali = get('talisman');
  if (tali && !neu(tali)) eff.talismanBonus += _taliBonus(tali);
  const comp = get('companion');
  if (comp && !neu(comp)) eff.companionGuards += COMPANION_GUARDS[comp.which === 'past' ? 'stahl' : 'gold'] || 0;
  const ring = get('ring1');
  if (ring && !neu(ring)) { eff.potionBonus += _ringBonus(ring); eff.potionNehmen = _ringNehmen(ring); }
  eff.talisman = eff.talismanBonus > 0;
  // Waffen-Typ-Vorteile, die wie Ausrüstung wirken (Dolch/Stab/Streitkolben).
  const w = fake?.key === 'weapon' ? fake.it : _weaponOf(equipment);
  if (w.type === 'dolch') { eff.dodge += PERK_DOLCH_DODGE; eff.ausweichQuellen.push(['Dolch', PERK_DOLCH_DODGE]); }
  if (w.type === 'stab') eff.timeBonusMs += PERK_STAB_MS;
  if (w.type === 'streitkolben') { eff.headGuards += PERK_KOLBEN_GUARD; eff.abwehrQuellen.push(['Helm', PERK_KOLBEN_GUARD]); }
  return eff;
}
export function equipEffects() { return _effectsOf(_eq().equipment); }

// ── Tränke ───────────────────────────────────────────────────────────────────
export const POTIONS = {
  heal:   { icon: '❤️', name: 'Heiltrank',   desc: `+${POTION_HEAL} Leben sofort` },
  shield: { icon: '🛡️', name: 'Schildtrank', desc: 'Wehrt eine verlorene Welle ab' },
  power:  { icon: '💪', name: 'Krafttrank',  desc: `+${POTION_POWER} Schaden bis Kampfende` },
  time:   { icon: '⏳', name: 'Zeittrank',   desc: `+${POTION_TIME_MS / 1000} Sekunden in den nächsten ${POTION_TIME_WAVES} Wellen` },
};

// Kachelfarbe je Trank; gezeichnet wird überall dasselbe Pixel-Icon „potion"
// (Fragmente 6.6, 6.8, 7.4). Den Krafttrank zeigt kein Fragment — Pfirsich ist
// ein Vorschlag, damit er sich von den drei anderen abhebt.
export const POTION_TON = {
  heal: 'var(--p-rosa)', shield: 'var(--p-blau)', time: 'var(--p-lila)', power: 'var(--p-pfirsich)',
};

// Gleiche Tränke zu EINEM Feld zusammenfassen (Reihenfolge des ersten Auftretens),
// damit die Leiste bei vielen Tränken nicht überläuft. index = Platz im Array, den
// ein Klick verbraucht (der erste dieser Sorte).
export function potionStacks(list) {
  const out = [];
  const at = {};
  (Array.isArray(list) ? list : []).forEach((k, i) => {
    if (!POTIONS[k]) return;
    if (at[k] == null) { at[k] = out.length; out.push({ key: k, count: 1, index: i }); }
    else out[at[k]].count++;
  });
  return out;
}

// 💎 Schatz: Wahl-Overlay mit 3 (+ Ring-Bonus) zufälligen Tränken. onPick(keys)
// bekommt die Wahl als Liste — Zustand (run.potions) verwaltet der Aufrufer (campaign.js).
// Mit dem Kronenring nimmt man 2 (K-2): beide sind gewählt, ein Tipp auf einen
// anderen ersetzt den zuerst gewählten.
export function openPotionChoice({ onPick }) {
  const keys = Object.keys(POTIONS);
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
  const eff = equipEffects();
  const n = Math.min(keys.length, POTION_CHOICES + eff.potionBonus);
  const nehmen = Math.max(1, Math.min(n, eff.potionNehmen || 1));
  const choices = keys.slice(0, n);
  const gewaehlt = choices.slice(0, nehmen);   // Reihenfolge = wann gewählt
  // Fragment 6.6 (F-33): Antippen wählt aus (Gold + Haken, der erste ist
  // vorgewählt), erst „Nehmen“ nimmt den Trank — ein versehentlicher Tipp nimmt
  // so nicht gleich den falschen.
  const ov = document.createElement('div');
  ov.className = 'p-dlg-grund p-schatz-grund';
  ov.dataset.zurueck = 'bleibt';   // T2/M10: Schatz bleibt offen, bis ein Trank genommen ist
  ov.innerHTML = `<div class="p-dlg-karte p-schatz-karte">
    <div class="p-schatz-emblem">${iconHTML('box', 42)}</div>
    <div class="p-schatz-titel">Schatz gefunden!</div>
    <div class="p-schatz-sub">${nehmen > 1 ? 'Wähle zwei Tränke für diesen Lauf' : 'Wähle einen Trank für diesen Lauf'}</div>
    <div class="p-schatz-liste">
    ${choices.map((k, i) => `<button class="p-schatz-zeile${i < nehmen ? ' is-gewaehlt' : ''}" data-potion="${k}">
      <span class="p-schatz-kachel" style="background:${POTION_TON[k]}">${iconHTML('potion', 28)}</span>
      <span class="p-wachs"><span class="p-schatz-name">${POTIONS[k].name}</span><span class="p-schatz-text">${POTIONS[k].desc}</span></span>
      <span class="p-schatz-haken">${iconHTML('check', 14)}</span>
    </button>`).join('')}
    </div>
    <button class="p-schatz-nehmen">Nehmen</button>
  </div>`;
  ov.addEventListener('click', (e) => {
    const b = e.target.closest('[data-potion]');
    if (b) {
      const k = b.dataset.potion;
      if (!gewaehlt.includes(k)) { gewaehlt.push(k); if (gewaehlt.length > nehmen) gewaehlt.shift(); }
      ov.querySelectorAll('.p-schatz-zeile').forEach((z) => z.classList.toggle('is-gewaehlt', gewaehlt.includes(z.dataset.potion)));
      return;
    }
    if (!e.target.closest('.p-schatz-nehmen')) return;
    if (!gewaehlt.length) return;
    ov.remove();
    onPick(gewaehlt.slice());
  });
  document.body.appendChild(ov);
}

// ── Ausrüstung im Profil (8.1) ───────────────────────────────────────────────
// Links/rechts die Fächer, in der Mitte die Bühne: Figur MIT angelegter
// Ausrüstung und (falls angelegt) dem Gefährten, 3×. Darunter die Kampf-Werte
// als Kacheln und — sobald ein Fach angewählt ist — die Tasche mit allen Teilen
// dieses Fachs und der Karte des angewählten Teils.

const PD_LEFT = ['head', 'body', 'arms', 'legs'];
const PD_RIGHT = ['weapon', 'talisman', 'ring1', 'companion'];   // Waffe oben, Gefährte unten

// Angelegte Items als gear-Map für den Sprite (avatarSVG opts.gear).
function _gearMap(c) {
  const get = (k) => {
    const it = _itemById(c.equipment[k]);
    return (it && it.slot === (SLOT_TYPE[k] || k)) ? it : null;
  };
  const g = {};
  for (const k of ['head', 'body', 'arms', 'legs', 'talisman', 'companion']) {
    const it = get(k);
    if (it) g[k] = it;
  }
  g.ring = get('ring1') || undefined;
  const w = equippedWeapon();
  if (w.type) g.weapon = w;
  return g;
}

// Angelegte Ausrüstung als gear-Map von außen (Kampf-Szene: Spieler-Sprite).
export function equippedGearMap() { return _gearMap(_eq()); }

// ── Vorschau eines noch nicht begonnenen Teils (Formen ×3, Nutzer 16.12.2026) ─
// Das Teil so, als wäre es fertig (alle 5 Teile) und angelegt — für das Fenster
// „Starten / Abbrechen“ der Schmiede: Figur damit und die Werte gegenüber jetzt.
function _vorschauItem(type, which) {
  const ob = FORGE_OBJECTS.find((o) => o.type === type);
  if (!ob) return null;
  const it = { id: 'vorschau', type, slot: ob.slot, icon: ob.icon, which, tier: 'verzaubert', parts: SLOTS_PER_FORM, name: objektName(type, which) };
  if (ob.slot === 'weapon') it.dmg = WEAPON_BASE_DMG + SLOTS_PER_FORM + (type === 'schwert' ? PERK_SCHWERT_DMG : 0) + (which === 'pp' ? WEAPON_GOLD_BONUS : 0);
  return it;
}
export function vorschauGearMap(type, which) {
  const g = equippedGearMap(), it = _vorschauItem(type, which);
  if (it) g[it.slot] = it;
  return g;
}
// Nur die Werte, die sich beim Anlegen ändern: davor die Änderung als Chip, rechts der
// jetzige Wert (wie im Profil). '' = nichts ändert sich.
export function vorschauWerteHTML(type, which) {
  const it = _vorschauItem(type, which);
  if (!it) return '';
  const c = _eq(), cur = _statVals(c.equipment), neu = _statVals(c.equipment, { key: _slotKeyOf(it), it });
  return _aenderung(cur, neu, cur);
}
// Geänderte Werte als Zeilen im Look des getragenen Teils (Nutzer 16.12.2026: „mit diesem
// grünen … beziehungsweise dann halt rot … den Look and Feel für alles andere übernehmen“):
// Zeile mint bzw. rosa, davor die Änderung als Chip (grün +, rot −), rechts der Wert aus `wert`.
function _aenderung(von, nach, wert) {
  return _werteBlock(STAT_DEFS.filter((d) => nach[d.key] !== von[d.key]).map((d) =>
    `<div class="pf-wert ${nach[d.key] > von[d.key] ? 'is-plus' : 'is-minus'}">${iconHTML(d.px, 14)}<span class="pf-wert-lbl">${d.label}</span>`
    + `<span class="p-wachs"></span><span class="pf-wert-beitrag">${_anteil(d.key, nach[d.key] - von[d.key])}</span>`
    + `<span class="pf-wert-zahl">${d.fmt(wert[d.key])}</span></div>`));
}
// Werte-Zeilen als Tabelle; ab 3 Zeilen zwei Tabellen nebeneinander wie im Profil, damit das
// Teil-Fenster bei jedem Teil gleich hoch bleiben kann. '' ohne Zeilen.
function _werteBlock(zeilen) {
  if (!zeilen.length) return '';
  if (zeilen.length < 3) return `<div class="pf-werte p-tv-werte"><div class="pf-werte-tabelle">${zeilen.join('')}</div></div>`;
  const h = Math.ceil(zeilen.length / 2);
  return `<div class="pf-werte"><div class="pf-werte-tabelle">${zeilen.slice(0, h).join('')}</div><div class="pf-werte-tabelle">${zeilen.slice(h).join('')}</div></div>`;
}

// Werte-Block fürs Teil-Fenster (16.12.2026): Wird das Teil getragen, steht da, was es
// gerade bringt (mint, Anteil als Chip); sonst, was sich beim Anlegen ändern würde.
// { kopf, html } — html '' heißt: nichts ändert sich.
export function teilWerte(type) {
  const c = _eq();
  const it = forgedItems().find((i) => i.type === type);
  const key = it && _wornKeyOf(c, it);
  if (!key) return { kopf: 'Gegenüber jetzt', html: vorschauWerteHTML(type, 'pp') };
  const cur = _statVals(c.equipment), ohne = _statVals({ ...c.equipment, [key]: key === 'weapon' ? 'none' : null });
  return { kopf: 'Das bringt es dir gerade', html: _aenderung(ohne, cur, cur) };
}

// Station fertig geschmiedet (Nutzer 16.12.2026: „dann wird es automatisch angezogen …
// Das Ding ist jetzt automatisch angelegt“): das neue Teil in sein Fach legen. Gibt die
// Werte-Zeilen „gegenüber vorher“ zurück (Chip = Änderung, rechts der neue Wert), null ohne Teil.
export function teilAnlegen(idx) {
  const it = _itemById(`f:${idx}:pp`);
  if (!it) return null;
  if (brauchtGefaehrte(it)) return { type: it.type, html: '', imInventar: true };   // Zubehör ohne Gefährten bleibt im Inventar
  const c = _eq(), vorher = _statVals(c.equipment);
  _equipInto(c, it);
  _save();
  const nachher = _statVals(c.equipment);
  return { type: it.type, html: _aenderung(vorher, nachher, nachher) };
}

// Angewählter Slot — zu Beginn KEINER: die Startansicht ist nur der Charakter
// mit seinen Feldern. Erst ein Antippen zeigt die Tasche mit den passenden
// Teilen darunter; nochmal antippen (oder ein Klick ins Leere) hebt das auf.
let _selSlot = null;

// Getragenes Item eines Slots (Waffe inkl. Auto-Beste), sonst null.
function _wornItem(c, key) {
  if (key === 'weapon') { const w = equippedWeapon(); return w.id ? w : null; }
  const it = _itemById(c.equipment[key]);
  return (it && it.slot === (SLOT_TYPE[key] || key)) ? it : null;
}

// Anzeigename ohne das ✨ — jedes fertige Teil ist verzaubert, das Zeichen
// unterscheidet nichts mehr (und Emojis weichen den Pixel-Icons).
const _anzeigeName = (it) => it.name.replace(/\s*✨$/, '');

// Bild eines Teils (Gegenstand aus pixel-world-fine.js, Stahl bzw. Gold). Geschillert wird seit
// 18.12.2026 nicht mehr (Nutzer: „das Schillernde kann man entfernen“).
const _teilBild = (it, scale) => itemTag(it.type, it.which, scale);

function _slotTile(c, key) {
  const meta = SLOTS[key];
  const it = _wornItem(c, key);
  // Im Fach „Gefährte“ steht das eigene Tier des Kindes (8.1) mit seinem Zubehör am Hals,
  // sonst das Teil.
  const inner = !it ? iconHTML(meta.px, 28, { cls: 'pf-fach-leer' })
    : key === 'companion' ? petSVG(ensureAvatar(window.SD), { scale: 1, comp: it })
    : _teilBild(it, 1);
  const title = it ? `${_anzeigeName(it)} (${it.parts}/${SLOTS_PER_FORM} Teile)` : `${meta.name}: ${meta.desc}`;
  return `<button class="pf-fach${it ? ' is-voll' : ''}${key === _selSlot ? ' is-aktiv' : ''}" data-slot="${key}" title="${title}">`
    + `<span class="pf-fach-kachel">${inner}</span><span class="pf-fach-lbl">${meta.kurz}</span></button>`;
}

// ── Kampf-Werte (echte Spielwerte, nicht nur Boni) ───────────────────────────
// Seit 13.10.2026 (Wunsch des Nutzers: „als Liste wie in RPGs, nicht mit so vielen
// Flächen“) eine Liste statt acht Kacheln (8.1) — Zeilen wie in „Info zur Waffe“
// (5.2); später am Tag auf Wunsch kleiner als zwei Tabellen nebeneinander (je 4).
// Geänderte Zeilen leuchten grün (besser) bzw. rosa (schlechter) und tragen die
// Änderung als Chip links vom Wert.
const STAT_DEFS = [
  { key: 'dmg',      px: 'sword',  label: 'Schaden',    fmt: v => String(v) },
  { key: 'hp',       px: 'heart',  label: 'Leben',      fmt: v => String(v) },
  { key: 'schutz',   px: 'shield', label: 'Schutz',     fmt: v => v ? '−' + v : '—' },   // B-04: weniger Schaden je Treffer
  { key: 'guards',   px: 'helm',   label: 'Abwehr',     fmt: v => v + '×' },
  { key: 'time',     px: 'glove',  label: 'Extra-Zeit', fmt: v => '+' + String(v).replace('.', ',') + ' s' },
  { key: 'dodge',    px: 'boots',  label: 'Ausweichen', fmt: v => v + ' %' },
  { key: 'potion',   px: 'potion', label: 'Tränke',     fmt: v => String(v) },
  { key: 'talisman', px: 'orb',    label: 'Formen',     fmt: v => v ? '+' + v : '—' },   // B-04: Bonus-Schaden in Formen-Wellen (Silber 3, Gold 5)
  { key: 'comp',     px: 'paw',    label: 'Gefährte',   fmt: v => v ? v + '×' : '—' },
];
function _statVals(equipment, fake) {
  const eff = _effectsOf(equipment, fake);
  const w = fake?.key === 'weapon' ? fake.it : _weaponOf(equipment);
  return {
    dmg:      w.dmg,
    hp:       HP_MAX + eff.hpBonus,
    schutz:   eff.schutz,
    guards:   eff.headGuards,
    time:     eff.timeBonusMs / 1000,
    dodge:    Math.round(eff.dodge * 100),
    potion:   POTION_CHOICES + eff.potionBonus,
    talisman: eff.talisman ? eff.talismanBonus : 0,
    comp:     eff.companionGuards,
  };
}

// Angewähltes Teil — seine Karte steht unter der Tasche.
let _selId = null;
function _selectedItem() { return _itemById(_selId) || null; }

// Werte VOR dem letzten Anlegen/Ablegen: die geänderten Zeilen leuchten danach,
// ihre Zahl zählt vom alten Wert hoch. Ein Fachwechsel oder ein Tipp ins Leere
// vergisst den alten Stand.
let _vorherWerte = null;

// Vergleich (Wunsch des Nutzers 15.10.2026): Ist in der Tasche ein Teil angewählt,
// das NICHT getragen wird, zeigen die Tabellen, was sich gegenüber der aktuellen
// Ausrüstung ändern würde — nichts wird angelegt. Der aktuelle Wert bleibt rechts
// an seinem Platz stehen, links davon steht der neue Wert in Farbe mit „←“
// (spiegelverkehrt zu „alt → neu“, damit keine Zahl springt). Das getragene Teil
// selbst zeigt keinen Vergleich. Ohne Pfeile hoch/runter und ohne Animation —
// die Werte ändern sich einfach (Wunsch des Nutzers, später am 15.10.2026).
const _slotKeyOf = (it) => (it.slot === 'ring' ? 'ring1' : it.slot);
function _vorschauWerte(c) {
  const it = _selectedItem();
  return it && !_wornKeyOf(c, it) ? _statVals({ ...c.equipment, [_slotKeyOf(it)]: it.id }) : null;
}

// Werte OHNE das angewählte, getragene Teil (Nutzer 16.12.2026: „wenn ich … meine angelegte
// Waffe … anklicke, dann sehe ich nicht den Wert, den es verbessert“) — die Tabellen zeigen
// daraus, was das Teil beiträgt. Eine abgelegte Waffe ist die Faust ('none').
function _ohneWerte(c) {
  const it = _selectedItem(), key = it && _wornKeyOf(c, it);
  return key ? _statVals({ ...c.equipment, [key]: key === 'weapon' ? 'none' : null }) : null;
}
// Anteil als Chip: „+6“, „+3 s“, „+10 %“, „+1×“.
const _EINHEIT = { guards: '×', time: ' s', dodge: ' %', comp: '×' };
const _anteil = (key, n) => `${n > 0 ? '+' : '−'}${String(Math.round(Math.abs(n) * 10) / 10).replace('.', ',')}${_EINHEIT[key] || ''}`;

function _statsHtml(c) { return _werteTabellen(_statVals(c.equipment), _vorschauWerte(c), _vorherWerte, _ohneWerte(c)); }
function _werteTabellen(cur, vorschau, vorher, ohne) {
  const tiles = STAT_DEFS.map(d => {
    const a = cur[d.key];
    const o = vorher ? vorher[d.key] : a;
    const v = vorschau ? vorschau[d.key] : a;
    const w = ohne ? ohne[d.key] : a;
    let cls = '', links = '';
    if (v !== a) {
      // Vorschau: die Änderung als Chip, der aktuelle Wert bleibt, wo er ist (seit 16.12.2026
      // im Look des getragenen Teils statt „neu ← jetzt“).
      cls = v > a ? ' is-plus' : ' is-minus';
      links = `<span class="pf-wert-beitrag">${_anteil(d.key, v - a)}</span>`;
    } else if (w !== a) {
      // Getragenes Teil angewählt: was es beiträgt, als Chip vor dem Wert.
      cls = a > w ? ' is-plus' : ' is-minus';
      links = `<span class="pf-wert-beitrag">${_anteil(d.key, a - w)}</span>`;
    } else if (o !== a) {
      // Gerade angelegt bzw. abgelegt: die Zeile leuchtet, der Chip zeigt die Änderung.
      cls = a > o ? ' is-plus' : ' is-minus';
      links = `<span class="pf-wert-beitrag">${_anteil(d.key, a - o)}</span>`;
    }
    return `<div class="pf-wert${cls}">${iconHTML(d.px, 14)}<span class="pf-wert-lbl">${d.label}</span>`
      + `<span class="p-wachs"></span>${links}<span class="pf-wert-zahl">${d.fmt(a)}</span></div>`;
  });
  const half = Math.ceil(tiles.length / 2);
  return `<div class="pf-werte"><div class="pf-werte-tabelle">${tiles.slice(0, half).join('')}</div>`
    + `<div class="pf-werte-tabelle">${tiles.slice(half).join('')}</div></div>`;
}

// Feld der Karte im Kleinen (wie in campaign.js NODE: Farbe und Zeichen) — zeigt bei den
// Waffen-Vorteilen, gegen welche Gegner sie wirken (Nutzer 16.12.2026: „mit so kleinen
// Icons … +2 Schaden gegen Bosse oder … an Wortgeistern“).
const _KNOTEN = { fight: ['sword', 'var(--p-pfirsich)'], irregular: ['portal', 'var(--p-lila)'], boss: ['crown', 'var(--p-lila)'] };
export const knotenKachel = (k) => `<span class="pf-knoten" style="background:${_KNOTEN[k][1]}">${iconHTML(_KNOTEN[k][0], 14)}</span>`;
// Bild einer Bonus-Zeile: Feld der Karte oder Pixel-Icon.
export const bonusBild = (b) => (b.knoten ? knotenKachel(b.knoten) : iconHTML(b.px, 14));
// Der Vorteil einer Waffe als Zeile (Info, Vorschau, Profil).
export function waffenVorteil(type) {
  if (type === 'schwert') return { px: 'sword', text: `+${PERK_SCHWERT_DMG} Schaden` };
  if (type === 'dolch') return { px: 'boots', text: `+${Math.round(PERK_DOLCH_DODGE * 100)} % Ausweichen` };
  if (type === 'stab') return { px: 'glove', text: `+${PERK_STAB_MS / 1000} s Zeit pro Minispiel` };
  if (type === 'streitkolben') return { px: 'helm', text: `+${PERK_KOLBEN_GUARD}× Abwehr` };
  if (type === 'speer') return { knoten: 'boss', text: `+${PERK_SPEER_BOSS} Schaden gegen Bosse` };
  if (type === 'axt') return { knoten: 'irregular', text: `+${PERK_AXT_ELITE} Schaden auf Portal-Feldern` };
  if (type === 'bogen') return { knoten: 'fight', text: `+${PERK_BOGEN_FIGHT} Schaden auf Schwert-Feldern` };
  if (type === 'hammer') return { px: 'sword', text: `Erste Welle: ${PERK_HAMMER_MULT}× Schaden` };
  return null;
}

// ALLE Verbesserungen eines Items als kurze Zahlen-Zeilen, je mit dem
// Pixel-Icon des passenden Werts bzw. dem Feld der Karte.
function _itemBonuses(it) {
  if (it.slot === 'weapon') {
    const out = [{ px: 'sword', text: `${it.dmg} Schaden` }];
    const v = it.type !== 'schwert' && waffenVorteil(it.type);   // Schwert: das +1 steckt schon im Schaden
    if (v) out.push(v);
    return out;
  }
  if (_teilWirkung(it.type, it.which)) return _wirkZeilen(_teilWirkung(it.type, it.which));
  if (it.slot === 'head') return [{ px: 'helm', text: `${_equipVal('head', it)}× Abwehr` }];
  if (it.slot === 'body') return [{ px: 'heart', text: _ruestungText(it) }];
  if (it.slot === 'arms') return [{ px: 'glove', text: `+${_equipVal('arms', it) / 1000} s Zeit` }];
  if (it.slot === 'legs') return [{ px: 'boots', text: `+${Math.round(_equipVal('legs', it) * 100)} % Ausweichen` }];
  if (it.slot === 'talisman') return [{ px: 'orb', text: _formenText(_taliBonus(it)) }];
  if (it.slot === 'ring') return [{ px: 'potion', text: _ringText(it) }];
  if (it.slot === 'companion') return [{ px: 'paw', text: _gefaehrteText(COMPANION_GUARDS[it.which === 'past' ? 'stahl' : 'gold']) }];
  return [];
}

// Karte des angewählten Teils (8.1): Bild 2×, Name, „angelegt", Verbesserungen,
// „Anlegen"/„Ablegen"-Knopf (einfacher Weg neben dem Ziehen).
function _previewHtml(c) {
  const it = _selectedItem();
  if (!it) return '';
  const wornKey = _wornKeyOf(c, it);
  return `<div class="pf-karte-teil">
    <span class="pf-teil-bild">${_teilBild(it, 2)}</span>
    <div class="pf-teil-info">
      <div class="pf-teil-kopf"><span class="pf-teil-name">${_anzeigeName(it)}</span></div>
      ${_itemBonuses(it).map(b => `<div class="pf-bonus">${bonusBild(b)}${b.text}</div>`).join('')}
    </div>
    <button class="pf-anlegen${wornKey ? '' : ' is-anlegen'}" data-equip="${it.id}">${wornKey ? iconHTML('close', 14) + 'Ablegen' : 'Anlegen'}</button>
  </div>`;
}

// Auswahl verwerfen — beim Öffnen der Profilseite, damit dort IMMER die leere
// Startansicht steht (Modul-Zustand überlebt sonst den Seitenwechsel).
export function resetEquipmentSelection() { _selSlot = null; _selId = null; _vorherWerte = null; _auswahlHoehe = 0; }

// Höchste bisher gemessene Höhe des Bereichs „Tasche + Karte" — er schrumpft beim
// Fachwechsel nicht wieder (z. B. Karte mit zweizeiligem Vorteil), erst beim Zuklappen.
let _auswahlHoehe = 0;

export function renderEquipmentPanel() {
  const host = document.getElementById('prof-equip-section');
  if (!host) return;
  const c = _eq();

  // Tasche: alle Teile des angewählten Fachs in vollen Zeilen à BAG_COLS
  // Plätzen (muss zu .pf-tasche im CSS passen); das getragene trägt einen Haken.
  // Ohne angewähltes Fach bleibt der ganze Teil unter den Werten weg.
  let bagHtml = '';
  if (_selSlot) {
    const BAG_COLS = 6;
    const meta = SLOTS[_selSlot];
    const slotType = SLOT_TYPE[_selSlot] || _selSlot;
    const alle = forgedItems();
    const allOfSlot = alle.filter(i => i.slot === slotType);
    const worn = _wornItem(c, _selSlot);
    // Jede Tasche so viele Reihen wie die vollste — sonst änderte sich beim
    // Fachwechsel die Höhe und alles darunter rutschte (Wunsch 14.10.2026).
    const reihen = Math.max(1, ...Object.keys(SLOTS).map(k => Math.ceil(alle.filter(i => i.slot === (SLOT_TYPE[k] || k)).length / BAG_COLS)));
    const capacity = reihen * BAG_COLS;
    // Bild so groß, wie die Kachel es ganzzahlig zulässt (Teile sind höchstens 32 × 36):
    // am Handy 1×, am PC 2× (Wunsch des Nutzers 15.10.2026: dort waren sie winzig).
    const kachel = ((host.clientWidth || 358) - (BAG_COLS - 1) * 6) / BAG_COLS;
    const bildS = Math.max(1, Math.floor((kachel - 14) / 36));
    let inv = allOfSlot.map(it => `<button class="pf-teil${it.id === _selId ? ' is-gewaehlt' : ''}" data-item="${it.id}"
        title="${_anzeigeName(it)} (${it.parts}/${SLOTS_PER_FORM} Teile, ${it.station})">
        ${_teilBild(it, bildS)}${worn && worn.id === it.id ? '<span class="pf-teil-an">Angelegt</span>' : ''}
      </button>`).join('');
    for (let i = allOfSlot.length; i < capacity; i++) inv += `<div class="pf-teil is-leer" title="Leerer Platz"></div>`;
    const emptyHint = allOfSlot.length ? '' : `<div class="pf-leer">Noch nichts geschmiedet. Das baust du unter „Formen“.</div>`;
    // Unter der Tasche ist immer Platz für die Teil-Karte reserviert (auch ohne
    // angewähltes Teil), damit beim Wechsel nichts nachrückt.
    bagHtml = `<div class="pf-auswahl">
      <div class="pf-tasche-kopf"><span class="pf-tasche-titel">${iconHTML(meta.px, 14)}${meta.mehrzahl} · ${allOfSlot.length}</span>
        ${allOfSlot.length ? '<span class="pf-tasche-hinweis">Antippen = vergleichen</span>' : ''}</div>
      <div class="pf-tasche">${inv}</div>
      <div class="pf-auswahl-unten">${_previewHtml(c)}${emptyHint}</div>
    </div>`;
  }

  const gear = _gearMap(c);
  host.innerHTML = `
    <div class="pf-abschnitt">${iconHTML('shield', 28)}<span class="pf-abschnitt-titel">Ausrüstung</span><span class="pf-abschnitt-linie"></span></div>
    <div class="pf-puppe">
      <div class="pf-spalte">${PD_LEFT.map(k => _slotTile(c, k)).join('')}</div>
      <div class="pf-buehne">${stageHTMLFor(window.SD, gear, 3)}</div>
      <div class="pf-spalte">${PD_RIGHT.map(k => _slotTile(c, k)).join('')}</div>
    </div>
    ${_statsHtml(c)}
    ${bagHtml}`;

  // Bühne 3× wie im Entwurf; passt sie auf einem schmalen Handy nicht, 2×
  // (nur ganzzahlig, Regel 6).
  const buehne = host.querySelector('.pf-buehne');
  const cv = buehne && buehne.querySelector('canvas');
  const klein = !!(cv && buehne.clientWidth && cv.offsetWidth > buehne.clientWidth);
  if (klein) buehne.innerHTML = stageHTMLFor(window.SD, gear, 2);
  raumMalen(buehne, { fuss: 6, s: klein ? 2 : 3, thema: (window.SD.avatar || {}).raum || 0 });   // gewählter Raum hinter der Figur (raum.js)
  paintStages(host);   // Bühne und schillernde Bilder (Fach, Tasche, Karte): Bild 0 sofort

  const auswahl = host.querySelector('.pf-auswahl');
  if (auswahl) {
    _auswahlHoehe = Math.max(_auswahlHoehe, auswahl.offsetHeight);
    auswahl.style.minHeight = _auswahlHoehe + 'px';
  } else _auswahlHoehe = 0;

  if (!host._pdWired) {
    host._pdWired = true;
    host.addEventListener('click', _onPanelClick);
    host.addEventListener('pointerdown', _onPointerDown);
  }
}

// Nach dem Antippen eines Fachs Tasche und Teil-Karte (mit „Anlegen“/„Ablegen“)
// ganz ins Bild holen — höchstens so weit, dass
// die Puppe oben im Bild bleibt (Wunsch des Nutzers 14.10.2026: die Karte lag
// unter dem Bildschirmrand bzw. unter dem Musikknopf).
function _tascheInsBild() {
  const host = document.getElementById('prof-equip-section');
  const puppe = host && host.querySelector('.pf-puppe');
  const ziel = host && host.querySelector('.pf-auswahl');   // mit dem reservierten Platz für die Karte
  if (!puppe || !ziel) return;
  const hoehe = window.innerHeight - handyRand().unten;
  const frei = hoehe - 12;   // Musikknopf gibt es seit SW-5 nicht mehr
  const kb = ziel.getBoundingClientRect();
  // Unterkante des Anlegen/Ablegen-Knopfs — ohne Karte dort, wo er im reservierten
  // Platz säße (10 Abstand + halbe Karte 50 + halber Knopf 22). So rollt das erste
  // Antippen gleich weit, egal welches Fach, und ein späterer Knopf ist frei.
  const knopf = host.querySelector('.pf-anlegen'), platz = host.querySelector('.pf-auswahl-unten');
  const knopfUnten = knopf ? knopf.getBoundingClientRect().bottom : (platz ? platz.getBoundingClientRect().top + 82 : kb.bottom);
  let um = kb.bottom - frei;                       // am liebsten: ganzer Bereich frei
  const grenze = puppe.getBoundingClientRect().top - 8;
  if (um > grenze) {
    // Kleine Handys: beides geht nicht. Dann mindestens Knopf frei und Bereich ganz
    // im Bild; die Puppe rutscht nur so weit wie dafür nötig aus dem Bild.
    um = Math.max(grenze, knopfUnten - frei, kb.bottom - (hoehe - 8));
    um = Math.min(um, kb.top - 8);
  }
  if (um < 1) return;
  const ruhig = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollBy({ top: um, behavior: ruhig ? 'auto' : 'smooth' });
}

// Zubehör (Halsband, Glöckchen, Pfeife, Futterbeutel) trägt der Gefährte: ohne geschmiedeten Gefährten lässt es sich
// nicht anlegen, es bleibt im Inventar (Nutzer 18.12.2026: „wenn man … Halsband oder Glöckchen … freispielt und Gefährte noch
// nicht … soll dann eine Meldung kommen … erst Gefährte freispielen … ist im Inventar dann automatisch“). Schon angelegtes
// Zubehör aus älteren Ständen bleibt, wie es ist.
export const GEFAEHRTE_FEHLT = 'Erst Gefährte freispielen';
export function brauchtGefaehrte(it) {
  return !!it && it.slot === 'companion' && it.type !== 'gefaehrte' && !forgedItems().some((x) => x.type === 'gefaehrte');
}

// Item in den passenden Slot legen (Ring-Items landen im ring1-Slot).
function _equipInto(c, it) {
  c.equipment[it.slot === 'ring' ? 'ring1' : it.slot] = it.id;
}

function _onPanelClick(e) {
  if (_dragDone) { _dragDone = false; return; }   // Drop war kein Klick
  const c = _eq();
  const eqBtn = e.target.closest('[data-equip]');
  if (eqBtn) {
    // „Anlegen"/„Ablegen"-Knopf der Vorschau-Karte. Abgelegte Waffe → 'none'
    // (Slot bleibt leer, Faust) — sonst käme sofort die Auto-Beste zurück.
    const it = _itemById(eqBtn.dataset.equip);
    if (!it) return;
    const wornKey = _wornKeyOf(c, it);
    if (!wornKey && brauchtGefaehrte(it)) { window.esToast?.(GEFAEHRTE_FEHLT, 2600, { icon: 'lock', fehler: true }); return; }
    _vorherWerte = _statVals(c.equipment);
    if (wornKey) c.equipment[wornKey] = wornKey === 'weapon' ? 'none' : null;
    else _equipInto(c, it);
    _save();
    // Das Teil bleibt angewählt; nach dem Ablegen steht links wieder, was das
    // Anlegen brächte.
    renderEquipmentPanel();
    return;
  }
  const itemBtn = e.target.closest('[data-item]');
  if (itemBtn) {
    // Antippen = vergleichen (Wunsch des Nutzers 15.10.2026, ändert F-57 „Antippen =
    // anlegen“): das Teil wird nur angewählt, die Werte zeigen, was sich gegenüber der
    // aktuellen Ausrüstung ändern würde; angelegt wird mit dem Knopf „Anlegen“ (oder
    // durch Ziehen). Das getragene Teil zeigt keinen Vergleich.
    const it = _itemById(itemBtn.dataset.item);
    if (!it) return;
    _selId = it.id;
    _vorherWerte = null;
    renderEquipmentPanel();
    return;
  }
  const slotBtn = e.target.closest('[data-slot]');
  if (slotBtn) {
    // Slot antippen = anwählen → Tasche zeigt die passenden Teile; trägt der
    // Slot ein Item, wird DAS angewählt (Karte unter der Tasche, „Ablegen").
    // Denselben Slot nochmal antippen = abwählen → Tasche verschwindet wieder.
    const key = slotBtn.dataset.slot;
    const warOffen = !!_selSlot;
    _vorherWerte = null;
    if (_selSlot === key) { _selSlot = null; _selId = null; }
    else {
      _selSlot = key;
      const worn = _wornItem(c, key);
      if (worn) {
        // Das getragene Teil wird angewählt — ohne Vergleich (Wunsch des Nutzers
        // 15.10.2026: verglichen wird immer mit dem, was gerade angelegt ist; hebt
        // „leuchtet gegenüber dem leeren Fach“ vom 13.10. auf).
        _selId = worn.id;
      } else {
        const sel = _selectedItem();
        if (sel && sel.slot !== (SLOT_TYPE[key] || key)) _selId = null;   // Auswahl passt nicht mehr
      }
    }
    renderEquipmentPanel();
    // Nur beim ersten Aufklappen rollen — beim Wechsel zwischen Fächern bleibt
    // alles stehen (der Bereich ist dafür gleich hoch, s. renderEquipmentPanel).
    if (_selSlot && !warOffen) _tascheInsBild();
    return;
  }
  // Klick ins Leere (kein Item, kein Slot, keine Karte) = Auswahl aufheben.
  if ((_selId || _selSlot) && !e.target.closest('.pf-karte-teil')) {
    _selId = null;
    _selSlot = null;
    _vorherWerte = null;
    renderEquipmentPanel();
  }
}

// ── Ziehen aus der Tasche auf einen Slot (Pointer Events, touch-tauglich) ────
// Touch: kurz HALTEN packt die Kachel (vorher darf der Finger die Seite
// scrollen — CSS touch-action:pan-y), Maus: ab 8 px Bewegung. Darunter bleibt
// es ein Klick = Auswahl; passende Slots leuchten, Loslassen legt an.
let _drag = null, _dragDone = false;
const HOLD_MS = 220;

function _slotMatches(key, it) { return (SLOT_TYPE[key] || key) === it.slot; }
function _slotUnder(e, it) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const s = el && el.closest ? el.closest('.pf-fach') : null;
  return (s && _slotMatches(s.dataset.slot, it)) ? s : null;
}

function _onPointerDown(e) {
  const btn = e.target.closest('.pf-teil[data-item]');
  if (!btn) return;
  const it = _itemById(btn.dataset.item);
  if (!it) return;
  _drag = { it, btn, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, ghost: null, holdTimer: null };
  // Touch: erst nach kurzem Halten wird gepackt — ein sofortiges Wischen bleibt Scrollen.
  if (e.pointerType !== 'mouse') _drag.holdTimer = setTimeout(() => { if (_drag) _startCarry(); }, HOLD_MS);
  window.addEventListener('pointermove', _onPointerMove);
  window.addEventListener('pointerup', _onPointerUp);
  window.addEventListener('pointercancel', _onPointerCancel);
  window.addEventListener('touchmove', _onTouchMove, { passive: false });
}

// Kachel „gepackt": Original bleibt blass zurück, eine Kachel-Kopie hängt am Finger.
function _startCarry() {
  const d = _drag;
  const g = document.createElement('div');
  g.className = 'pf-zieh';
  g.innerHTML = _teilBild(d.it, 1);
  paintStages(g);
  g.style.left = d.x + 'px';
  g.style.top = d.y + 'px';
  document.body.appendChild(g);
  d.ghost = g;
  d.btn.classList.add('is-gezogen');
  document.querySelectorAll('.pf-fach').forEach(el => {
    if (_slotMatches(el.dataset.slot, d.it)) el.classList.add('drop-ok');
  });
}

// Beim Tragen darf die Seite nicht mitscrollen — der allererste (noch
// abbrechbare) touchmove wird geschluckt, danach gehören die Events uns.
function _onTouchMove(e) {
  if (_drag && _drag.ghost && e.cancelable) e.preventDefault();
}

function _onPointerMove(e) {
  const d = _drag;
  if (!d) return;
  d.x = e.clientX;
  d.y = e.clientY;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 8) return;
    // Touch bewegt sich VOR dem Halten → das ist Scrollen, kein Zug.
    if (d.holdTimer) { _cleanupDrag(); return; }
    _startCarry();   // Maus: ab 8 px wird gezogen
  }
  d.ghost.style.left = e.clientX + 'px';
  d.ghost.style.top = e.clientY + 'px';
  document.querySelectorAll('.pf-fach.drop-hover').forEach(el => el.classList.remove('drop-hover'));
  const s = _slotUnder(e, d.it);
  if (s) s.classList.add('drop-hover');
}

function _onPointerUp(e) {
  const d = _drag;
  _cleanupDrag();
  if (!d || !d.ghost) return;    // keine Bewegung → normaler Klick (Auswahl)
  _dragDone = true;              // den direkt folgenden click-Event schlucken
  setTimeout(() => { _dragDone = false; }, 0);
  const s = _slotUnder(e, d.it);
  if (!s) return;
  const c = _eq();
  if (brauchtGefaehrte(d.it) && !Object.keys(SLOTS).some(k => c.equipment[k] === d.it.id)) { window.esToast?.(GEFAEHRTE_FEHLT, 2600, { icon: 'lock', fehler: true }); return; }
  _vorherWerte = _statVals(c.equipment);
  const wornKey = Object.keys(SLOTS).find(k => c.equipment[k] === d.it.id);
  if (wornKey) c.equipment[wornKey] = null;
  _equipInto(c, d.it);
  _selSlot = s.dataset.slot;   // Ziel-Slot bleibt offen → Tasche bleibt sichtbar
  _selId = d.it.id;            // angelegtes Item bleibt angewählt → Werte bleiben sichtbar
  _save();
  renderEquipmentPanel();
}

function _onPointerCancel() { _cleanupDrag(); }

function _cleanupDrag() {
  if (_drag && _drag.holdTimer) clearTimeout(_drag.holdTimer);
  if (_drag && _drag.ghost) _drag.ghost.remove();
  if (_drag && _drag.btn) _drag.btn.classList.remove('is-gezogen');
  document.querySelectorAll('.pf-fach.drop-ok, .pf-fach.drop-hover')
    .forEach(el => el.classList.remove('drop-ok', 'drop-hover'));
  _drag = null;
  window.removeEventListener('pointermove', _onPointerMove);
  window.removeEventListener('pointerup', _onPointerUp);
  window.removeEventListener('pointercancel', _onPointerCancel);
  window.removeEventListener('touchmove', _onTouchMove);
}
