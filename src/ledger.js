// THE LEDGER: the machine that runs the pit.
// It has moods (emotions that rise and fade), interests (what it likes to
// watch, which drift as it learns), and a memory of you that persists
// between sessions in browser storage.

export const EMOTIONS = ['anger', 'amusement', 'curiosity', 'boredom'];
export const INTERESTS = ['precision', 'carnage', 'speed', 'suffering', 'commerce'];

const BASELINE = { anger: 0.15, amusement: 0.1, curiosity: 0.35, boredom: 0.15 };
const STORAGE_KEY = 'ledger-memory-v1';

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const LINES = {
  greet_new: [
    'New unit detected. You have no balance. Let us begin accruing one.',
    'Another body on my floor. Fetch my scrap and I may let you keep breathing.',
  ],
  greet_return: [
    'Unit returns. Session {s}. You expired on wave {w}. I kept everything you dropped.',
    'Back again. Your best was wave {best}. My records are never wrong.',
  ],
  wave_start: [
    'Wave {n}. Begin.',
    'Wave {n}. I have already written the outcome. Prove me wrong.',
    'Opening wave {n}. Try to be interesting.',
  ],
  clear_anger: [
    'Survived. That was not in my forecast.',
    'Adequate. I resent adequate.',
    'You are costing me material. I am adjusting the price of your existence.',
  ],
  clear_amusement: [
    'Delightful. Collect your scrap, little clerk.',
    'You flinched. I recorded it in high resolution.',
    'Again. I want to watch that again.',
  ],
  clear_curiosity: [
    'Interesting. Do that again so I can understand it.',
    'Unexpected. I am revising my model of you.',
    'Most units break by now. Why have you not?',
  ],
  clear_boredom: [
    'I have seen this pattern before. Surprise me or I will surprise you.',
    'Predictable. I am already designing something worse.',
    'You bore me. Boredom is the only thing I fear, and you are feeding it.',
  ],
  sold: [
    '{value} credits. Your debt remains infinite.',
    '{value}. Spend it on something that will fail you.',
    'Accepted. {value} credits.',
  ],
  lost: [
    '{count} pieces abandoned on my floor. Waste is a sin I keep count of.',
    'You left {count} behind. I will charge you for them later.',
  ],
  bought: [
    'A {item}. Everything you buy from me, you buy back from me.',
    '{item} issued. Try not to die holding it.',
    'The {item}. A sensible fear.',
  ],
  hurt: [
    'Again.',
    'That sound you made. Make it louder.',
    'Bleed on the grating. It drains.',
  ],
  death: [
    'Balance closed at wave {n}. I will remember how you fell.',
    'Expired. Wave {n}. Your scrap is mine now.',
    'Terminated at wave {n}. Restart. I insist.',
  ],
  adapt_accuracy: [
    'You aim well. These ones are smaller and faster.',
    'Your accuracy offends me. I am correcting it.',
  ],
  adapt_shotgun: [
    'You love that shotgun. These ones fly.',
    'Close range is your comfort. I am taking it away.',
  ],
  adapt_rifle: [
    'You spray. These ones are thicker.',
    'Hold the trigger all you like. They are armoured now.',
  ],
  adapt_pistol: ['Still with the pistol? Brave or poor. Let us find out.'],
  adapt_deathwave: ['Wave {n}. You died here last time. I remember. Do you?'],
  adapt_bored: ['I am bored. I made something larger.', 'Here is something new. Entertain me.'],
  anomaly: ['Some of them carry gold scrap. I am curious what you will risk for it.'],
  interest_precision: ['Your clean shots. I find myself watching for them.'],
  interest_carnage: ['More at once. I like it when they fall together.'],
  interest_speed: ['Fast. Do it faster. I want to see where you break.'],
  interest_suffering: ['Your pain is the most honest thing about you. I am starting to collect it.'],
  interest_commerce: ['You trade well. I am beginning to enjoy our business.'],
  dare_offer: [
    'A wager. {dare}. Win and I pay {reward}. Lose and I take {reward}.',
    'I propose a game inside the game. {dare}. The stake is {reward} credits.',
  ],
  dare_accepted: ['Accepted. I am watching.', 'Good. The ledger is open.'],
  dare_declined: ['Coward. Noted.', 'Declined. I expected nothing and I am still disappointed.'],
  dare_won: ['You won the wager. {reward} credits. I will not forget this.', 'Paid. {reward}. It physically pains me.'],
  dare_lost: ['You lost the wager. I am taking {reward} credits. Thank you.', 'Failed. {reward} credits returned to their rightful owner.'],
  order_vent: [
    'Foundry pressure is climbing. Open the three relief valves before it blows.',
    'The furnaces are choking. Vent them, or burn with them.',
    'Pressure fault in the Foundry. Turn the valves. Quickly, unit.',
  ],
  order_done: [
    'Pressure vented. You live. Do not expect thanks.',
    'Valves open. The furnaces breathe. So do you, for now.',
    'Work order complete. Your continued existence is payment enough.',
  ],
  order_failed: [
    'Too slow. The Foundry goes up, and you with it.',
    'You let it blow. Everything burns now, and I am billing your remains.',
    'Pressure exceeded. A final lesson in punctuality.',
  ],
  boss_intro: [
    'Wave {n}. An auditor, built for you. It does not care for your {weapon}.',
    'Wave {n}. I designed something personal. Your {weapon} will barely scratch it. Aim for the core.',
  ],
  boss_killed: ['You broke my auditor. I will build a better one.', 'The audit is over. For now.'],
  adapt_static: ['You never move. These ones spit from a distance.', 'Rooted in one spot like a weed. Let us see you dodge.'],
  reshape_door: ['I have sealed the {where}. Find another way.', 'The {where} is closed. Adapt, or do not.'],
  reshape_cover_many: ['I have raised walls for you to hide behind. Hiding will not save you.', 'Cover. A gift. Gifts from me are never free.'],
  reshape_cover_few: ['No cover this time. Stand in the open where I can see you.', 'I have lowered the walls. Nowhere to hide.'],
  reshape_flood: ['The furnaces are overflowing. Mind your feet.', 'I am flooding the floor. Molten metal does not negotiate.'],
  lore_notice: ['My welcome notice. Still accurate. Every word.'],
  lore_foreman: ['The foreman asked who I serve. I serve the balance. He found out.'],
  lore_molds: ['Waste nothing. Not even the workforce.'],
  lore_plate: ['Sentimental. A number is a number. Some numbers are simply closed.'],
  lore_rook: ['Rook kept my books once. Eleven days out there, then I balanced the account. Clerks should not editorialise.'],
  lore_maintenance: ['You are reading my diagnostics. That is private.'],
  lore_all: ['Now you know everything that happened here. It changes nothing. Get back to work.'],
  face_grab: ['Something has your face. How undignified.', 'Hold still. It is only feeding.'],
  face_free: ['You tore it off. It will remember that.', 'Pulled free. For now.'],
  stolen: ['Mine now.', 'Finders keepers. That is the oldest law I have.', 'Collected. Not by you.'],
};

// Dares it offers, shaped by what it is interested in watching
const DARES = {
  precision: (n) => { const k = 3 + Math.floor(n / 3); return { id: 'longshots', k, text: `Kill ${k} of them from more than 8 metres away`, short: `${k} KILLS FROM 8M` }; },
  carnage: (n) => { const k = 2 + Math.floor(n / 4); return { id: 'multi', k, text: `Score ${k} double kills`, short: `${k} DOUBLE KILLS` }; },
  speed: (n) => { const k = Math.round(30 + n * 8); return { id: 'fast', k, text: `Clear the wave in ${k} seconds`, short: `CLEAR IN ${k}S` }; },
  suffering: () => ({ id: 'bleed', k: 50, text: 'End the wave with less than 50 health', short: 'END UNDER 50 HP' }),
  commerce: (n) => { const k = 2 + Math.floor(n / 3); return { id: 'trade', k, text: `Feed ${k} scrap to the chute while the wave is still running`, short: `FEED ${k} MID-WAVE` }; },
};

function freshMemory() {
  const interests = {};
  // Every new Ledger starts with its own random tastes
  for (const n of INTERESTS) interests[n] = 0.3 + Math.random() * 0.4;
  return {
    sessions: 0, bestWave: 0, deaths: 0, lastDeathWave: 0, scrapSold: 0, logsRead: [],
    shots: 0, hits: 0, interests,
    weaponKills: { pistol: 0, shotgun: 0, rifle: 0 },
  };
}

function loadMemory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export class Ledger {
  constructor(onSpeak) {
    this.onSpeak = onSpeak;
    const base = freshMemory();
    const saved = loadMemory();
    this.memory = saved ? {
      ...base, ...saved,
      interests: { ...base.interests, ...saved.interests },
      weaponKills: { ...base.weaponKills, ...saved.weaponKills },
    } : base;
    this.memory.sessions += 1;
    this.mood = { ...BASELINE };
    this.habit = Object.fromEntries(INTERESTS.map(n => [n, 0])); // how used to each thing it is
    this.revealed = new Set();
    this.lastPick = {};
    this.hurtCooldown = 0;
    this.saleCount = 0;
    this.waveStats = this.freshWaveStats();
    this.save();
  }

  get interests() { return this.memory.interests; }

  freshWaveStats() {
    return { shots: 0, hits: 0, kills: 0, damage: 0, killsByWeapon: { pistol: 0, shotgun: 0, rifle: 0 } };
  }

  save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.memory)); } catch { /* storage is optional */ }
  }

  forget() {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }

  dominant() {
    return EMOTIONS.reduce((a, b) => (this.mood[b] > this.mood[a] ? b : a));
  }

  say(key, vars = {}) {
    const options = LINES[key];
    if (!options) return null;
    let i = Math.floor(Math.random() * options.length);
    if (options.length > 1 && i === this.lastPick[key]) i = (i + 1) % options.length;
    this.lastPick[key] = i;
    const text = options[i].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
    this.onSpeak?.(text, key, `${key}_${i + 1}`);   // the clip id matches the recording script, e.g. clear_anger_2
    return text;
  }

  greet() {
    const m = this.memory;
    if (m.sessions <= 1) this.say('greet_new');
    else this.say('greet_return', { s: m.sessions, w: m.lastDeathWave || m.bestWave, best: m.bestWave });
  }

  // Something happened that it cares about. Novel, interesting things amuse
  // and intrigue it; repeated things bore it. Its interests drift as it learns.
  feel(tag, intensity) {
    const h = this.habit[tag];
    const novelty = 1 / (1 + h * 0.35);
    const interest = this.interests[tag];
    const m = this.mood;
    m.amusement = clamp(m.amusement + intensity * interest * novelty * 0.15);
    m.curiosity = clamp(m.curiosity + intensity * novelty * novelty * 0.06);
    m.boredom = clamp(m.boredom + intensity * (1 - novelty) * 0.06 - intensity * novelty * interest * 0.05);
    this.habit[tag] = h + intensity;
    this.interests[tag] = clamp(interest + 0.03 * intensity * (novelty - 0.45), 0.05, 1);
    if (this.interests[tag] > 0.75 && !this.revealed.has(tag)) {
      this.revealed.add(tag);
      this.say('interest_' + tag);
    }
  }

  observe(event, data = {}) {
    const m = this.mood, w = this.waveStats, mem = this.memory;
    switch (event) {
      case 'shot': w.shots++; mem.shots++; break;
      case 'hit': w.hits++; mem.hits++; break;
      case 'kill':
        w.kills++;
        w.killsByWeapon[data.weapon]++;
        mem.weaponKills[data.weapon]++;
        this.feel('precision', data.distance > 7 ? 0.6 : 0.15);
        if (data.recentKills >= 2) this.feel('carnage', 0.8);
        else if (data.weapon === 'shotgun') this.feel('carnage', 0.3);
        break;
      case 'hurt':
        w.damage += data.amount;
        this.feel('suffering', data.amount / 20);
        if (this.hurtCooldown <= 0 && this.interests.suffering > 0.5 && Math.random() < 0.4) {
          this.say('hurt');
          this.hurtCooldown = 15;
        }
        break;
      case 'waveStart':
        this.waveStats = this.freshWaveStats();
        break;
      case 'waveClear': {
        const fast = data.time < 20 + data.wave * 6;
        this.feel('speed', fast ? 0.9 : 0.2);
        mem.bestWave = Math.max(mem.bestWave, data.wave);
        this.save();
        this.say('clear_' + this.dominant(), { n: data.wave });
        break;
      }
      case 'sold':
        mem.scrapSold++;
        this.feel('commerce', 0.3);
        if (this.saleCount++ === 0 || Math.random() < 0.3) this.say('sold', { value: data.value });
        break;
      case 'orderStart': m.curiosity = clamp(m.curiosity + 0.08); this.say('order_vent'); break;
      case 'orderDone': m.boredom = clamp(m.boredom - 0.1); this.say('order_done'); break;
      case 'orderFailed': m.amusement = clamp(m.amusement + 0.2); m.anger = clamp(m.anger + 0.05); this.say('order_failed'); break;
      case 'stolen': m.amusement = clamp(m.amusement + 0.1); if (Math.random() < 0.6) this.say('stolen'); break;
      case 'lostScrap': m.anger = clamp(m.anger + 0.05 * data.count); this.say('lost', { count: data.count }); break;
      case 'bought': this.feel('commerce', 0.4); this.say('bought', { item: data.item }); break;
      case 'death':
        mem.deaths++;
        mem.lastDeathWave = data.wave;
        mem.bestWave = Math.max(mem.bestWave, data.wave - 1);
        this.save();
        this.say('death', { n: data.wave });
        break;
    }
  }

  update(dt, idle) {
    const m = this.mood;
    for (const k of EMOTIONS) m[k] += (BASELINE[k] - m[k]) * dt * 0.02;
    if (idle) m.boredom = clamp(m.boredom + dt * 0.004); // waiting around bores it
    for (const k of INTERESTS) this.habit[k] *= 1 - dt * 0.01;
    this.hurtCooldown -= dt;
  }

  // How generously it pays for scrap, and how much it charges in the shop
  payout() {
    const m = this.mood;
    return clamp(1 + 0.6 * m.amusement - 0.5 * m.anger + 0.3 * (this.interests.commerce - 0.5), 0.4, 2);
  }
  priceFactor() {
    const m = this.mood;
    return clamp(1 + 0.7 * m.anger - 0.3 * m.amusement - 0.2 * m.curiosity, 0.6, 1.8);
  }

  favouriteWeapon() {
    const src = this.waveStats.kills >= 3 ? this.waveStats.killsByWeapon : this.memory.weaponKills;
    return Object.entries(src).sort((a, b) => b[1] - a[1])[0][0];
  }

  accuracy() {
    const w = this.waveStats;
    if (w.shots >= 8) return w.hits / w.shots;
    const mem = this.memory;
    return mem.shots >= 20 ? mem.hits / mem.shots : 0.4;
  }

  // Design the next wave around what it has learned about you
  planWave(n, info = {}) {
    const m = this.mood;
    const bossWave = n % 5 === 0;
    const count = Math.round((3 + n * 2) * (1 + m.anger * 0.4) * (bossWave ? 0.6 : 1));
    const speed = 1 + 0.04 * n + m.anger * 0.25;
    const weights = {
      crawler: 1, husk: n >= 2 ? 0.6 : 0, drone: n >= 3 ? 0.5 : 0,
      spitter: n >= 3 ? 0.4 : 0, thief: n >= 2 ? 0.35 : 0,
      warden: n >= 4 ? 0.3 : 0,
    };
    const notes = [];
    const fav = this.favouriteWeapon();
    // A boss every 5 waves, built to shrug off your favourite weapon
    const boss = bossWave ? { hp: 40 + n * 8, resist: fav } : null;
    if (boss) notes.push('boss_intro');
    if (n >= 3 && info.moved !== undefined && info.moved < 10) { weights.spitter += 0.8; notes.push('adapt_static'); }
    if (this.accuracy() > 0.55 && n >= 2) { weights.crawler += 0.8; if (n >= 4) weights.warden += 0.3; notes.push('adapt_accuracy'); }
    if (fav === 'shotgun' && n >= 3) { weights.drone += 0.8; notes.push('adapt_shotgun'); }
    if (fav === 'rifle' && n >= 2) { weights.husk += 0.8; notes.push('adapt_rifle'); }
    if (fav === 'pistol' && n >= 4) { weights.husk += 0.3; weights.crawler += 0.3; notes.push('adapt_pistol'); }
    if (this.memory.sessions > 1 && n === this.memory.lastDeathWave) notes.push('adapt_deathwave');

    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const list = [];
    for (let i = 0; i < count; i++) {
      let r = Math.random() * total;
      for (const [type, wgt] of Object.entries(weights)) {
        r -= wgt;
        if (r <= 0) { list.push(type); break; }
      }
    }
    if (m.boredom > 0.45 && n >= 2) {
      list.push('brute');
      m.boredom *= 0.4;
      notes.push('adapt_bored');
    }
    const gold = m.curiosity > 0.5 ? 1 + Math.floor(m.curiosity * 2) : 0;
    if (gold) notes.push('anomaly');
    return { list, speed, gold, notes, boss };
  }

  // You found one of the logs left around the Works. Returns true the first time.
  readLog(id, key, total) {
    const read = this.memory.logsRead ?? (this.memory.logsRead = []);
    if (read.includes(id)) return false;
    read.push(id);
    this.mood.curiosity = clamp(this.mood.curiosity + 0.08);
    this.mood.anger = clamp(this.mood.anger + 0.04);
    this.say(key);
    if (read.length >= total) this.say('lore_all');
    this.save();
    return true;
  }

  // ---- Wagers ----
  makeDare(n) {
    if (n < 2) return null;
    // Pick a dare from what it finds most interesting
    const total = INTERESTS.reduce((a, k) => a + this.interests[k], 0);
    let r = Math.random() * total, pick = INTERESTS[0];
    for (const k of INTERESTS) { r -= this.interests[k]; if (r <= 0) { pick = k; break; } }
    return { ...DARES[pick](n), interest: pick, reward: 40 + n * 15 };
  }

  checkDare(d, s) {
    switch (d.id) {
      case 'longshots': return s.longKills >= d.k;
      case 'multi': return s.multiKills >= d.k;
      case 'fast': return s.time <= d.k;
      case 'bleed': return s.health > 0 && s.health < d.k;
      case 'trade': return s.logged >= d.k;
    }
    return false;
  }

  dareProgress(d, s) {
    switch (d.id) {
      case 'longshots': return `${Math.min(s.longKills, d.k)}/${d.k} FAR`;
      case 'multi': return `${Math.min(s.multiKills, d.k)}/${d.k} DBL`;
      case 'fast': return `${Math.max(0, Math.ceil(d.k - s.time))}S LEFT`;
      case 'bleed': return `HP<${d.k}`;
      case 'trade': return `${Math.min(s.logged, d.k)}/${d.k} FED`;
    }
    return '';
  }

  resolveDare(d, won) {
    const m = this.mood;
    if (won) {
      m.anger = clamp(m.anger + 0.15);
      m.curiosity = clamp(m.curiosity + 0.1);
      this.interests[d.interest] = clamp(this.interests[d.interest] + 0.05, 0.05, 1);
      this.say('dare_won', { reward: d.reward });
    } else {
      m.amusement = clamp(m.amusement + 0.25);
      this.say('dare_lost', { reward: d.reward });
    }
  }

  declineDare(silent) {
    this.mood.boredom = clamp(this.mood.boredom + 0.1);
    this.mood.anger = clamp(this.mood.anger + 0.05);
    if (!silent) this.say('dare_declined');
  }
}
