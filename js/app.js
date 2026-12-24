/* Aplikasi staff: terima device, senarai job, kemaskini status, serah semula. */
(function () {
  const { STATUS, DEFAULT_TERMS, esc, badge, money, fmtDate, renderReceipt, customerLink } = window.R;
  const app = document.getElementById('app');
  const CLOUD = DB.mode === 'cloud';
  // 'waranti' = app mini OGFIX Waranti (waranti.html); 'main' = app utama (index.html)
  const MODE = document.body.dataset.mode === 'waranti' ? 'waranti' : 'main';

  const ACCESSORIES = ['Kad SIM', 'Memory Card', 'Casing / Cover', 'Charger', 'Kabel', 'Kotak', 'Tempered Glass', 'Pen / Stylus'];
  const CONDITIONS = [
    'Skrin retak',
    'Skrin calar',
    'Belakang retak',
    'Badan calar',
    'Badan kemek / bengkok',
    'Kamera retak',
    'Butang rosak',
    'Pernah terkena air',
    'Terkena air laut',
    'Phone restart-restart',
    'Pernah dibuka / dibaiki',
    'Tidak boleh hidup',
    'Keadaan baik',
  ];
  const PAY_METHODS = ['Tunai', 'Online Transfer', 'DuitNow QR', 'Kad Debit/Kredit', 'E-Wallet'];
  const DEFAULT_SETTINGS = {
    warnMsg: window.R.DEFAULT_WARN,
    name: 'OGFIX',
    phone: '',
    address: '',
    prefix: 'OGF',
    warrantyDays: 30,
    warrantyOptions: 'Tiada waranti = 0\n2 minggu = 14\n1 bulan = 30\n2 bulan = 60\n3 bulan = 90',
    remindDays: 3,
    pics: ['Acap', 'Azim', 'Hakim', 'Haziq', 'Iqbal'],
    slogan: 'Your device lifesaver',
    reviewLink: '',
    greeting: 'Assalamualaikum / Salam Sejahtera',
    siapMsg:
      '{salam} {nama},\n\n{device} anda sudah SIAP dibaiki dan boleh diambil di kedai 😊\n\nNo. Resit: *{resit}*\nKod Ambil: *{kod}*\nBaki bayaran: {harga}\n\nResit digital: {link}\n\nTerima kasih,\n*{kedai}*',
    kadMsg:
      '{salam} {nama},\n\nTerima kasih kerana memilih {kedai}! 🙏 {device} anda telah diambil.\n\n🛡 *INI RESIT WARANTI ANDA*\nNo. Resit: *{resit}*\nKerja dibuat: {kerja}\nTempoh waranti: *{tempoh}*\nSah sehingga: *{tamat}*\n\n👉 Tekan link ni untuk buka Kad Waranti (ada QR):\n{link}\n\n📌 *Penting:*\n• Sila *simpan mesej ini, jangan padam*. Ini bukti waranti anda.\n• Kalau ada masalah dalam tempoh waranti, datang ke kedai dan tunjuk QR dalam link di atas untuk claim.\n• Waranti untuk kerja yang dibuat sahaja.\n\nTerima kasih,\n*{kedai}*',
    commissionTarget: 50000,
    commissionRate: 10,
    showTargetToTech: true,
    reviewMsg:
      'Terima kasih kerana memilih {kedai}! 🙏\n\nKalau berpuas hati dengan servis kami, sudi tak luangkan 1 minit untuk beri review di Google? Ia sangat membantu kedai kecil macam kami:\n{link}',
    abandonDays: 30,
    lateDays: 2,
    quickProblems:
      'Tukar LCD\nTukar bateri\nCharging port\nKamera\nSpeaker\nMic\nButang power / volume\nBack cover\nKena air\nMati / tak boleh on\nSoftware / hang\nLupa password',
    testItems:
      'Skrin / display\nTouch\nKamera depan\nKamera belakang\nSpeaker\nMic\nWiFi / Bluetooth\nFace ID / Fingerprint\nCharging\nButang\nSignal / SIM',
    terms: DEFAULT_TERMS,
  };
  const lines = (txt) =>
    String(txt || '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  const quickList = () => lines(settings.quickProblems != null ? settings.quickProblems : DEFAULT_SETTINGS.quickProblems);
  const testList = () => lines(settings.testItems != null ? settings.testItems : DEFAULT_SETTINGS.testItems);
  /* Ringkasan ujian device semasa diterima (job.test = { items, bad, dead }) */
  function testText(t) {
    if (!t) return '';
    if (t.dead) return 'Device mati / tak boleh diuji';
    return t.bad && t.bad.length ? 'Rosak: ' + t.bad.join(', ') : 'Semua OK';
  }

  let settings = Object.assign({}, DEFAULT_SETTINGS);
  let ready = false;
  let currentView = '';
  let listRefresh = null;
  let viewCleanup = null; // dipanggil bila tukar halaman (cth. berhenti dengar data live)

  /* ---------------- util ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function toast(msg) {
    let t = $('#toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._h);
    toast._h = setTimeout(() => t.classList.remove('show'), 2800);
  }

  /* ---------------- refresh & notis job baru ---------------- */
  // Bunyi "ding-dong" tanpa fail audio. iPhone hanya benarkan bunyi selepas
  // pengguna sentuh skrin sekali, jadi AudioContext dibuka pada sentuhan pertama.
  let audioCtx = null;
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      // nada senyap pendek untuk "membuka" audio di iOS
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      g.gain.value = 0;
      o.connect(g).connect(audioCtx.destination);
      o.start();
      o.stop(audioCtx.currentTime + 0.01);
    } catch (e) {}
  }
  ['pointerdown', 'touchend', 'keydown'].forEach((ev) =>
    document.addEventListener(ev, unlockAudio, { passive: true })
  );
  function playDing() {
    window.__dings = (window.__dings || 0) + 1;
    try {
      if (!audioCtx) unlockAudio();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t0 = audioCtx.currentTime + 0.02;
      [
        [880, 0],
        [660, 0.22],
      ].forEach(([f, d]) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.6);
        o.connect(g).connect(audioCtx.destination);
        o.start(t0 + d);
        o.stop(t0 + d + 0.65);
      });
    } catch (e) {}
  }

  let newJobs = [];
  function clearNewJobs() {
    newJobs = [];
    const bar = $('#newjob-bar');
    if (bar) bar.remove();
  }
  function showNewJob(job) {
    if (newJobs.some((j) => j.id === job.id)) return;
    newJobs.push(job);
    playDing();
    let bar = $('#newjob-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'newjob-bar';
      bar.setAttribute('role', 'status');
      bar.addEventListener('click', (e) => {
        if (e.target.closest('.nj-x')) return clearNewJobs();
        clearNewJobs();
        if (location.hash.replace(/^#\/?/, '') === '') route();
        else location.hash = '#/';
      });
      document.body.appendChild(bar);
    }
    const last = newJobs[newJobs.length - 1];
    const d = last.device || {};
    const what = [d.brand, d.model].filter(Boolean).join(' ') || 'Device';
    const who = (last.customer && last.customer.name) || '';
    const tag = last.warrantyOf ? '🛡 Claim waranti: ' : '';
    const title = newJobs.length === 1 ? '🔔 Job baru masuk' : `🔔 ${newJobs.length} job baru masuk`;
    bar.innerHTML = `<div class="nj-body"><b>${esc(title)}</b><span>${esc(tag + what)}${who ? ' · ' + esc(who) : ''}${
      newJobs.length > 1 ? ' (terkini)' : ''
    }</span></div><span class="nj-go">Tengok ›</span><button type="button" class="nj-x" aria-label="Tutup">✕</button>`;
    bar.classList.remove('pop');
    void bar.offsetWidth;
    bar.classList.add('pop');
  }

  // Ambil data terkini dari server. silent = tiada mesej (auto bila buka semula app)
  let syncing = null;
  async function syncNow(silent) {
    if (!syncing)
      syncing = DB.resync().finally(() => {
        syncing = null;
      });
    const r = await syncing;
    if (ready && ['list', 'saya'].includes(currentView) && listRefresh) await listRefresh();
    if (!silent) toast(r === 'ok' ? '✅ Senarai dikemas kini' : '⚠️ Tiada sambungan internet. Cuba lagi.');
    return r;
  }
  const refreshBtn = (cls = 'small') => `<button type="button" class="btn ${cls} refresh-btn" data-refresh>🔄 Refresh</button>`;
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-refresh]');
    if (!b || b.disabled) return;
    b.disabled = true;
    const label = b.textContent;
    b.textContent = '⏳ Mengemas kini…';
    try {
      await syncNow(false);
    } finally {
      if (b.isConnected) {
        b.disabled = false;
        b.textContent = label;
      }
    }
  });

  function errMsg(err) {
    return DB.friendlyError ? DB.friendlyError(err) : (err && err.message) || String(err);
  }

  function savedToast(result, msg) {
    toast(result === 'pending' ? msg + ' (offline – akan sync bila ada internet)' : msg);
  }

  function num(v) {
    if (v === '' || v == null) return '';
    const n = Number(v);
    return isNaN(n) ? '' : n;
  }

  const waPhone = R.waPhone;

  /* Buka WhatsApp. MESTI dipanggil terus dalam klik (sebelum sebarang await),
     kerana iPhone menyekat tetingkap yang dibuka selepas proses async. */
  function waOpen(phone, text) {
    window.open(R.waUrl(phone, text), '_blank', 'noopener');
  }

  /* Butang hubungi pelanggan: chat WhatsApp kosong (tekan 📞 dalam WhatsApp untuk call) + call biasa.
     Guna <a> terus supaya iPhone tidak menyekat. */
  function contactBtns(job, small) {
    const ph = job && job.customer && job.customer.phone;
    const d = waPhone(ph || '');
    if (!d || d.length < 9) return '';
    const sz = small ? ' small' : '';
    return `<div class="contact-btns">
      <a class="btn wa${sz}" href="${esc(R.waUrl(ph, ''))}" target="_blank" rel="noopener">💬 WhatsApp</a>
      <a class="btn call${sz}" href="tel:+${esc(d)}">📞 Call</a>
    </div>`;
  }

  /* No. mobile Malaysia: 601X + 7/8 digit */
  function phoneLooksOk(p) {
    return /^601\d{8,9}$/.test(waPhone(p));
  }

  function phoneWarn(p) {
    return `No. telefon "${p}" nampak bukan nombor mobile Malaysia (contoh: 012-3456789 / 011-23456789).\n\nWhatsApp mungkin kata nombor tiada. Teruskan juga?`;
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || 'Disalin');
    } catch (e) {
      prompt('Salin teks ini:', text);
    }
  }

  /* Selepas simpan: papar butang besar untuk buka WhatsApp (satu tekan lagi).
     Simpan dahulu, baru buka WhatsApp, supaya status tidak hilang bila app
     ditutup / bertukar ke WhatsApp semasa masih menyimpan. */
  function waPrompt({ title, info, phone, msg, btn, onClose, onWa }) {
    const ov = document.createElement('div');
    ov.className = 'modal wa-prompt';
    ov.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true">
      <h3>${esc(title || '✅ Disimpan')}</h3>
      ${info ? `<p class="small muted">${info}</p>` : ''}
      <button type="button" class="btn wa block big" data-wa>📲 ${esc(btn || 'Hantar mesej ke WhatsApp')}</button>
      <div class="wa-prompt-row">
        <button type="button" class="btn" data-copy>📋 Salin mesej</button>
        <button type="button" class="btn" data-close>Tutup</button>
      </div>
      <p class="small muted">WhatsApp kata nombor tiada? Tutup WhatsApp, tekan butang hijau sekali lagi, atau salin mesej dan tampal sendiri.</p>
    </div>`;
    const close = () => {
      ov.remove();
      document.body.classList.remove('modal-open');
      if (onClose) onClose();
    };
    ov.addEventListener('click', (e) => {
      if (e.target.closest('[data-wa]')) {
        waOpen(phone, msg);
        if (onWa) onWa();
      }
      else if (e.target.closest('[data-copy]')) copyText(msg, 'Mesej disalin – tampal dalam WhatsApp');
      else if (e.target.closest('[data-close]') || e.target === ov) close();
    });
    document.body.appendChild(ov);
    document.body.classList.add('modal-open');
    return close;
  }

  function me() {
    return CLOUD ? DB.userName() : '';
  }

  /* ---------- log perubahan ---------- */
  function actor() {
    return CLOUD ? DB.userEmail() : localStorageGet('lastStaff') || '';
  }

  function addLog(job, action, changes) {
    job.log = (job.log || []).concat([
      { at: new Date().toISOString(), by: actor(), action, changes: changes || [] },
    ]);
  }

  const LOG_FIELDS = [
    ['Nama pelanggan', (j) => j.customer && j.customer.name],
    ['No. telefon', (j) => j.customer && j.customer.phone],
    ['Jenama', (j) => j.device && j.device.brand],
    ['Model', (j) => j.device && j.device.model],
    ['Warna', (j) => j.device && j.device.color],
    ['Passcode', (j) => j.device && j.device.passcode, 'secret'],
    ['Aksesori', (j) => (j.accessories || []).join(', ')],
    ['Aksesori lain', (j) => j.accessoriesOther],
    ['Keadaan', (j) => (j.condition || []).join(', ')],
    ['Catatan keadaan', (j) => j.conditionNote],
    ['Ujian device', (j) => testText(j.test)],
    ['Masalah', (j) => j.problem],
    ['Anggaran harga', (j) => j.estimate, 'money'],
    ['Deposit', (j) => j.deposit, 'money'],
    ['Anggaran siap', (j) => j.eta],
    ['Staff terima', (j) => j.staff],
    ['PIC repair', (j) => j.pic],
    ['Status waranti semasa terima', (j) => (j.intakeWarranty ? INTAKE_WARRANTY[j.intakeWarranty] : '')],
    ['Nota', (j) => j.notes],
  ];

  function fmtVal(v, type) {
    if (v === '' || v == null) return '(kosong)';
    if (type === 'money') return money(v);
    return String(v);
  }

  function diffJob(oldJob, newJob) {
    const out = [];
    LOG_FIELDS.forEach(([label, get, type]) => {
      const a = get(oldJob);
      const b = get(newJob);
      const sa = a == null ? '' : String(a);
      const sb = b == null ? '' : String(b);
      if (sa === sb) return;
      if (type === 'secret') out.push({ f: label, from: sa ? '***' : '(kosong)', to: sb ? '*** (diubah)' : '(dipadam)' });
      else out.push({ f: label, from: fmtVal(a, type), to: fmtVal(b, type) });
    });
    return out;
  }

  const LOG_ACTIONS = {
    cipta: 'Device diterima',
    edit: 'Maklumat diubah',
    status: 'Status ditukar',
    serahan: 'Serahan semula',
    pindah: 'Dipindah ke cloud',
    pulih: 'Dipulihkan dari backup',
    peringatan: 'Peringatan dihantar',
    resit: 'Link resit / kod ambil dijana',
    review: 'Review Google diminta',
    kad: 'Kad Waranti dihantar',
    rak: 'Semak rak: device ada dalam rak',
    tolak: 'Claim waranti ditolak',
  };
  const REJECT_REASONS = ['💧 Kena air', '💥 Jatuh / retak / kemek', '🔓 Seal rosak / dibuka kedai lain', '🧩 Bukan part yang dibaiki', '✏️ Lain-lain'];
  const MIN_CLAIM_PHOTOS = 2;

  function renderLog(job) {
    const log = (job.log || []).slice().reverse();
    const body = log.length
      ? log
          .map(
            (e) => `<li>
          <div><strong>${esc(LOG_ACTIONS[e.action] || e.action)}</strong> <span class="muted small">· ${esc(e.by || '-')} · ${fmtDate(e.at)}</span></div>
          ${
            e.changes && e.changes.length
              ? `<ul class="log-changes">${e.changes
                  .map((c) => `<li>${esc(c.f)}: ${c.from !== '' && c.from != null ? `<s>${esc(c.from)}</s> → ` : ''}${esc(c.to)}</li>`)
                  .join('')}</ul>`
              : ''
          }
        </li>`
          )
          .join('')
      : '<li class="muted small">Tiada log. Rekod ini dicipta sebelum log perubahan diaktifkan.</li>';
    return `<details class="card log-card"><summary><h3>Log Perubahan (${log.length})</h3></summary><ul class="log">${body}</ul>
      <p class="small muted">Log tidak boleh dipadam atau diubah oleh staff.</p></details>`;
  }

  /* ---------- pelanggan lama & waranti ---------- */
  function normPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('60')) d = '0' + d.slice(2);
    else if (d.startsWith('1')) d = '0' + d;
    return d;
  }

  function warrantyUntil(job) {
    if (!job.pickup) return null;
    if (job.pickup.warrantyEnd) return new Date(job.pickup.warrantyEnd);
    if (!job.pickup.warrantyDays) return null;
    return new Date(new Date(job.pickup.at).getTime() + Number(job.pickup.warrantyDays) * 864e5);
  }

  function warrantyActive(job) {
    const w = warrantyUntil(job);
    return !!w && w.getTime() >= Date.now();
  }

  function customerJobs(jobs, phone, excludeId) {
    const p = normPhone(phone);
    if (p.length < 9) return [];
    return jobs
      .filter((j) => j.id !== excludeId && normPhone(j.customer && j.customer.phone) === p)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  function historyItem(j, buttons) {
    const w = warrantyUntil(j);
    const wTxt = w ? (warrantyActive(j) ? `<span class="w-ok">🛡 Waranti aktif sehingga ${fmtDate(w.toISOString(), false)}</span>` : `<span class="muted">Waranti tamat ${fmtDate(w.toISOString(), false)}</span>`) : '';
    return `<li>
      <div><a href="#/job/${encodeURIComponent(j.id)}"><strong>${esc(j.id)}</strong></a> · ${esc([j.device.brand, j.device.model].filter(Boolean).join(' '))} ${badge(j.status)}</div>
      <div class="small muted">${fmtDate(j.createdAt, false)} · ${esc(j.problem || '')}${j.pic ? ' · 👤 ' + esc(j.pic) : ''}${j.warrantyOf ? ' · 🛡 claim waranti' : ''}</div>
      ${wTxt ? `<div class="small">${wTxt}</div>` : ''}
      ${buttons || ''}
    </li>`;
  }

  /* ---------- lencana waranti (job yang telah diambil) ---------- */
  function warrantyBadge(j) {
    if (j.status !== 'diambil' || !j.pickup) return '';
    const w = warrantyUntil(j);
    if (!w) return ' <span class="wbadge none">Tiada waranti</span>';
    return warrantyActive(j)
      ? ` <span class="wbadge on">🛡 Waranti aktif · hingga ${fmtDate(w.toISOString(), false)}</span>`
      : ` <span class="wbadge off">Waranti tamat ${fmtDate(w.toISOString(), false)}</span>`;
  }

  const INTAKE_WARRANTY = { tidak: 'Tiada waranti', kedai: 'Waranti kedai', pengeluar: 'Waranti pengeluar / lain' };

  /* ---------- komisen technician (bulanan) ----------
     1. Kedai mesti capai sasaran kutipan sebulan dahulu (Jumlah di halaman Kutipan:
        Cash + QR + QR TNG + Transfer + Card, terkumpul ikut hari).
     2. Bermula HARI kutipan terkumpul capai sasaran, setiap phone yang dibayar
        (diambil) pada hari itu dan selepasnya: PIC dapat kadar% x harga akhir. */
  function monthKey(d) {
    d = new Date(d);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  async function shopTarget(month) {
    const target = Number(settings.commissionTarget || 0);
    let days = [];
    let ok = true;
    try {
      days = (await DB.kutipanMonth(month)).days || [];
    } catch (e) {
      ok = false;
    }
    days = days.filter((d) => d.month === month).sort((a, b) => (a.date < b.date ? -1 : 1));
    let cum = 0;
    let hitDate = null;
    days.forEach((d) => {
      cum += kpSum(d);
      if (!hitDate && target > 0 && cum >= target) hitDate = d.date;
    });
    if (target <= 0) hitDate = month + '-01';
    return { month, target, total: kpRound(cum), hitDate, ok };
  }

  /* Job yang layak komisen dalam bulan itu (dibayar pada / selepas hari capai sasaran) */
  function commissionJobs(jobs, month, hitDate) {
    const rate = Number(settings.commissionRate || 0) / 100;
    if (!hitDate || !rate) return [];
    return jobs
      .filter(
        (j) =>
          j.pic && j.pickup && j.pickup.at && monthKey(j.pickup.at) === month &&
          ymd(new Date(j.pickup.at)) >= hitDate && Number(j.pickup.finalPrice) > 0
      )
      .map((j) => ({ job: j, at: j.pickup.at, price: Number(j.pickup.finalPrice), com: kpRound(Number(j.pickup.finalPrice) * rate) }))
      .sort((a, b) => (a.at < b.at ? -1 : 1));
  }

  function commissionRule() {
    return `Kedai perlu capai kutipan ${money(settings.commissionTarget)} sebulan (Jumlah di halaman Kutipan). Bermula hari sasaran dicapai, setiap phone yang dibayar pada hari itu dan selepasnya: PIC dapat ${Number(settings.commissionRate || 0)}% daripada harga akhir`;
  }

  /* ---------- pilihan tempoh waranti ---------- */
  function warrantyOpts() {
    const out = String(settings.warrantyOptions || DEFAULT_SETTINGS.warrantyOptions)
      .split('\n')
      .map((l) => l.split('='))
      .filter((x) => x.length === 2 && x[0].trim() && !isNaN(parseInt(x[1], 10)))
      .map(([l, d]) => ({ label: l.trim(), days: parseInt(d, 10) }));
    return out.length ? out : [{ label: 'Tiada waranti', days: 0 }];
  }

  function warrantyText(days, label) {
    days = Number(days || 0);
    if (!days) return 'Tiada waranti';
    return label || `${days} hari`;
  }

  /* Kawalan pilih waranti: select + (Lain-lain) input hari */
  function warrantyField(name, days, cont) {
    const opts = warrantyOpts();
    const d = cont || days === '' || days == null ? null : Number(days);
    const match = d == null ? null : opts.find((o) => o.days === d);
    const custom = d != null && !match;
    return `<select name="${name}Sel" class="w-sel">${cont ? `<option value="cont" selected>${esc(cont.label)}</option>` : ''}${opts
      .map((o) => `<option value="${o.days}" ${match && match.days === o.days ? 'selected' : ''}>${esc(o.label)}</option>`)
      .join('')}<option value="custom" ${custom ? 'selected' : ''}>Lain-lain (taip hari)…</option></select>
      <input name="${name}Custom" class="w-custom" type="number" min="0" step="1" inputmode="numeric" placeholder="Bilangan hari" value="${custom ? esc(d) : ''}" ${custom ? '' : 'hidden'}>`;
  }

  function bindWarrantyField(root, name) {
    const sel = root.querySelector(`[name=${name}Sel]`);
    const inp = root.querySelector(`[name=${name}Custom]`);
    sel.addEventListener('change', () => {
      inp.hidden = sel.value !== 'custom';
      if (!inp.hidden) inp.focus();
    });
  }

  /* Baca nilai: { days, label } atau null jika 'Lain-lain' kosong */
  function readWarranty(fd, name, cont) {
    const v = fd.get(name + 'Sel');
    if (v === 'cont' && cont) return { days: cont.days, label: 'Sambung waranti asal', end: cont.end };
    if (v === 'custom') {
      const d = num(fd.get(name + 'Custom'));
      if (d === '') return null;
      return { days: d, label: d ? `${d} hari` : '' };
    }
    const o = warrantyOpts().find((x) => String(x.days) === v);
    const days = Number(v || 0);
    return { days, label: days ? (o ? o.label : `${days} hari`) : '' };
  }

  /* Sapaan & penutup mesej WhatsApp kepada pelanggan */
  function greet(name) {
    return `${(settings.greeting || DEFAULT_SETTINGS.greeting).trim()} ${name},`;
  }

  function signoff() {
    // Bukan '- Nama' kerana WhatsApp menukar '- ' di awal baris menjadi titik senarai
    return `Terima kasih,\n*${settings.name}*`;
  }

  /* ---------- tukar status pantas & mesej WhatsApp ---------- */
  /* Mesej 'Siap' ikut templat di Tetapan. Baris yang nilainya kosong
     (cth tiada baki bayaran / tiada kod) dibuang secara automatik. */
  /* Isi {kunci} dalam templat. Baris yang semua kuncinya kosong dibuang. */
  function fillTpl(tpl, vals) {
    const kept = String(tpl).split('\n').filter((line) => {
      const keys = (line.match(/\{(\w+)\}/g) || []).map((k) => k.slice(1, -1)).filter((k) => k in vals);
      return !keys.length || keys.some((k) => vals[k] !== '');
    });
    return kept
      .join('\n')
      .replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m))
      .replace(/\n{3,}/g, '\n\n');
  }

  function siapMsg(job, note) {
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    const est = job.estimate === '' || job.estimate == null ? null : Number(job.estimate);
    const bal = est == null ? 0 : est - Number(job.deposit || 0);
    const vals = {
      salam: (settings.greeting || DEFAULT_SETTINGS.greeting).trim(),
      nama: job.customer.name,
      device: dev,
      resit: job.id,
      kod: job.pickupCode || '',
      harga: bal > 0 ? money(bal) : '',
      link: customerLink(job, settings),
      kedai: settings.name,
      nota: note || '',
    };
    const tpl = String(settings.siapMsg || DEFAULT_SETTINGS.siapMsg);
    let msg = fillTpl(tpl, vals);
    if (note && !tpl.includes('{nota}')) {
      // Nota staff diletak selepas ayat utama (perenggan kedua, selepas sapaan)
      const first = msg.indexOf('\n\n');
      const i = first >= 0 ? msg.indexOf('\n\n', first + 2) : -1;
      msg = i >= 0 ? msg.slice(0, i) + `\n\nNota: ${note}` + msg.slice(i) : msg + `\n\nNota: ${note}`;
    }
    return msg;
  }

  function statusWaMsg(job, status, note) {
    if (status === 'siap') return siapMsg(job, note);
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    return (
      `${greet(job.customer.name)}\n\nKemaskini untuk device anda (${dev}), No. Resit *${job.id}*:\n\n` +
      `Status: *${R.statusInfo(status).label}*\n` +
      (note ? `Nota: ${note}\n` : '') +
      (status === 'siap' || status === 'batal'
        ? `\nDevice anda sedia untuk diambil. Sila sebut / tunjuk Kod Ambil semasa mengambil.\n${codeLine(job)}`
        : '') +
      `\nResit & status terkini:\n${customerLink(job, settings)}\n\n${signoff()}`
    );
  }

  /* Mesej resit penerimaan (dihantar selepas terima device) */
  function receiptMsg(job) {
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    return (
      `${greet(job.customer.name)}\n\nTerima kasih kerana memilih ${settings.name}. Device anda telah kami terima.\n\n` +
      `No. Resit: *${job.id}*\nDevice: ${dev}\nMasalah: ${job.problem}\n` +
      (job.estimate !== '' && job.estimate != null ? `Anggaran: ${money(job.estimate)}\n` : '') +
      (job.deposit ? `Deposit: ${money(job.deposit)}\n` : '') +
      `Status: ${R.statusInfo(job.status).label}\n\n` +
      codeLine(job) +
      `\nResit digital & status pembaikan:\n${customerLink(job, settings)}\n\nSila simpan mesej ini sebagai bukti penghantaran device.`
    );
  }

  /* Mesej resit Repair Terus (kerja siap masa customer tunggu) */
  function walkInMsg(job) {
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    const pk = job.pickup || {};
    return (
      `${greet(job.customer.name)}\n\nTerima kasih kerana memilih ${settings.name}.\n\n` +
      `No. Resit: *${job.id}*\nDevice: ${dev}\nKerja dibuat: ${pk.note || job.problem}\n` +
      `Harga: ${money(pk.finalPrice)} (${pk.method || ''})\n` +
      `Waranti: ${pk.warrantyDays ? warrantyText(pk.warrantyDays, pk.warrantyLabel) : 'Tiada waranti'}\n\n` +
      `Resit digital:\n${customerLink(job, settings)}\n\n${signoff()}`
    );
  }

  /* Selepas serahan / Repair Terus: terus tawar hantar Kad Waranti (atau resit) ke WhatsApp.
     onClose: buang parameter URL supaya tetingkap tidak keluar lagi. */
  function sendAfterPrompt(job, title, onClose) {
    if (kadReady(job)) {
      if ((job.kadSent || []).length) return;
      const w = R.warrantyInfo(job);
      return waPrompt({
        title,
        info: `Hantar <b>Kad Waranti</b> (QR untuk claim) kepada ${esc(job.customer.name)} sekarang. Waranti ${esc(w.label)}${
          w.end ? ' sehingga ' + esc(fmtDate(w.end.toISOString(), false)) : ''
        }.`,
        phone: job.customer.phone,
        msg: kadMsg(job),
        btn: 'Hantar Kad Waranti ke WhatsApp',
        onWa: () => {
          recordKad(job);
          // tutup tetingkap selepas WhatsApp dibuka
          setTimeout(() => $$('.wa-prompt [data-close]').forEach((b) => b.click()), 300);
        },
        onClose,
      });
    }
    if (job.walkIn)
      return waPrompt({
        title,
        info: `Hantar <b>resit</b> kepada ${esc(job.customer.name)} sekarang (repair ini tiada waranti).`,
        phone: job.customer.phone,
        msg: walkInMsg(job),
        btn: 'Hantar Resit ke WhatsApp',
        onWa: () => setTimeout(() => $$('.wa-prompt [data-close]').forEach((b) => b.click()), 300),
        onClose,
      });
  }

  /* ---------- Kad Waranti Digital ---------- */
  /* Mesej Kad Waranti ikut templat di Tetapan (settings.kadMsg) */
  function kadMsg(job) {
    const w = R.warrantyInfo(job);
    const pk = job.pickup || {};
    const vals = {
      salam: (settings.greeting || DEFAULT_SETTINGS.greeting).trim(),
      nama: job.customer.name,
      device: [job.device.brand, job.device.model].filter(Boolean).join(' '),
      resit: job.id,
      kerja: String(pk.note || job.problem || '').replace(/^Claim waranti \([^)]*\):\s*/, '').trim(),
      tempoh: w.state === 'aktif' || w.state === 'tamat' ? w.label || '' : '',
      tamat: w.end ? fmtDate(w.end.toISOString(), false) : '',
      link: R.kadLink(job, settings),
      kedai: settings.name,
    };
    const tpl = String(settings.kadMsg || DEFAULT_SETTINGS.kadMsg);
    const msg = fillTpl(tpl, vals);
    // Link kad wajib sampai kepada customer walaupun terpadam dari templat
    return tpl.includes('{link}') ? msg : msg + `\n\n🛡 Kad Waranti (QR): ${vals.link}`;
  }

  function kadReady(job) {
    return job.status === 'diambil' && !!job.pickup && R.warrantyInfo(job).state === 'aktif';
  }

  /* Hantar Kad Waranti: WhatsApp dibuka DAHULU (dalam klik), kemudian direkod dalam log. */
  function sendKad(job) {
    waOpen(job.customer.phone, kadMsg(job));
    recordKad(job);
  }

  /* Rekod Kad Waranti dihantar (log + kadSent) selepas WhatsApp dibuka */
  function recordKad(job) {
    (async () => {
      const f = await freshJob(job);
      const at = new Date().toISOString();
      f.kadSent = (f.kadSent || []).concat([{ at, by: me() || actor() }]);
      f.updatedAt = at;
      addLog(f, 'kad', [{ f: 'Kad Waranti', from: '', to: `dihantar melalui WhatsApp (#${f.kadSent.length})` }]);
      savedToast(await saveJob(f), 'Kad Waranti dihantar');
      job.kadSent = f.kadSent;
      $$('.kad-sent-info').forEach((el) => (el.textContent = kadSentInfo(f)));
    })().catch((err) => console.warn('rekod kad waranti', err));
  }

  function kadSentInfo(job) {
    const k = job.kadSent || [];
    return k.length ? `Dihantar ${k.length}× · terakhir ${fmtDate(k[k.length - 1].at)}` : 'Belum dihantar';
  }

  async function applyStatus(job, status, note) {
    const now = new Date().toISOString();
    addLog(job, 'status', [{ f: 'Status', from: R.statusInfo(job.status).label, to: R.statusInfo(status).label }].concat(note ? [{ f: 'Nota', from: '', to: note }] : []));
    job.status = status;
    job.updatedAt = now;
    job.history = (job.history || []).concat([{ status, at: now, note: note || '', by: me() }]);
    return saveJob(job);
  }

  // Salinan job dari senarai yang sudah dipaparkan: dapat terus tanpa await,
  // supaya WhatsApp boleh dibuka dalam klik itu sendiri (iPhone sekat selepas await).
  function cachedCopy(map, id) {
    const j = map && map.get(id);
    return j ? JSON.parse(JSON.stringify(j)) : null;
  }

  /* ---------- minta review Google ---------- */
  async function askReview(job) {
    let msg = String(settings.reviewMsg || DEFAULT_SETTINGS.reviewMsg)
      .replace(/\{kedai\}/g, settings.name)
      .replace(/\{nama\}/g, job.customer.name)
      .replace(/\{link\}/g, settings.reviewLink);
    if (!/^\s*(assalamualaikum|salam)/i.test(msg)) msg = `${greet(job.customer.name)}\n\n${msg}`;
    waOpen(job.customer.phone, msg);
    const fresh = await freshJob(job);
    fresh.reviewAsked = { at: new Date().toISOString(), by: me() || actor() };
    fresh.updatedAt = fresh.reviewAsked.at;
    addLog(fresh, 'review', [{ f: 'Review Google', from: '', to: 'diminta melalui WhatsApp' }]);
    const res = await saveJob(fresh);
    savedToast(res, 'Permintaan review dihantar');
  }

  function reviewCard(job) {
    if (job.status !== 'diambil') return '';
    if (!settings.reviewLink)
      return `<div class="card"><h3>⭐ Minta review Google</h3><p class="small muted">${canEditSettings() ? 'Isi <a href="#/tetapan">link Google Review di Tetapan</a> untuk guna fungsi ini.' : 'Owner belum isi link Google Review di Tetapan.'}</p></div>`;
    return `<div class="card review-card"><h3>⭐ Minta review Google</h3>
      <p class="small muted">${job.reviewAsked ? 'Sudah diminta ' + fmtDate(job.reviewAsked.at) : 'Belum diminta'}</p>
      <button class="btn block review-btn" data-review="${esc(job.id)}">📲 ${job.reviewAsked ? 'Minta sekali lagi' : 'Minta review via WhatsApp'}</button></div>`;
  }

  /* ---------- jenama device ---------- */
  const BRANDS = ['Apple', 'Samsung', 'Xiaomi', 'Redmi', 'Poco', 'Oppo', 'Vivo', 'Realme', 'Huawei', 'Honor', 'Infinix', 'Tecno', 'OnePlus', 'Google', 'Nokia', 'Motorola'];

  function brandOptions(cur) {
    const other = cur && !BRANDS.includes(cur);
    return (
      `<option value="">— Pilih jenama —</option>` +
      BRANDS.map((b) => `<option ${b === cur ? 'selected' : ''}>${b}</option>`).join('') +
      `<option value="__other" ${other ? 'selected' : ''}>Lain-lain (taip)…</option>`
    );
  }

  /* ---------- PIC repair (technician) ---------- */
  function picList() {
    return (settings.pics || []).map((x) => String(x).trim()).filter(Boolean);
  }

  function picOptions(selected) {
    const list = picList();
    if (selected && !list.includes(selected)) list.push(selected); // nama lama yang telah dibuang dari tetapan
    return `<option value="">— Belum ditetapkan —</option>` + list.map((n) => `<option ${n === selected ? 'selected' : ''}>${esc(n)}</option>`).join('');
  }

  /* ---------- kod ambil (4 digit) ---------- */
  /* Kod ambil rawak yang TIDAK pernah diguna (termasuk job yang dah diambil), supaya carian
     kod hanya jumpa satu phone. Cloud: tanya database untuk kod itu sahaja (~1 bacaan).
     4 digit; bila kod 4 digit dah hampir penuh, tukar ke 5 digit. */
  async function newPickupCode() {
    const jobs = await DB.allJobs().catch(() => []);
    const used = new Set(jobs.map((j) => String(j.pickupCode || '')).filter(Boolean));
    const buf = new Uint32Array(1);
    const rand = (five) => {
      crypto.getRandomValues(buf);
      return five ? String(10000 + (buf[0] % 90000)) : String(1000 + (buf[0] % 9000));
    };
    if (DB.codeTaken) {
      let taken4 = 0;
      for (let i = 0; i < 40; i++) {
        const five = taken4 >= 8;
        const code = rand(five);
        if (used.has(code)) {
          if (!five) taken4++;
          continue;
        }
        const t = await DB.codeTaken(code);
        if (t === false || t === null) return code; // null: offline, semak dalam phone sahaja
        used.add(code);
        if (!five) taken4++;
      }
      return rand(true);
    }
    // Mod tempatan: semua rekod ada dalam peranti
    const used4 = Array.from(used).filter((c) => c.length === 4).length;
    const five = used4 >= 8000;
    for (let i = 0; i < 200; i++) {
      const code = rand(five);
      if (!used.has(code)) return code;
    }
    const [min, span] = five ? [10000, 90000] : [1000, 9000];
    crypto.getRandomValues(buf);
    for (let i = 0; i < span; i++) {
      const code = String(min + ((buf[0] + i) % span));
      if (!used.has(code)) return code;
    }
    return rand(true);
  }

  function codeLine(job) {
    return job.pickupCode && job.status !== 'diambil'
      ? `Kod Ambil: *${job.pickupCode}*\n(sebut / tunjuk kod ini semasa mengambil device)\n`
      : '';
  }

  /* ---------- peringatan device belum diambil ---------- */
  const DAY = 864e5;

  function readySince(job) {
    const h = (job.history || []).filter((x) => x.status === job.status).pop();
    return (h && h.at) || job.updatedAt || job.createdAt;
  }

  function daysSince(iso) {
    return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));
  }

  /* Job lambat: status tidak bertukar >= settings.lateDays hari (siap/batal guna "Belum diambil") */
  const STUCK_STATUS = ['diterima', 'diperiksa', 'menunggu_part', 'dibaiki'];
  function lastMove(job) {
    const h = job.history || [];
    return (h.length && h[h.length - 1].at) || job.createdAt;
  }
  function stuckDays(job) {
    if (!STUCK_STATUS.includes(job.status)) return 0;
    const d = daysSince(lastMove(job));
    return d >= Number(settings.lateDays || 2) ? d : 0;
  }

  /* ---------- semak rak: device Siap/Batal yang belum direkod serahan ---------- */
  const todayYmd = () => ymd(new Date());
  const inRackStatus = (j) => ['siap', 'batal'].includes(j.status);
  const rackToday = (j) => !!(j.rackCheck && j.rackCheck.at && ymd(new Date(j.rackCheck.at)) === todayYmd());
  let rackRedraw = null; // dipanggil selepas tanda "ada dalam rak"

  function rackItem(j) {
    const dev = esc([j.device.brand, j.device.model].filter(Boolean).join(' '));
    const checked = rackToday(j);
    const t = checked ? new Date(j.rackCheck.at) : null;
    return `<li class="${checked ? 'rack-ok' : ''}">
      <a href="#/job/${encodeURIComponent(j.id)}" class="remind-main">
        <strong>${esc(j.id)}</strong> · ${dev}${j.pickupCode ? ` <span class="kod">🔑 ${esc(j.pickupCode)}</span>` : ''}
        <div class="small">${esc(j.customer.name)} · ${badge(j.status)} · ${daysSince(readySince(j))} hari</div>
        ${checked ? `<div class="small rack-done">✔ Ada dalam rak · ${pad2(t.getHours())}:${pad2(t.getMinutes())}${j.rackCheck.by ? ' · ' + esc(j.rackCheck.by) : ''}</div>` : ''}
      </a>
      <div class="rack-btns">
        <a class="btn small primary" href="#/ambil/${encodeURIComponent(j.id)}">🤝 Dah diambil</a>
        ${checked ? '' : `<button type="button" class="btn small" data-rack="${esc(j.id)}">📦 Ada dalam rak</button>`}
      </div>
    </li>`;
  }

  /* Kad semak rak. title: tajuk; jobs: semua job */
  function rackCardHtml(jobs, opts = {}) {
    const list = jobs.filter(inRackStatus).sort((a, b) => rackToday(a) - rackToday(b) || String(readySince(a)).localeCompare(String(readySince(b))));
    if (!list.length) return opts.emptyHtml || '';
    const left = list.filter((j) => !rackToday(j));
    return `<details class="card rack-card ${left.length ? '' : 'all-ok'}" ${left.length && opts.open !== false ? 'open' : ''}>
      <summary><h3>📦 ${esc(opts.title || 'Semak Rak Hari Ini')}</h3><span class="small">${
        left.length ? `<b>${left.length}</b> belum disemak dari ${list.length} device Siap / Batal` : `✅ Semua ${list.length} device dah disemak hari ni`
      }</span></summary>
      <p class="small muted rack-help">${esc(
        opts.help || 'Pastikan setiap device ada dalam rak. Kalau customer dah ambil, tekan "Dah diambil" untuk rekod serahan.'
      )}</p>
      <ul class="remind-list rack-list">${list.map(rackItem).join('')}</ul>
      ${left.length > 1 ? `<button type="button" class="btn small block" data-rack-all="${esc(left.map((j) => j.id).join(','))}">✔ Semua ${left.length} yang tinggal ada dalam rak</button>` : ''}
    </details>`;
  }

  async function markRack(id) {
    const cur = await freshById(id);
    if (!cur || !inRackStatus(cur)) return null;
    const f = JSON.parse(JSON.stringify(cur));
    f.rackCheck = { at: new Date().toISOString(), by: me() || actor() || '' };
    f.updatedAt = f.rackCheck.at;
    addLog(f, 'rak', []);
    return saveJob(f);
  }

  document.addEventListener('click', async (e) => {
    const one = e.target.closest('[data-rack]');
    const all = e.target.closest('[data-rack-all]');
    if (!one && !all) return;
    e.preventDefault();
    const ids = one ? [one.dataset.rack] : all.dataset.rackAll.split(',').filter(Boolean);
    if (all && !confirm(`Tanda ${ids.length} device sebagai ADA dalam rak?\n\nPastikan semua memang ada di rak.`)) return;
    (one || all).disabled = true;
    let res = 'saved';
    try {
      for (const id of ids) res = (await markRack(id)) || res;
      savedToast(res, ids.length > 1 ? `${ids.length} device ditanda ada dalam rak` : 'Ditanda ada dalam rak');
    } catch (err) {
      alert('Gagal simpan: ' + errMsg(err));
    }
    if (rackRedraw) rackRedraw();
  });

  function needsReminder(job) {
    return ['siap', 'batal'].includes(job.status) && daysSince(readySince(job)) >= Number(settings.remindDays || 3);
  }

  function lastReminder(job) {
    const r = job.reminders || [];
    return r.length ? r[r.length - 1] : null;
  }

  /* Hantar WhatsApp peringatan & rekod dalam job (log). window.open dipanggil dahulu
     supaya tidak disekat oleh browser. */
  async function remindCustomer(job) {
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    const days = daysSince(readySince(job));
    const abandon = Number(settings.abandonDays || 30);
    const bal = job.estimate !== '' && job.estimate != null ? Number(job.estimate) - Number(job.deposit || 0) : 0;
    const msg =
      `${greet(job.customer.name)}\n\nPeringatan mesra dari ${settings.name}: device anda (${dev}), No. Resit *${job.id}* ` +
      (job.status === 'batal' ? 'sedia untuk diambil semula' : 'telah siap dibaiki') +
      ` sejak ${fmtDate(readySince(job), false)} (${days} hari).\n\nSila ambil device anda di kedai pada waktu operasi.` +
      (bal > 0 ? ` Anggaran baki bayaran: ${money(bal)}.` : '') +
      `\n\n${codeLine(job)}\nResit digital:\n${customerLink(job, settings)}\n\n` +
      `Mengikut terma kami, device yang tidak dituntut dalam tempoh ${abandon} hari selepas dimaklumkan siap bukan lagi tanggungjawab kedai.\n\n${signoff()}`;
    waOpen(job.customer.phone, msg);
    const fresh = await freshJob(job);
    const n = (fresh.reminders || []).length + 1;
    fresh.reminders = (fresh.reminders || []).concat([{ at: new Date().toISOString(), by: me() || actor() }]);
    fresh.updatedAt = new Date().toISOString();
    addLog(fresh, 'peringatan', [{ f: 'Peringatan ambil device', from: '', to: `#${n} (${days} hari selepas siap)` }]);
    const res = await saveJob(fresh);
    savedToast(res, 'Peringatan #' + n + ' direkod');
  }

  function reminderInfo(job) {
    const r = lastReminder(job);
    const n = (job.reminders || []).length;
    return r ? `Diingatkan ${n}× · terakhir ${fmtDate(r.at, false)}` : 'Belum pernah diingatkan';
  }

  /* Salinan TERKINI job sebelum ubah & simpan. Halaman yang lama terbuka mungkin
     pegang data lama; jika staff lain sudah ubah job ini, simpanan dengan log lama
     akan ditolak oleh server (status nampak "tak berubah"). */
  /* Salinan terkini dari server (cloud) sebelum ubah & simpan */
  function freshById(id) {
    return DB.getJobFresh ? DB.getJobFresh(id) : DB.getJob(id);
  }

  async function freshJob(job) {
    try {
      const j = await freshById(job.id);
      if (j) return JSON.parse(JSON.stringify(j));
    } catch (e) {}
    return job;
  }

  /* Simpan job + (mod cloud) salinan resit pelanggan untuk link pendek */
  function saveJob(job, photos) {
    if (!CLOUD) return DB.putJob(job, photos);
    if (!job.receiptToken) job.receiptToken = R.newReceiptToken();
    // Fungsi (bukan objek): kalau simpanan perlu digabung semula, resit dijana dari versi akhir
    return DB.putJob(job, photos, (j) => R.publicPayload(j, settings));
  }

  function canEditSettings() {
    return !CLOUD || DB.isOwner();
  }

  async function nextId() {
    const prefix = (settings.prefix || 'OGF').toUpperCase();
    const now = new Date();
    const ymd =
      String(now.getFullYear()).slice(2) +
      String(now.getMonth() + 1).padStart(2, '0') +
      String(now.getDate()).padStart(2, '0');
    return DB.nextId(`${prefix}-${ymd}-`);
  }

  function resizeImage(file, maxSide = 1024, quality = 0.6) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * scale);
          cv.height = Math.round(img.height * scale);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* Pad pattern 3x3 – pelanggan lukis dengan jari. seq: titik 1-9 */
  function patternPad(el, initial, onChange) {
    const xy = (n) => [((n - 1) % 3) * 100 + 50, Math.floor((n - 1) / 3) * 100 + 50];
    el.innerHTML = `<svg viewBox="0 0 300 300">
      <polyline class="pp-line" points=""/>
      <line class="pp-live" x1="0" y1="0" x2="0" y2="0" visibility="hidden"/>
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<circle class="pp-dot" data-n="${n}" cx="${xy(n)[0]}" cy="${xy(n)[1]}" r="14"/>`).join('')}
    </svg>`;
    const svg = el.querySelector('svg');
    const lineEl = el.querySelector('.pp-line');
    const live = el.querySelector('.pp-live');
    let seq = initial.slice();
    let drawing = false;

    const toSvg = (e) => {
      const r = svg.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * 300, ((e.clientY - r.top) / r.height) * 300];
    };
    const render = () => {
      lineEl.setAttribute('points', seq.map((n) => xy(n).join(',')).join(' '));
      el.querySelectorAll('.pp-dot').forEach((c) => {
        const k = seq.indexOf(Number(c.dataset.n));
        c.classList.toggle('on', k >= 0);
        c.classList.toggle('first', k === 0);
      });
    };
    const add = (n) => {
      if (seq.includes(n)) return;
      const last = seq[seq.length - 1];
      if (last) {
        // Lalu atas titik tengah (cth 1→3 melalui 2) – sama seperti Android
        const [r1, c1, r2, c2] = [Math.floor((last - 1) / 3), (last - 1) % 3, Math.floor((n - 1) / 3), (n - 1) % 3];
        if ((r1 + r2) % 2 === 0 && (c1 + c2) % 2 === 0) {
          const mid = ((r1 + r2) / 2) * 3 + (c1 + c2) / 2 + 1;
          if (!seq.includes(mid)) seq.push(mid);
        }
      }
      seq.push(n);
      if (navigator.vibrate) navigator.vibrate(10);
    };
    const hit = (e) => {
      const [x, y] = toSvg(e);
      for (let n = 1; n <= 9; n++) {
        const [cx, cy] = xy(n);
        if ((x - cx) ** 2 + (y - cy) ** 2 < 34 ** 2) add(n);
      }
      const last = seq[seq.length - 1];
      if (last) {
        const [lx, ly] = xy(last);
        live.setAttribute('x1', lx);
        live.setAttribute('y1', ly);
        live.setAttribute('x2', x);
        live.setAttribute('y2', y);
        live.setAttribute('visibility', 'visible');
      }
      render();
    };
    svg.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      svg.setPointerCapture(e.pointerId);
      seq = [];
      drawing = true;
      hit(e);
    });
    svg.addEventListener('pointermove', (e) => drawing && hit(e));
    const end = () => {
      if (!drawing) return;
      drawing = false;
      live.setAttribute('visibility', 'hidden');
      render();
      onChange(seq.slice());
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    render();
    return {
      get: () => seq.slice(),
      clear: () => {
        seq = [];
        render();
        onChange([]);
      },
    };
  }

  /* Pad tandatangan (jari / mouse) */
  function signaturePad(canvas) {
    const ctx = canvas.getContext('2d');
    let drawing = false;
    let empty = true;
    let last = null;

    function setup() {
      const ratio = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#111';
      empty = true;
    }
    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      last = pos(e);
      ctx.beginPath();
      ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = '#111';
      ctx.fill();
      empty = false;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      last = p;
    });
    const end = () => (drawing = false);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    setup();
    return {
      clear: setup,
      isEmpty: () => empty,
      toDataURL: () => canvas.toDataURL('image/png'),
    };
  }

  /* ---------------- router ---------------- */
  async function route() {
    if (window.ReceiptExport) ReceiptExport.close();
    if (window.PhotoViewer) PhotoViewer.close();
    if (scannerStop) scannerStop();
    if ($('.wa-prompt')) {
      $$('.wa-prompt').forEach((m) => m.remove());
      document.body.classList.remove('modal-open');
    }
    if (viewCleanup) {
      try {
        viewCleanup();
      } catch (e) {}
      viewCleanup = null;
    }
    if (!ready) return;
    const hash = location.hash.replace(/^#\/?/, '');
    const [path, query] = hash.split('?');
    const parts = path.split('/').filter(Boolean);
    $$('.nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#/' + (parts[0] || '')));
    window.scrollTo(0, 0);
    currentView = parts[0] || 'list';
    if (currentView === 'list' && MODE === 'main') clearNewJobs();
    try {
      if (MODE === 'waranti') {
        if (parts[0] === 'w' && parts[1]) return await viewWJob(decodeURIComponent(parts[1]), new URLSearchParams(query));
        if (parts[0] === 'terus') return await viewTerus();
        if (parts[0] === 't' && parts[1]) return await viewWToken(decodeURIComponent(parts[1]));
        if (parts[0] === 'wclaim' && parts[1]) return await viewWClaim(decodeURIComponent(parts[1]));
        if (parts[0] === 'wtolak' && parts[1]) return await viewWReject(decodeURIComponent(parts[1]));
        if (parts[0] === 'wsiap' && parts[1]) return await viewWDone(decodeURIComponent(parts[1]));
        if (parts[0] === 'job' && parts[1]) return location.replace('index.html#/job/' + parts[1]);
        currentView = 'list';
        return await viewWHome();
      }
      if (!parts.length) return await viewList();
      if (parts[0] === 'baru') {
        const qp = new URLSearchParams(query);
        // Claim waranti kini dalam app Waranti sahaja (link lama ?claim=ID)
        if (qp.get('claim')) return location.replace('waranti.html#/w/' + encodeURIComponent(qp.get('claim')));
        return await viewForm(undefined, qp);
      }
      if (parts[0] === 'claim') return location.replace('waranti.html');
      if (parts[0] === 'terus') return await viewTerus();
      if (parts[0] === 'edit' && parts[1]) return await viewForm(decodeURIComponent(parts[1]));
      if (parts[0] === 'job' && parts[1]) return await viewJob(decodeURIComponent(parts[1]), new URLSearchParams(query));
      if (parts[0] === 'ambil' && parts[1]) return await viewPickup(decodeURIComponent(parts[1]));
      if (parts[0] === 'tetapan') return await viewSettings();
      if (parts[0] === 'laporan') return await viewReport();
      if (parts[0] === 'saya') return await viewMine();
      if (parts[0] === 'kutipan') return await viewKutipan();
      app.innerHTML = '<p>Halaman tidak dijumpai.</p>';
    } catch (err) {
      console.error(err);
      app.innerHTML = `<div class="card"><h2>Ralat</h2><p>${esc(errMsg(err))}</p></div>`;
    }
  }

  /* ---------------- login (mod cloud) ---------------- */
  function setLoggedIn(on) {
    document.body.classList.toggle('logged-out', !on);
  }

  function viewLogin(message) {
    ready = false;
    setLoggedIn(false);
    app.innerHTML = `
      <form id="loginForm" class="card form login">
        ${OGFIX_LOGO('login-logo')}
        <h2>Log Masuk Staff</h2>
        <p class="muted small">Log masuk untuk akses rekod device kedai.</p>
        <label>Email<input name="email" type="email" autocomplete="username" required></label>
        <label>Password<input name="pw" type="password" autocomplete="current-password" required minlength="6"></label>
        <div class="form-error" id="loginMsg" ${message ? '' : 'hidden'}>${esc(message || '')}</div>
        <button class="btn primary block" type="submit">Log Masuk</button>
        <div class="login-links">
          <button type="button" class="linkbtn" id="btnRegister">Staff baru? Daftar akaun</button>
          <button type="button" class="linkbtn" id="btnReset">Lupa password</button>
        </div>
      </form>`;
    const f = $('#loginForm');
    const msg = (t, ok) => {
      const b = $('#loginMsg');
      b.hidden = false;
      b.classList.toggle('ok', !!ok);
      b.textContent = t;
    };
    const vals = () => ({ email: f.email.value.trim(), pw: f.pw.value });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { email, pw } = vals();
      if (!email || !pw) return msg('Sila isi email dan password.');
      try {
        f.querySelector('[type=submit]').disabled = true;
        await DB.signIn(email, pw);
      } catch (err) {
        msg(errMsg(err));
      } finally {
        f.querySelector('[type=submit]').disabled = false;
      }
    });
    $('#btnRegister').addEventListener('click', async () => {
      const { email, pw } = vals();
      if (!email || pw.length < 6) return msg('Isi email dan password (minimum 6 aksara), kemudian tekan "Daftar akaun" semula.');
      try {
        await DB.register(email, pw);
      } catch (err) {
        msg(errMsg(err));
      }
    });
    $('#btnReset').addEventListener('click', async () => {
      const { email } = vals();
      if (!email) return msg('Isi email dahulu, kemudian tekan "Lupa password".');
      try {
        await DB.resetPassword(email);
        msg('Email untuk tukar password telah dihantar ke ' + email + '. Semak inbox / spam.', true);
      } catch (err) {
        msg(errMsg(err));
      }
    });
  }

  function viewPending() {
    ready = false;
    setLoggedIn(false);
    const u = DB.currentUser();
    app.innerHTML = `
      <div class="card form login">
        ${OGFIX_LOGO('login-logo')}
        <h2>Menunggu Kelulusan</h2>
        <p>Akaun <strong>${esc(u && u.email)}</strong> telah didaftarkan tetapi belum diluluskan.</p>
        <p>Minta owner kedai buka <strong>Tetapan → Staff</strong> dan tambah email ini. Kemudian tekan <em>Semak Semula</em>.</p>
        <div class="btn-col">
          <button class="btn primary" id="btnRecheck">Semak Semula</button>
          <button class="btn" id="btnOut">Log Keluar</button>
        </div>
      </div>`;
    $('#btnRecheck').addEventListener('click', () => enterSession(u));
    $('#btnOut').addEventListener('click', () => DB.signOut());
  }

  function viewVerify() {
    ready = false;
    setLoggedIn(false);
    const u = DB.currentUser();
    app.innerHTML = `
      <div class="card form login">
        ${OGFIX_LOGO('login-logo')}
        <h2>Sahkan Email Anda</h2>
        <p>Email pengesahan telah dihantar ke <strong>${esc(u && u.email)}</strong>.</p>
        <ol class="steps">
          <li>Buka email tersebut (semak juga folder <strong>Spam</strong>).</li>
          <li>Klik link pengesahan dalam email.</li>
          <li>Kembali ke sini dan tekan <em>Saya Dah Sahkan</em>.</li>
        </ol>
        <div class="form-error" id="verifyMsg" hidden></div>
        <div class="btn-col">
          <button class="btn primary" id="btnVerified">Saya Dah Sahkan</button>
          <button class="btn" id="btnResend">Hantar Semula Email</button>
          <button class="btn" id="btnOut">Log Keluar</button>
        </div>
      </div>`;
    const msg = (t, ok) => {
      const b = $('#verifyMsg');
      b.hidden = false;
      b.classList.toggle('ok', !!ok);
      b.textContent = t;
    };
    $('#btnVerified').addEventListener('click', async () => {
      try {
        if (await DB.refreshUser()) return enterSession(DB.currentUser());
        msg('Email belum disahkan. Klik link dalam email dahulu, kemudian cuba lagi.');
      } catch (err) {
        msg(errMsg(err));
      }
    });
    $('#btnResend').addEventListener('click', async () => {
      try {
        await DB.sendVerification();
        msg('Email pengesahan dihantar semula. Semak inbox / spam.', true);
      } catch (err) {
        msg(errMsg(err));
      }
    });
    $('#btnOut').addEventListener('click', () => DB.signOut());
  }

  async function enterSession(u) {
    ready = false;
    if (!u) return viewLogin();
    app.innerHTML = '<p class="muted">Memuatkan data…</p>';
    try {
      const role = await DB.startSession();
      if (role === 'pending') return DB.isVerified() ? viewPending() : viewVerify();
      document.body.classList.toggle('is-owner', role === 'owner');
      const who = $('#who');
      if (who) {
        who.innerHTML = `<span>${esc(DB.userName())} · ${esc(u.email || '')}</span><button type="button" class="linkbtn" id="whoOut">Log keluar</button>`;
        $('#whoOut').addEventListener('click', () => DB.signOut());
      }
      await loadSettings();
      setLoggedIn(true);
      ready = true;
      route();
    } catch (err) {
      console.error(err);
      app.innerHTML = `<div class="card login"><h2>Tidak dapat sambung</h2><p>${esc(errMsg(err))}</p>
        <div class="btn-col"><button class="btn primary" id="btnRetry">Cuba Lagi</button><button class="btn" id="btnOut">Log Keluar</button></div></div>`;
      $('#btnRetry').addEventListener('click', () => enterSession(u));
      $('#btnOut').addEventListener('click', () => DB.signOut());
    }
  }

  /* ---------------- senarai ---------------- */
  let listFilter = { q: '', status: 'aktif', pic: '' };

  async function viewList() {
    app.innerHTML = `
      <section class="hero">
        <div>
          <div class="eyebrow">Satu device, satu no. resit.</div>
          <h1>Penerimaan &amp; proses repair</h1>
          <p class="muted">Cari pelanggan melalui no. telefon, no. resit atau kod ambil, dan rekod setiap kerja technician dengan jelas.</p>
        </div>
        <div class="hero-actions">
          <a class="btn primary" href="#/baru">＋ Terima device</a>
          <a class="btn terus-btn" href="#/terus">⚡ Repair Terus</a>
          <a class="btn claim-btn" href="waranti.html">🛡 App Waranti</a>
          <a class="btn owner-only" href="#/laporan">Laporan</a>
          ${refreshBtn('')}
        </div>
      </section>
      <div class="tiles" id="stats"></div>
      <div id="stuck"></div>
      <div id="rack"></div>
      <div id="remind"></div>
      <section class="card list-card">
        <div class="list-head"><div><h2>Senarai kerja</h2><div class="small muted" id="listCount"></div></div></div>
        <div class="toolbar">
          <input type="search" id="q" placeholder="Cari telefon, nama, no. resit, kod atau model…" value="${esc(listFilter.q)}">
          <select id="f" aria-label="Status"></select>
          <select id="fp" aria-label="PIC repair"></select>
        </div>
        <div id="list"><div class="empty">Memuatkan…</div></div>
      </section>`;

    const needFull = () =>
      CLOUD && !DB.isFullLoaded() && (listFilter.q.trim() !== '' || listFilter.status !== 'aktif');

    let listMap = new Map();
    const refresh = async () => {
      const full = needFull();
      if (full) $('#list').innerHTML = '<div class="empty">Memuatkan semua rekod…</div>';
      const jobs = await DB.allJobs({ full });
      if (currentView !== 'list' || !$('#list')) return;
      listMap = new Map(jobs.map((j) => [j.id, j]));
      draw(jobs);
    };
    listRefresh = refresh;

    const draw = (jobs) => {
      const counts = {};
      jobs.forEach((j) => (counts[j.status] = (counts[j.status] || 0) + 1));
      const isActive = (j) => j.status !== 'diambil';
      const active = jobs.filter(isActive).length;
      const today = new Date().toDateString();

      const partial = CLOUD && !DB.isFullLoaded();
      const tiles = [{ key: 'aktif', label: 'Dalam kedai', color: '#18201b', n: active }]
        .concat(STATUS.map((s) => ({ key: s.key, label: s.label, color: s.color, n: partial && !isActive({ status: s.key }) ? null : counts[s.key] || 0 })))
        .concat([
          { key: 'semua', label: 'Semua rekod', color: '#94a3b8', n: partial ? null : jobs.length },
        ]);
      $('#stats').innerHTML = tiles
        .map(
          (t) => `<button type="button" class="tile ${listFilter.status === t.key ? 'active' : ''}" data-status="${t.key}" style="border-left-color:${t.color}">
            <span class="tile-label">${esc(t.label)}</span><span class="tile-n">${t.n == null ? '…' : t.n}</span></button>`
        )
        .join('');
      const todayN = jobs.filter((j) => new Date(j.createdAt).toDateString() === today).length;

      const pics = picList();
      jobs.forEach((j) => j.pic && !pics.includes(j.pic) && pics.push(j.pic));
      $('#fp').innerHTML = [['', 'Semua PIC'], ['__none', 'Tiada PIC']]
        .concat(pics.map((n) => [n, n]))
        .map(([v, l]) => `<option value="${esc(v)}" ${listFilter.pic === v ? 'selected' : ''}>${esc(l)}</option>`)
        .join('');
      const filters = [
        { key: 'aktif', label: `Aktif (${active})` },
        { key: 'semua', label: partial ? 'Semua rekod' : `Semua (${jobs.length})` },
      ].concat(STATUS.map((s) => ({ key: s.key, label: s.label + (partial && !isActive({ status: s.key }) ? '' : ` (${counts[s.key] || 0})`) })));
      $('#f').innerHTML = filters
        .map((f) => `<option value="${f.key}" ${listFilter.status === f.key ? 'selected' : ''}>${esc(f.label)}</option>`)
        .join('');

      const q = listFilter.q.trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      // Ada carian + tapisan 'Aktif' -> cari dalam semua rekod (termasuk telah diambil)
      const searchAll = !!q && listFilter.status === 'aktif';
      const codeHit = (j) => !!q && !!j.pickupCode && j.pickupCode === q;
      const out = jobs.filter((j) => {
        if (listFilter.status === 'aktif' && !searchAll && !isActive(j)) return false;
        if (!['aktif', 'semua'].includes(listFilter.status) && j.status !== listFilter.status) return false;
        if (listFilter.pic === '__none' && j.pic) return false;
        if (listFilter.pic && listFilter.pic !== '__none' && j.pic !== listFilter.pic) return false;
        if (!q) return true;
        const hay = [j.id, j.customer.name, j.customer.phone, j.device.brand, j.device.model, j.problem, j.pic, j.pickupCode]
          .join(' ')
          .toLowerCase();
        return hay.includes(q) || (qDigits.length >= 3 && hay.replace(/\D/g, '').includes(qDigits));
      });
      // Kad "Job lambat"
      const stuck = jobs
        .map((j) => ({ j, d: stuckDays(j) }))
        .filter((x) => x.d)
        .sort((a, b) => b.d - a.d);
      $('#stuck').innerHTML = stuck.length
        ? `<details class="card stuck-card" ${listFilter.stuckOpen === false ? '' : 'open'}>
            <summary><h3>⏰ Job Lambat (${stuck.length})</h3><span class="small">status tak bertukar ≥ ${esc(settings.lateDays || 2)} hari</span></summary>
            <ul class="remind-list">${stuck
              .map(
                ({ j, d }) => `<li><a href="#/job/${encodeURIComponent(j.id)}" class="remind-main">
                  <strong>${esc(j.id)}</strong> · ${esc([j.device.brand, j.device.model].filter(Boolean).join(' '))}
                  <div class="small">${esc(j.customer.name)} · ${badge(j.status)}${j.pic ? ' · 👤 ' + esc(j.pic) : ' · <em>tiada PIC</em>'}</div>
                </a><span class="stuck-days">⏰ ${d} hari</span></li>`
              )
              .join('')}</ul></details>`
        : '';
      // Kad "Semak rak"
      $('#rack').innerHTML = rackCardHtml(jobs, { open: listFilter.rackOpen !== false });
      // Kad "Belum diambil"
      const late = jobs
        .filter(needsReminder)
        .map((j) => ({ j, d: daysSince(readySince(j)) }))
        .sort((a, b) => b.d - a.d);
      const abandon = Number(settings.abandonDays || 30);
      $('#remind').innerHTML = late.length
        ? `<details class="card remind-card" ${listFilter.remindOpen === false ? '' : 'open'}>
            <summary><h3>⏰ Belum Diambil (${late.length})</h3><span class="small muted">siap ≥ ${esc(settings.remindDays || 3)} hari</span></summary>
            <ul class="remind-list">${late
              .map(
                ({ j, d }) => `<li class="${d >= abandon ? 'overdue' : ''}">
                <a href="#/job/${encodeURIComponent(j.id)}" class="remind-main">
                  <strong>${esc(j.id)}</strong> · ${esc([j.device.brand, j.device.model].filter(Boolean).join(' '))}
                  <div class="small">${esc(j.customer.name)} · <span class="remind-days">${d} hari${d >= abandon ? ' (lebih ' + abandon + ' hari)' : ''}</span></div>
                  <div class="small muted">${reminderInfo(j)}</div>
                </a>
                <button class="btn small wa" data-remind="${esc(j.id)}">📲 Ingatkan</button>
              </li>`
              )
              .join('')}</ul>
          </details>`
        : '';

      // Susunan: device dalam kedai ikut giliran sampai (#1 paling lama di atas);
      // Telah diambil / Semua / Waranti: terbaru di atas.
      const newestFirst = searchAll || ['diambil', 'semua'].includes(listFilter.status);
      const asc = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
      out.sort((a, b) => (newestFirst ? -asc(a, b) : asc(a, b)));
      // Carian semua rekod: device dalam kedai dahulu, kemudian yang telah diambil
      if (searchAll) out.sort((a, b) => isActive(b) - isActive(a));
      const queue = {};
      jobs
        .filter(isActive)
        .sort(asc)
        .forEach((j, i) => (queue[j.id] = i + 1));

      const daysTxt = (j) => {
        if (j.status === 'diambil') return `<span class="muted">Diambil ${j.pickup ? fmtDate(j.pickup.at, false) : ''}</span>`;
        const d = daysSince(j.createdAt);
        return `<span class="${d >= 7 ? 'days-old' : ''}">${d === 0 ? 'Hari ini' : d + ' hari'}</span>`;
      };

      $('#listCount').textContent = searchAll
        ? `${out.length} rekod ditemui dalam semua rekod (termasuk telah diambil) · terbaru di atas`
        : `${out.length} rekod ditemui · ${todayN} diterima hari ini · ${newestFirst ? 'terbaru di atas' : 'ikut giliran sampai (paling lama di atas)'}`;
      $('#list').innerHTML = out.length
        ? `<div class="jhead" aria-hidden="true"><div>#</div><div>No. resit</div><div>Device</div><div>Pelanggan</div><div>Status</div><div>${
            newestFirst ? 'Tarikh' : 'Dalam kedai'
          }</div><div>PIC</div></div>` +
          out
            .map(
              (j) => `<a class="job jrow ${stuckDays(j) ? 'stuck' : ''}" href="#/job/${encodeURIComponent(j.id)}">
              <div class="c-q">${queue[j.id] ? '#' + queue[j.id] : ''}</div>
              <div class="c-id job-top"><strong>${esc(j.id)}</strong>${
                j.pickupCode && j.status !== 'diambil'
                  ? ` <span class="kod">🔑 ${esc(j.pickupCode)}</span>`
                  : codeHit(j)
                    ? ` <span class="kod kod-old">🔑 kod lama ${esc(j.pickupCode)}</span>`
                    : ''
              }</div>
              <div class="c-dev"><span class="job-dev">${esc([j.device.brand, j.device.model].filter(Boolean).join(' '))}</span>${
                j.status !== 'diambil' && (j.warrantyOf || ['kedai', 'pengeluar'].includes(j.intakeWarranty))
                  ? ` <span class="kod">🛡 ${j.warrantyOf ? 'Claim waranti' : esc(INTAKE_WARRANTY[j.intakeWarranty])}</span>`
                  : ''
              }${warrantyBadge(j)}<div class="small muted clamp1">${esc(j.problem)}</div></div>
              <div class="c-cust">${esc(j.customer.name)}<div class="small muted">${esc(j.customer.phone)}</div></div>
              <div class="c-st">${badge(j.status)}${stuckDays(j) ? ` <span class="b-stuck">⏰ ${stuckDays(j)} hari</span>` : ''}</div>
              <div class="c-days small">${daysTxt(j)}</div>
              <div class="c-pic small">${j.pic ? `<span class="pic">👤 ${esc(j.pic)}</span>` : '<span class="muted">–</span>'}</div>
            </a>`
            )
            .join('')
        : `<div class="empty">${
            jobs.length || q || listFilter.status !== 'aktif'
              ? 'Tiada rekod yang sepadan.'
              : 'Belum ada device dalam kedai.<br><a class="btn primary" href="#/baru">+ Terima Device</a>'
          }</div>`;
    };

    let t;
    $('#q').addEventListener('input', (e) => {
      listFilter.q = e.target.value;
      clearTimeout(t);
      t = setTimeout(refresh, 200);
    });
    $('#f').addEventListener('change', (e) => {
      listFilter.status = e.target.value;
      refresh();
    });
    $('#fp').addEventListener('change', (e) => {
      listFilter.pic = e.target.value;
      refresh();
    });
    $('#stats').addEventListener('click', (e) => {
      const t = e.target.closest('.tile');
      if (!t) return;
      listFilter.status = t.dataset.status;
      refresh();
    });
    $('#remind').addEventListener('toggle', (e) => (listFilter.remindOpen = e.target.open), true);
    $('#stuck').addEventListener('toggle', (e) => (listFilter.stuckOpen = e.target.open), true);
    $('#rack').addEventListener('toggle', (e) => (listFilter.rackOpen = e.target.open), true);
    rackRedraw = () => currentView === 'list' && refresh();
    $('#remind').addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-remind]');
      if (!b) return;
      e.preventDefault();
      b.disabled = true;
      try {
        const job = cachedCopy(listMap, b.dataset.remind) || (await DB.getJob(b.dataset.remind));
        await remindCustomer(job);
      } catch (err) {
        alert('Gagal rekod peringatan: ' + errMsg(err));
      }
      refresh();
    });
    await refresh();
  }

  /* ---------------- borang terima / edit ---------------- */
  async function viewForm(editId, params) {
    const job = editId ? await DB.getJob(editId) : null;
    if (editId && !job) throw new Error('Rekod tidak dijumpai: ' + editId);
    const j = job || { customer: {}, device: {}, accessories: [], condition: [] };
    // Ujian device: borang baru, atau edit job yang sudah ada rekod ujian
    const showTest = !job || !!job.test;
    const tState = showTest
      ? {
          items: (job && job.test && job.test.items) || testList(),
          bad: new Set((job && job.test && job.test.bad) || []),
          dead: !!(job && job.test && job.test.dead),
        }
      : null;
    let photos = job ? (await DB.getPhotos(job)).slice() : [];
    const origPhotoCount = photos.length;
    let photosChanged = false;

    const checks = (name, options, selected) =>
      options
        .map(
          (o) =>
            `<label class="check"><input type="checkbox" name="${name}" value="${esc(o)}" ${
              (selected || []).includes(o) ? 'checked' : ''
            }><span>${esc(o)}</span></label>`
        )
        .join('');

    app.innerHTML = `
      <form id="form" class="card form" novalidate>
        <h2>${job ? 'Edit ' + esc(job.id) : 'Terima Device Baru'}</h2>

        <fieldset><legend>Maklumat Pelanggan</legend>
          <div class="grid2">
            <label>Nama pelanggan *<input name="name" required value="${esc(j.customer.name)}" autocomplete="off"></label>
            <label>No. telefon (WhatsApp) *<input name="phone" type="tel" required inputmode="tel" placeholder="012-3456789" value="${esc(j.customer.phone)}"></label>
          </div>
          <div class="intake-w">
            <div class="sig-label">🛡 Status waranti device semasa diterima *</div>
            <div class="seg">${Object.entries(INTAKE_WARRANTY)
              .map(([k, l]) => `<label><input type="radio" name="intakeWarranty" value="${k}" ${(j.intakeWarranty || (j.warrantyOf ? 'kedai' : '')) === k ? 'checked' : ''}><span>${esc(l)}</span></label>`)
              .join('')}</div>
          </div>
          <div id="warrantyBanner"></div>
          <div id="custHistory"></div>
        </fieldset>

        <fieldset><legend>Maklumat Device</legend>
          <div class="grid2">
            <label>Jenama *<select name="brandSel">${brandOptions(j.device.brand)}</select>
              <input name="brandOther" placeholder="Taip jenama" value="${esc(BRANDS.includes(j.device.brand) ? '' : j.device.brand || '')}" ${j.device.brand && !BRANDS.includes(j.device.brand) ? '' : 'hidden'} class="w-custom">
            </label>
            <label>Model *<input name="model" required value="${esc(j.device.model)}" placeholder="cth: iPhone 13 Pro"></label>
            <label>Warna<input name="color" value="${esc(j.device.color)}"></label>
          </div>
          <div class="pc-block">
            <div class="sig-label">Kunci skrin device (untuk ujian)</div>
            <div class="seg">
              <label><input type="radio" name="pcType" value="none" ${!j.device.passcode ? 'checked' : ''}><span>Tiada</span></label>
              <label><input type="radio" name="pcType" value="pin" ${j.device.passcode && !R.isPattern(j.device.passcode) ? 'checked' : ''}><span>PIN / Kata laluan</span></label>
              <label><input type="radio" name="pcType" value="pattern" ${R.isPattern(j.device.passcode) ? 'checked' : ''}><span>Pattern</span></label>
            </div>
            <div id="pcPin" hidden><input name="passcode" value="${esc(R.isPattern(j.device.passcode) ? '' : j.device.passcode)}" autocomplete="off" placeholder="cth: 123456"></div>
            <div id="pcPattern" hidden>
              <div class="pattern-pad" id="patternPad"></div>
              <div class="pattern-info"><span id="patternText" class="small"></span><button type="button" class="btn small" id="patternClear">Lukis semula</button></div>
            </div>
            <p class="small muted">Tidak dipapar pada resit pelanggan. Dipadam automatik selepas device diambil.</p>
          </div>
        </fieldset>

        <fieldset><legend>Aksesori Diterima Bersama</legend>
          <div class="checks">${checks('acc', ACCESSORIES, j.accessories)}</div>
          <label>Lain-lain<input name="accOther" value="${esc(j.accessoriesOther)}"></label>
        </fieldset>

        <fieldset><legend>Keadaan Fizikal Semasa Diterima</legend>
          <div class="checks">${checks('cond', CONDITIONS, j.condition)}</div>
          <label>Catatan keadaan<textarea name="condNote" rows="2">${esc(j.conditionNote)}</textarea></label>
          <label>Gambar device (pilihan)
            <input type="file" id="photoInput" accept="image/*" capture="environment" multiple>
          </label>
          <div class="photos" id="photoPreview"></div>
        </fieldset>

        ${
          showTest
            ? `<fieldset id="testBox"><legend>Ujian Device Semasa Diterima</legend>
          <p class="small muted">Semua dianggap <b>OK</b>. Tekan bahagian yang <b>ROSAK / tak berfungsi</b> sahaja.</p>
          <div class="tchips" id="tchips"></div>
          <button type="button" class="btn small" id="tDead"></button>
        </fieldset>`
            : ''
        }

        <fieldset><legend>Masalah & Kos</legend>
          <div class="qp-label">Masalah pantas <span class="small muted">(tekan, boleh lebih dari satu)</span></div>
          <div class="qp" id="qp">${quickList()
            .map((q) => `<button type="button" class="chip" data-qp="${esc(q)}">${esc(q)}</button>`)
            .join('')}</div>
          <div id="qpHint"></div>
          <label>Masalah / kerosakan yang dilaporkan *<textarea name="problem" rows="3" required>${esc(j.problem)}</textarea></label>
          <div class="grid3">
            <label>Anggaran harga (RM)<input name="estimate" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(j.estimate)}"></label>
            <label>Deposit (RM)<input name="deposit" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(j.deposit)}"></label>
            <label>Anggaran siap<input name="eta" type="date" value="${esc(j.eta)}"></label>
          </div>
          <div class="grid2">
            <label>Diterima oleh (staff)<input name="staff" value="${esc(j.staff || localStorageGet('lastStaff') || me())}"></label>
            <label>PIC repair (technician)<select name="pic">${picOptions(j.pic || '')}</select></label>
          </div>
          <label>Nota dalaman / tambahan<textarea name="notes" rows="2">${esc(j.notes)}</textarea></label>
        </fieldset>

        ${
          job
            ? ''
            : `<fieldset><legend>Pengesahan Pelanggan</legend>
          <details class="terms-box"><summary>Baca Terma & Syarat</summary><ol>${String(settings.terms || '')
            .split('\n')
            .filter((t) => t.trim())
            .map((t) => `<li>${esc(t)}</li>`)
            .join('')}</ol></details>
          <label class="check"><input type="checkbox" name="agree" required><span>Pelanggan telah membaca dan bersetuju dengan terma & syarat.</span></label>
          <div class="sig-wrap">
            <div class="sig-label">Tandatangan pelanggan *</div>
            <canvas id="sig" class="sig-pad"></canvas>
            <button type="button" class="btn small" id="sigClear">Padam tandatangan</button>
          </div>
        </fieldset>`
        }

        <div class="form-error" id="formError" hidden></div>
        <div class="actions">
          <a class="btn" href="${job ? '#/job/' + encodeURIComponent(job.id) : '#/'}">Batal</a>
          <button class="btn primary" type="submit">${job ? 'Simpan Perubahan' : 'Simpan & Jana Resit'}</button>
        </div>
      </form>`;

    // Kunci skrin: Tiada / PIN / Pattern
    // ---- Jenama: senarai pilihan + Lain-lain ----
    const brandSel = $('#form [name=brandSel]');
    const brandOther = $('#form [name=brandOther]');
    brandSel.addEventListener('change', () => {
      brandOther.hidden = brandSel.value !== '__other';
      if (!brandOther.hidden) brandOther.focus();
    });
    function setBrand(v) {
      if (!v) return;
      if (BRANDS.includes(v)) {
        brandSel.value = v;
        brandOther.hidden = true;
      } else {
        brandSel.value = '__other';
        brandOther.value = v;
        brandOther.hidden = false;
      }
    }

    // ---- Ujian device semasa diterima: tekan yang rosak sahaja ----
    if (tState) {
      const drawTest = () => {
        $('#tchips').classList.toggle('dead', tState.dead);
        $('#tchips').innerHTML = tState.items
          .map((it) => {
            const bad = tState.bad.has(it);
            return `<button type="button" class="tchip ${bad ? 'bad' : ''}" data-t="${esc(it)}" ${tState.dead ? 'disabled' : ''}><span class="ti">${
              tState.dead ? '–' : bad ? '❌' : '✅'
            }</span>${esc(it)}</button>`;
          })
          .join('');
        $('#tDead').textContent = tState.dead ? '✔ Device boleh diuji' : '📴 Device mati / tak boleh uji';
        $('#tDead').classList.toggle('on', tState.dead);
      };
      $('#tchips').addEventListener('click', (e) => {
        const b = e.target.closest('[data-t]');
        if (!b || tState.dead) return;
        const it = b.dataset.t;
        if (tState.bad.has(it)) tState.bad.delete(it);
        else tState.bad.add(it);
        drawTest();
      });
      $('#tDead').addEventListener('click', () => {
        tState.dead = !tState.dead;
        drawTest();
      });
      drawTest();
    }

    // ---- Masalah pantas + harga kali lepas (rujukan sahaja) ----
    {
      const pr = $('#form [name=problem]');
      const items = () =>
        pr.value
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
      const normDev = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      let priceJobs = null;
      let hintSeq = 0;
      const curBrand = () => (brandSel.value === '__other' ? brandOther.value : brandSel.value) || '';
      const drawHint = async () => {
        const seq = ++hintSeq;
        if (!$('#form [name=model]') || !$('#qpHint')) return; // borang sudah ditutup
        const sel = $$('#qp .chip.on').map((b) => b.dataset.qp);
        const model = normDev($('#form [name=model]').value);
        if (!sel.length || !model) return ($('#qpHint').innerHTML = '');
        if (!priceJobs) priceJobs = await DB.allJobs({ full: CLOUD }).catch(() => []);
        if (seq !== hintSeq || !$('#qpHint')) return;
        const brand = normDev(curBrand());
        const qs = quickList().map((q) => q.toLowerCase());
        const rows = sel.map((p) => {
          const pl = p.toLowerCase();
          const hits = priceJobs
            .filter(
              (x) =>
                x.status === 'diambil' &&
                x.pickup &&
                Number(x.pickup.finalPrice) > 0 &&
                !x.warrantyOf &&
                (!job || x.id !== job.id) &&
                normDev(x.device && x.device.model) === model &&
                (!brand || !x.device.brand || normDev(x.device.brand) === brand) &&
                String(x.problem || '').toLowerCase().includes(pl)
            )
            .map((x) => {
              const prob = String(x.problem || '').toLowerCase();
              return { x, multi: qs.filter((q) => prob.includes(q)).length > 1 };
            })
            // Utamakan job yang buat kerja ini SAHAJA (harga lebih tepat), kemudian yang terbaru
            .sort((a, b) => a.multi - b.multi || String(b.x.pickup.at).localeCompare(String(a.x.pickup.at)));
          if (!hits.length) return `<li><span>${esc(p)}</span><span class="muted">tiada rekod lepas</span></li>`;
          const h = hits[0].x;
          const multi = hits[0].multi;
          return `<li><span>${esc(p)}</span><span><b>${money(h.pickup.finalPrice)}</b> <span class="muted small">${fmtDate(h.pickup.at, false)}${
            multi ? ' · sekali dengan kerja lain' : ''
          }${hits.length > 1 ? ` · ${hits.length} rekod` : ''}</span></span></li>`;
        });
        $('#qpHint').innerHTML = `<div class="qp-hint"><div class="small"><b>💡 Harga kali lepas</b> untuk ${esc(
          [curBrand(), $('#form [name=model]').value.trim()].filter(Boolean).join(' ')
        )} <span class="muted">(rujukan sahaja)</span></div><ul>${rows.join('')}</ul></div>`;
      };
      const sync = () => {
        const cur = items().map((x) => x.toLowerCase());
        $$('#qp [data-qp]').forEach((b) => b.classList.toggle('on', cur.includes(b.dataset.qp.toLowerCase())));
        drawHint();
      };
      $('#qp').addEventListener('click', (e) => {
        const b = e.target.closest('[data-qp]');
        if (!b) return;
        const list = items();
        const i = list.findIndex((x) => x.toLowerCase() === b.dataset.qp.toLowerCase());
        if (i >= 0) list.splice(i, 1);
        else list.push(b.dataset.qp);
        pr.value = list.join(', ');
        sync();
      });
      let qt;
      const later = () => {
        clearTimeout(qt);
        qt = setTimeout(sync, 300);
      };
      pr.addEventListener('input', later);
      $('#form [name=model]').addEventListener('input', later);
      brandSel.addEventListener('change', later);
      brandOther.addEventListener('input', later);
      sync();
    }

    // ---- Pelanggan lama & claim waranti (borang baru sahaja) ----
    let warrantyOf = j.warrantyOf || '';
    let histJobs = [];
    const fillDevice = (src) => {
      setBrand(src.device.brand);
      ['model', 'color'].forEach((k) => {
        const el = $(`#form [name=${k}]`);
        if (el && src.device[k]) el.value = src.device[k];
      });
    };
    const drawBanner = () => {
      const orig = histJobs.find((x) => x.id === warrantyOf);
      $('#warrantyBanner').innerHTML = warrantyOf
        ? `<div class="warranty-banner">🛡 <div><strong>Claim waranti</strong> untuk resit <strong>${esc(warrantyOf)}</strong>${orig && orig.pic ? ` (dibaiki oleh ${esc(orig.pic)})` : ''}</div>${
            job ? '' : '<button type="button" class="btn small" id="cancelClaim">Batal claim</button>'
          }</div>`
        : '';
      if ($('#cancelClaim'))
        $('#cancelClaim').addEventListener('click', () => {
          warrantyOf = '';
          const pr = $('#form [name=problem]');
          pr.value = pr.value.replace(/^Claim waranti \([^)]*\):\s*/, '');
          drawBanner();
          drawHistory();
        });
    };
    const drawHistory = () => {
      if (job || !$('#custHistory')) return; // borang sudah ditutup (cth selepas simpan)
      if (!histJobs.length) {
        $('#custHistory').innerHTML = '';
        return;
      }
      $('#custHistory').innerHTML = `<div class="cust-hist">
        <div class="cust-hist-head">👤 <strong>Pelanggan lama</strong> · ${histJobs.length} repair sebelum ini</div>
        <ul class="hist-list">${histJobs
          .slice(0, 6)
          .map((x) =>
            historyItem(
              x,
              `<div class="hist-btns"><button type="button" class="btn small" data-use="${esc(x.id)}">Guna device ini</button>${
                warrantyActive(x) ? `<a class="btn small" href="waranti.html#/w/${encodeURIComponent(x.id)}">🛡 Masih dalam waranti: buka app Waranti</a>` : ''
              }</div>`
            )
          )
          .join('')}</ul></div>`;
    };
    if (job && warrantyOf) drawBanner();
    if (!job) {
      let ht;
      const lookup = async () => {
        try {
          const all = await DB.allJobs({ full: CLOUD });
          histJobs = customerJobs(all, $('#form [name=phone]').value);
        } catch (e) {
          histJobs = [];
        }
        const nameEl = $('#form [name=name]');
        if (!nameEl) return;
        if (histJobs.length && !nameEl.value.trim()) nameEl.value = histJobs[0].customer.name;
        drawHistory();
      };
      $('#form [name=phone]').addEventListener('input', () => {
        clearTimeout(ht);
        ht = setTimeout(lookup, 350);
      });
      $('#custHistory').addEventListener('click', (e) => {
        const use = e.target.closest('[data-use]');
        if (!use) return;
        const src = histJobs.find((x) => x.id === use.dataset.use);
        if (!src) return;
        fillDevice(src);
        toast('Maklumat device diisi');
      });
      // Dari app Waranti: waranti tamat -> terima sebagai repair baru (isi pelanggan & device)
      const dariId = params && params.get('dari');
      if (dariId) {
        const src = await DB.getJob(dariId).catch(() => null);
        if (src) {
          $('#form [name=name]').value = src.customer.name;
          $('#form [name=phone]').value = src.customer.phone;
          fillDevice(src);
          const tiada = $('#form [name=intakeWarranty][value=tidak]');
          if (tiada) tiada.checked = true;
          lookup();
          toast('Maklumat diisi dari ' + src.id);
        }
      }
    }

    const pPad = patternPad($('#patternPad'), R.patternSeq(j.device.passcode), (seq) => showPatternText(seq));
    function showPatternText(seq) {
      $('#patternText').textContent = seq.length
        ? `Pattern: ${seq.join(' → ')}${seq.length < 4 ? ' (minimum 4 titik)' : ''}`
        : 'Minta pelanggan lukis pattern di atas dengan jari';
    }
    showPatternText(pPad.get());
    $('#patternClear').addEventListener('click', () => pPad.clear());
    const showPc = () => {
      const t = ($('#form [name=pcType]:checked') || {}).value || 'none';
      $('#pcPin').hidden = t !== 'pin';
      $('#pcPattern').hidden = t !== 'pattern';
    };
    $$('#form [name=pcType]').forEach((r) => r.addEventListener('change', showPc));
    showPc();

    const pad = job ? null : signaturePad($('#sig'));
    if (pad) $('#sigClear').addEventListener('click', () => pad.clear());

    const drawPhotos = () => {
      $('#photoPreview').innerHTML = photos
        .map((p, i) => `<div class="ph"><img src="${p}" alt=""><button type="button" data-i="${i}" title="Buang">✕</button></div>`)
        .join('');
    };
    $('#photoPreview').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      photos.splice(Number(b.dataset.i), 1);
      photosChanged = true;
      drawPhotos();
    });
    $('#photoInput').addEventListener('change', async (e) => {
      for (const f of Array.from(e.target.files || [])) {
        try {
          photos.push(await resizeImage(f));
          photosChanged = true;
        } catch (err) {
          toast('Gagal baca gambar');
        }
      }
      e.target.value = '';
      drawPhotos();
    });
    drawPhotos();

    $('#form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      const errors = [];
      if (!fd.get('name').trim()) errors.push('Nama pelanggan');
      if (fd.get('phone').replace(/\D/g, '').length < 9) errors.push('No. telefon yang sah');
      const brandVal = fd.get('brandSel') === '__other' ? (fd.get('brandOther') || '').trim() : fd.get('brandSel') || '';
      if (!brandVal) errors.push('Jenama');
      if (!fd.get('model').trim()) errors.push('Model');
      if (!fd.get('problem').trim()) errors.push('Masalah dilaporkan');
      const pcType = fd.get('pcType') || 'none';
      const patSeq = pPad.get();
      if (pcType === 'pattern' && patSeq.length < 4) errors.push('Pattern (minimum 4 titik)');
      if (!job && !fd.get('intakeWarranty')) errors.push('Status waranti device');
      if (pcType === 'pin' && !fd.get('passcode').trim()) errors.push('PIN / kata laluan');
      if (!job) {
        if (!fd.get('agree')) errors.push('Persetujuan terma & syarat');
        if (pad.isEmpty()) errors.push('Tandatangan pelanggan');
      }
      const errBox = $('#formError');
      if (errors.length) {
        errBox.hidden = false;
        errBox.innerHTML = '<strong>Sila lengkapkan:</strong> ' + errors.map(esc).join(', ');
        errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      errBox.hidden = true;
      if (!phoneLooksOk(fd.get('phone')) && !confirm(phoneWarn(fd.get('phone')))) {
        f.querySelector('[name=phone]').focus();
        return;
      }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Menyimpan…';

      const now = new Date().toISOString();
      // Edit: gabung dengan data terkini (staff lain mungkin ubah status / log semasa borang dibuka)
      const base = job ? await freshJob(job) : null;
      const data = Object.assign({}, base || {}, {
        customer: { name: fd.get('name').trim(), phone: fd.get('phone').trim() },
        device: {
          brand: brandVal,
          model: fd.get('model').trim(),
          color: fd.get('color').trim(),
          imei: (job && job.device && job.device.imei) || '',
          passcode: pcType === 'pin' ? fd.get('passcode').trim() : pcType === 'pattern' ? 'P:' + patSeq.join('-') : '',
        },
        accessories: fd.getAll('acc'),
        accessoriesOther: fd.get('accOther').trim(),
        condition: fd.getAll('cond'),
        conditionNote: fd.get('condNote').trim(),
        test: tState
          ? { items: tState.items.slice(), bad: tState.items.filter((x) => tState.bad.has(x)), dead: tState.dead }
          : (base && base.test) || null,
        problem: fd.get('problem').trim(),
        estimate: num(fd.get('estimate')),
        deposit: num(fd.get('deposit')),
        eta: fd.get('eta'),
        staff: fd.get('staff').trim(),
        pic: fd.get('pic') || '',
        intakeWarranty: fd.get('intakeWarranty') || (job && job.intakeWarranty) || '',
        notes: fd.get('notes').trim(),
        updatedAt: now,
      });
      delete data.photos;
      localStorageSet('lastStaff', data.staff);

      if (job) {
        const changes = diffJob(base, data);
        if (photosChanged) changes.push({ f: 'Gambar', from: String(origPhotoCount), to: String(photos.length) });
        if (!changes.length) {
          toast('Tiada perubahan');
          location.hash = '#/job/' + encodeURIComponent(job.id);
          return;
        }
        addLog(data, 'edit', changes);
      }

      if (!job) {
        data.id = await nextId();
        data.createdAt = now;
        data.status = 'diterima';
        data.history = [{ status: 'diterima', at: now, note: 'Device diterima di kaunter', by: me() || data.staff }];
        data.signIn = pad.toDataURL();
        data.agreed = true;
        data.pickup = null;
        data.pickupCode = await newPickupCode();
        if (warrantyOf) data.warrantyOf = warrantyOf;
        data.intakeWarranty = fd.get('intakeWarranty') || '';
        addLog(
          data,
          'cipta',
          (photos.length ? [{ f: 'Gambar', from: '', to: String(photos.length) }] : []).concat(warrantyOf ? [{ f: 'Claim waranti', from: '', to: warrantyOf }] : [])
        );
      }
      let result;
      try {
        result = await saveJob(data, !job || photosChanged ? photos : undefined);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = job ? 'Simpan Perubahan' : 'Simpan & Jana Resit';
        errBox.hidden = false;
        errBox.textContent = 'Gagal simpan: ' + errMsg(err) + ' Cuba kurangkan bilangan gambar.';
        return;
      }
      location.hash = '#/job/' + encodeURIComponent(data.id) + (job ? '' : '?baru=1');
      savedToast(result, job ? 'Perubahan disimpan' : 'Device diterima – resit dijana');
    });
  }

  /* ---------------- Repair Terus: kerja siap masa customer tunggu ----------------
     Tiada kod ambil, tiada serahan: job terus direkod sebagai diambil + dibayar,
     kemudian Kad Waranti (atau resit jika tiada waranti) dihantar ke WhatsApp. */
  async function viewTerus() {
    app.innerHTML = `
      <form id="tsForm" class="card form" novalidate>
        <h2>⚡ Repair Terus</h2>
        <p class="small muted">Untuk kerja yang <b>siap terus masa customer tunggu</b>. Resit & Kad Waranti terus dijana. Tiada kod ambil, tiada rekod serahan.</p>
        <fieldset><legend>Pelanggan</legend>
          <div class="grid2">
            <label>Nama pelanggan *<input name="name" autocomplete="off"></label>
            <label>No. telefon (WhatsApp) *<input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="01x-xxxxxxx"></label>
          </div>
        </fieldset>
        <fieldset><legend>Device</legend>
          <div class="grid2">
            <label>Jenama *<select name="brandSel">${brandOptions('')}</select>
              <input name="brandOther" placeholder="Taip jenama" class="w-custom" hidden></label>
            <label>Model *<input name="model" autocomplete="off" placeholder="cth: iPhone 11, A12"></label>
          </div>
        </fieldset>
        <fieldset><legend>Kerja & Bayaran</legend>
          <div class="qp-label">Kerja pantas <span class="small muted">(tekan, boleh lebih dari satu)</span></div>
          <div class="qp" id="qp">${quickList()
            .map((q) => `<button type="button" class="chip" data-qp="${esc(q)}">${esc(q)}</button>`)
            .join('')}</div>
          <label>Kerja dibuat *<textarea name="work" rows="2" placeholder="cth: Tukar bateri, pasang tempered glass"></textarea></label>
          <div class="grid3">
            <label>Harga (RM) *<input name="price" type="number" step="0.01" min="0" inputmode="decimal"></label>
            <label>Cara bayaran<select name="method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></label>
            <label>🛡 Waranti${warrantyField('warranty', settings.warrantyDays === '' ? 0 : settings.warrantyDays)}</label>
          </div>
          <label>PIC repair (technician)<select name="pic">${picOptions('')}</select></label>
        </fieldset>
        <div class="form-error" id="formError" hidden></div>
        <div class="actions">
          <a class="btn" href="#/">Batal</a>
          <button class="btn primary" type="submit">Simpan & Hantar ke WhatsApp</button>
        </div>
      </form>`;
    const f = $('#tsForm');
    const brandSel = f.querySelector('[name=brandSel]');
    const brandOther = f.querySelector('[name=brandOther]');
    brandSel.addEventListener('change', () => {
      brandOther.hidden = brandSel.value !== '__other';
      if (!brandOther.hidden) brandOther.focus();
    });
    bindWarrantyField(f, 'warranty');
    const work = f.querySelector('[name=work]');
    const items = () => work.value.split(',').map((x) => x.trim()).filter(Boolean);
    const sync = () => {
      const cur = items().map((x) => x.toLowerCase());
      $$('#qp [data-qp]').forEach((b) => b.classList.toggle('on', cur.includes(b.dataset.qp.toLowerCase())));
    };
    $('#qp').addEventListener('click', (e) => {
      const b = e.target.closest('[data-qp]');
      if (!b) return;
      const list = items();
      const i = list.findIndex((x) => x.toLowerCase() === b.dataset.qp.toLowerCase());
      if (i >= 0) list.splice(i, 1);
      else list.push(b.dataset.qp);
      work.value = list.join(', ');
      sync();
    });
    work.addEventListener('input', sync);

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const errors = [];
      const name = fd.get('name').trim();
      const phone = fd.get('phone').trim();
      const brand = fd.get('brandSel') === '__other' ? (fd.get('brandOther') || '').trim() : fd.get('brandSel') || '';
      const price = num(fd.get('price'));
      const war = readWarranty(fd, 'warranty');
      if (!name) errors.push('Nama pelanggan');
      if (phone.replace(/\D/g, '').length < 9) errors.push('No. telefon yang sah');
      if (!brand) errors.push('Jenama');
      if (!fd.get('model').trim()) errors.push('Model');
      if (!fd.get('work').trim()) errors.push('Kerja dibuat');
      if (price === '') errors.push('Harga');
      if (!war) errors.push('Bilangan hari waranti');
      const box = $('#formError');
      if (errors.length) {
        box.hidden = false;
        box.innerHTML = '<strong>Sila lengkapkan:</strong> ' + errors.map(esc).join(', ');
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      box.hidden = true;
      if (!phoneLooksOk(phone) && !confirm(phoneWarn(phone))) {
        f.querySelector('[name=phone]').focus();
        return;
      }
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Menyimpan…';
      const now = new Date().toISOString();
      const kerja = fd.get('work').trim();
      const by = me() || actor() || '';
      const data = {
        id: await nextId(),
        createdAt: now,
        updatedAt: now,
        walkIn: true,
        status: 'diambil',
        customer: { name, phone },
        device: { brand, model: fd.get('model').trim(), color: '', imei: '', passcode: '' },
        accessories: [],
        accessoriesOther: '',
        condition: [],
        conditionNote: '',
        test: null,
        problem: kerja,
        estimate: price,
        deposit: 0,
        eta: '',
        staff: me() || localStorageGet('lastStaff') || '',
        pic: fd.get('pic') || '',
        intakeWarranty: '',
        notes: '',
        signIn: '',
        agreed: false,
        pickupCode: '',
        history: [
          { status: 'diterima', at: now, note: 'Repair terus (pelanggan tunggu)', by },
          { status: 'diambil', at: now, note: kerja, by },
        ],
        pickup: {
          at: now,
          finalPrice: price,
          paid: price,
          method: fd.get('method'),
          warrantyDays: war.days || '',
          warrantyLabel: war.label,
          warrantyEnd: null,
          by: name,
          note: kerja,
          signOut: '',
          staff: me(),
          verified: 'Repair terus (pelanggan di kaunter)',
        },
      };
      addLog(data, 'cipta', [
        { f: 'Repair terus', from: '', to: `${kerja} · ${fmtVal(price, 'money')} (${data.pickup.method})` },
        { f: 'Waranti', from: '', to: warrantyText(data.pickup.warrantyDays, data.pickup.warrantyLabel) },
      ]);
      let result;
      try {
        result = await saveJob(data);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Simpan & Hantar ke WhatsApp';
        box.hidden = false;
        box.textContent = 'Gagal simpan: ' + errMsg(err);
        return;
      }
      savedToast(result, `${data.id} direkodkan`);
      if (MODE === 'waranti') {
        setVerified(data.id, 'Kaunter (repair terus)');
        location.hash = '#/w/' + encodeURIComponent(data.id) + '?terus=1';
      } else location.hash = '#/job/' + encodeURIComponent(data.id) + '?serah=1';
    });
  }

  /* ---------------- butiran job ---------------- */
  async function viewJob(id, params) {
    const job = await DB.getJob(id);
    if (!job) throw new Error('Rekod tidak dijumpai: ' + id);
    const closed = job.status === 'diambil';
    const needCode = !job.pickupCode && !closed;
    if ((CLOUD && !job.receiptToken) || needCode) {
      // Rekod lama: jana link resit pendek / kod ambil sekali sahaja
      const backup = { receiptToken: job.receiptToken, pickupCode: job.pickupCode, log: job.log };
      try {
        if (needCode) job.pickupCode = await newPickupCode();
        addLog(job, 'resit', needCode ? [{ f: 'Kod ambil', from: '', to: '(dijana)' }] : []);
        await saveJob(job);
      } catch (err) {
        // Gagal simpan (cth: tiada kebenaran/offline) – papar job seperti biasa tanpa link pendek/kod baru
        console.warn('Gagal jana link/kod untuk rekod lama', err);
        Object.assign(job, backup);
        if (!backup.receiptToken) delete job.receiptToken;
        if (!backup.pickupCode) delete job.pickupCode;
      }
    }
    const link = customerLink(job, settings);

    app.innerHTML = `
      ${
        params && params.get('serah')
          ? `<div class="notice">✔ ${job.walkIn ? 'Repair terus' : 'Serahan'} direkodkan.${
              kadReady(job)
                ? `<div class="notice-kad"><div><strong>🛡 Hantar Kad Waranti</strong> kepada pelanggan sekarang (link + QR untuk claim nanti).</div><button class="btn wa block big kad-send">📲 Hantar Kad Waranti ke WhatsApp</button></div>`
                : ''
            }${
              settings.reviewLink ? ` Minta pelanggan beri review Google sekarang? <button class="btn small primary review-btn" data-review="${esc(job.id)}">⭐ Minta review</button>` : ''
            }</div>`
          : ''
      }
      ${
        params && params.get('baru')
          ? `<div class="notice">✅ Device telah direkodkan.${
              job.pickupCode
                ? `<div class="notice-code">✍️ Tulis <strong>${esc(job.pickupCode)}</strong> pada sticker / kertas dan lekat pada device.</div>`
                : ''
            }Kemudian hantar resit digital kepada pelanggan melalui WhatsApp.</div>`
          : ''
      }
      <div class="job-layout">
        <div class="side">
          ${
            contactBtns(job)
              ? `<div class="card contact-card">
            <h3>Hubungi Pelanggan</h3>
            <p class="small"><strong>${esc(job.customer.name)}</strong> · ${esc(job.customer.phone)}</p>
            ${contactBtns(job)}
            <p class="small muted">💬 buka chat WhatsApp (tekan 📞 dalam WhatsApp untuk call). 📞 call telefon biasa.</p>
          </div>`
              : ''
          }
          <div class="card">
            <h3>Hantar Resit ke Pelanggan</h3>
            <div class="btn-col">
              <button class="btn wa" id="btnWa">📲 Hantar via WhatsApp</button>
              <button class="btn" id="btnCopy">🔗 Salin link resit</button>
              <a class="btn" href="${esc(link)}" target="_blank" rel="noopener">👁 Lihat paparan pelanggan</a>
              <button class="btn" id="btnSave">💾 Simpan resit (Gambar / PDF)</button>
              <button class="btn desktop-only" id="btnPrint">🖨 Cetak</button>
            </div>
            <p class="small muted">${CLOUD ? 'Pelanggan sentiasa nampak status terkini melalui link yang sama.' : 'Link resit mengandungi status terkini. Hantar semula selepas kemaskini status.'}</p>
          </div>

          ${
            closed
              ? ''
              : `<div class="card">
            <h3>Kemaskini Status</h3>
            <form id="stForm">
              <select name="status">${STATUS.filter((s) => s.key !== 'diambil')
                .map((s) => `<option value="${s.key}" ${s.key === job.status ? 'selected' : ''}>${esc(s.label)}</option>`)
                .join('')}</select>
              <textarea name="note" rows="2" placeholder="Nota (cth: Part skrin dah order, ETA 3 hari)"></textarea>
              <label class="small">👤 PIC repair<select name="pic">${picOptions(job.pic || '')}</select></label>
              <label class="check"><input type="checkbox" name="notify" checked><span>Maklumkan pelanggan via WhatsApp</span></label>
              <button class="btn primary" type="submit">Kemaskini</button>
            </form>
          </div>
          ${
            ['siap', 'batal'].includes(job.status)
              ? `<div class="card ${needsReminder(job) ? 'remind-card' : ''}">
            <h3>Ingatkan Pelanggan Ambil</h3>
            <p class="small">${job.status === 'batal' ? 'Sedia diambil' : 'Siap'} sejak ${fmtDate(readySince(job), false)} (<strong>${daysSince(readySince(job))} hari</strong>)</p>
            <p class="small muted">${reminderInfo(job)}</p>
            <button class="btn wa block" id="btnRemind">📲 Hantar Peringatan</button>
          </div>`
              : ''
          }
          <div class="card">
            <h3>Pelanggan Ambil Device</h3>
            <a class="btn primary block" href="#/ambil/${encodeURIComponent(job.id)}">✔ Rekod Serahan Semula</a>
          </div>`
          }

          ${
            job.status === 'diambil' && job.pickup
              ? `<div class="card"><h3>🛡 Waranti</h3>
            <p class="small">${esc(warrantyText(job.pickup.warrantyDays, job.pickup.warrantyLabel))}${
                  warrantyUntil(job) ? ` · sehingga ${fmtDate(warrantyUntil(job).toISOString(), false)} ${warrantyActive(job) ? '<span class="w-ok">(aktif)</span>' : '<span class="muted">(tamat)</span>'}` : ''
                }</p>
            ${
              kadReady(job)
                ? `<div class="btn-col kad-btns">
              <button class="btn wa block kad-send">📲 Hantar Kad Waranti</button>
              <div class="btn-row"><a class="btn small" href="${esc(R.kadLink(job, settings))}" target="_blank" rel="noopener">👁 Lihat kad</a><button class="btn small kad-copy">🔗 Salin link kad</button></div>
              <p class="small muted kad-sent-info">${esc(kadSentInfo(job))}</p>
            </div>`
                : ''
            }
            <a class="btn small primary block" href="waranti.html#/w/${encodeURIComponent(job.id)}">🛡 Buka dalam app Waranti</a>
            <details><summary class="small">Ubah tempoh waranti</summary>
              <form id="wForm" class="w-form">${warrantyField('w', job.pickup.warrantyDays || 0)}<button class="btn small primary" type="submit">Simpan</button></form>
            </details></div>`
              : ''
          }
          ${reviewCard(job)}
          <div id="histBox"></div>
          <div class="card">
            <h3>Lain-lain</h3>
            <div class="btn-col">
              <a class="btn" href="#/edit/${encodeURIComponent(job.id)}">✏ Edit maklumat</a>
              <button class="btn danger" id="btnDel">🗑 Padam rekod</button>
            </div>
          </div>
        </div>
        <div class="main"><div id="receiptBox">${renderReceipt(job, settings)}</div>${renderLog(job)}</div>
      </div>`;

    // Ubah tempoh waranti selepas serahan
    if ($('#wForm')) {
      bindWarrantyField($('#wForm'), 'w');
      $('#wForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const war = readWarranty(new FormData(e.target), 'w');
        if (!war) return toast('Isi bilangan hari');
        const cur = await freshJob(job);
        const before = warrantyText(cur.pickup.warrantyDays, cur.pickup.warrantyLabel);
        const after = warrantyText(war.days, war.label);
        if (before === after) return toast('Tiada perubahan');
        cur.pickup = Object.assign({}, cur.pickup, { warrantyDays: war.days || '', warrantyLabel: war.label });
        delete cur.pickup.warrantyEnd;
        cur.updatedAt = new Date().toISOString();
        addLog(cur, 'edit', [{ f: 'Waranti', from: before, to: after }]);
        try {
          savedToast(await saveJob(cur), 'Waranti dikemaskini');
        } catch (err) {
          return alert('Gagal simpan: ' + errMsg(err));
        }
        route();
      });
    }

    // Minta review Google
    $$('.review-btn').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await askReview(job);
        } catch (err) {
          alert('Gagal rekod: ' + errMsg(err));
        }
        location.hash = '#/job/' + encodeURIComponent(job.id);
        route();
      })
    );

    // Sejarah pelanggan & claim waranti (dimuat selepas halaman dipapar)
    DB.allJobs({ full: CLOUD })
      .then((all) => {
        if (currentView !== 'job' || !$('#histBox')) return;
        const others = customerJobs(all, job.customer.phone, job.id);
        const claims = all.filter((x) => x.warrantyOf === job.id);
        const orig = job.warrantyOf ? all.find((x) => x.id === job.warrantyOf) : null;
        if (!others.length && !claims.length && !job.warrantyOf) return;
        $('#histBox').innerHTML = `<div class="card">
          ${job.warrantyOf ? `<div class="warranty-banner">🛡 <div>Claim waranti untuk <a href="#/job/${encodeURIComponent(job.warrantyOf)}"><strong>${esc(job.warrantyOf)}</strong></a>${orig && orig.pic ? ` · dibaiki oleh ${esc(orig.pic)}` : ''}</div></div>` : ''}
          ${claims.length ? `<p class="small"><strong>🛡 Claim waranti dibuat:</strong> ${claims.map((c) => `<a href="#/job/${encodeURIComponent(c.id)}">${esc(c.id)}</a>`).join(', ')}</p>` : ''}
          ${others.length ? `<h3>Sejarah pelanggan (${others.length})</h3><ul class="hist-list">${others.slice(0, 8).map((x) => historyItem(x)).join('')}</ul>` : ''}
        </div>`;
      })
      .catch(() => {});

    // Gambar dimuat berasingan (mod cloud) supaya halaman cepat dibuka
    if (Number(job.photoCount || 0) > 0 && !job.photos) {
      DB.getPhotos(job)
        .then((photos) => {
          if (currentView === 'job' && $('#receiptBox')) {
            $('#receiptBox').innerHTML = renderReceipt(Object.assign({}, job, { photos }), settings);
          }
        })
        .catch(() => {});
    }

    if ($('#btnRemind')) {
      $('#btnRemind').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          await remindCustomer(job);
        } catch (err) {
          alert('Gagal rekod peringatan: ' + errMsg(err));
        }
        route();
      });
    }

    const sendWa = (text) => waOpen(job.customer.phone, text);

    $('#btnWa').addEventListener('click', () => {
      // Ikut status: job Siap -> mesej Siap; Diambil -> Kad Waranti; selain itu -> resit penerimaan
      if (job.status === 'siap') return sendWa(statusWaMsg(job, 'siap', ''));
      if (kadReady(job)) return sendKad(job);
      sendWa(job.walkIn ? walkInMsg(job) : receiptMsg(job));
    });
    $$('.kad-send').forEach((b) => b.addEventListener('click', () => sendKad(job)));
    // Selepas Sahkan Serahan / Repair Terus: terus tawar hantar Kad Waranti (QR) atau resit ke WhatsApp customer
    if (params && params.get('serah'))
      sendAfterPrompt(job, job.walkIn ? '⚡ Repair terus direkodkan' : '✔ Serahan direkodkan', () =>
        history.replaceState(null, '', '#/job/' + encodeURIComponent(job.id))
      );
    $$('.kad-copy').forEach((b) => b.addEventListener('click', () => copyText(R.kadLink(job, settings), 'Link Kad Waranti disalin')));
    $('#btnCopy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link);
        toast('Link resit disalin');
      } catch (e) {
        prompt('Salin link ini:', link);
      }
    });
    $('#btnPrint').addEventListener('click', () => window.print());
    $('#btnSave').addEventListener('click', () => {
      // Jana dari versi pelanggan (tanpa passcode, gambar & tandatangan)
      const pub = R.publicPayload(job, settings);
      const box = document.createElement('div');
      box.className = 'export-stage';
      box.innerHTML = renderReceipt(pub.job, pub.shop, { isPublic: true });
      document.body.appendChild(box);
      ReceiptExport.open(box.querySelector('.receipt'), 'Resit-' + job.id).finally(() => box.remove());
    });
    $('#btnDel').addEventListener('click', async () => {
      if (!confirm(`Padam rekod ${job.id}? Tindakan ini tidak boleh diundur.`)) return;
      try {
        await DB.deleteJob(job.id);
      } catch (err) {
        alert('Gagal padam: ' + errMsg(err) + (CLOUD ? '\nHanya owner boleh padam rekod.' : ''));
        return;
      }
      toast('Rekod dipadam');
      location.hash = '#/';
    });

    const stForm = $('#stForm');
    if (stForm) {
      stForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(stForm);
        const status = fd.get('status');
        const note = fd.get('note').trim();
        const pic = fd.get('pic') || '';
        const btn = stForm.querySelector('[type=submit]');
        btn.disabled = true;
        btn.textContent = 'Menyimpan…';
        const reset = () => {
          btn.disabled = false;
          btn.textContent = 'Kemaskini';
        };
        // Guna data terkini (staff lain mungkin baru ubah job ini)
        const cur = await freshJob(job);
        const picChanged = pic !== (cur.pic || '');
        if (status === cur.status && !note && !picChanged) {
          reset();
          toast('Tiada perubahan');
          return;
        }
        const now = new Date().toISOString();
        const changes = [];
        if (status !== cur.status) changes.push({ f: 'Status', from: R.statusInfo(cur.status).label, to: R.statusInfo(status).label });
        if (note) changes.push({ f: 'Nota', from: '', to: note });
        if (picChanged) {
          changes.push({ f: 'PIC repair', from: cur.pic || '', to: pic || '(tiada)' });
          cur.pic = pic;
        }
        const statusOrNote = status !== cur.status || !!note;
        addLog(cur, statusOrNote ? 'status' : 'edit', changes);
        cur.status = status;
        cur.updatedAt = now;
        // Tukar PIC sahaja: tidak masuk timeline pelanggan & tiada WhatsApp
        if (statusOrNote) cur.history = (cur.history || []).concat([{ status, at: now, note, by: me() }]);
        let result;
        try {
          result = await saveJob(cur);
        } catch (err) {
          reset();
          alert('Gagal simpan: ' + errMsg(err) + '\n\nTekan OK, halaman akan dimuat semula dengan data terkini. Kemudian cuba lagi.');
          route();
          return;
        }
        savedToast(result, 'Status dikemaskini');
        // Simpan DAHULU, baru buka WhatsApp (butang dalam tetingkap kecil = satu tekan lagi)
        if (statusOrNote && fd.get('notify')) {
          waPrompt({
            title: `✅ Status disimpan: ${R.statusInfo(status).label}`,
            info: `Hantar kemaskini kepada ${esc(cur.customer.name)} (${esc(cur.customer.phone)}).`,
            phone: cur.customer.phone,
            msg: statusWaMsg(cur, status, note),
            onClose: route,
          });
        } else route();
      });
    }
  }

  /* ---------------- serahan semula ---------------- */
  async function viewPickup(id) {
    const job = await DB.getJob(id);
    if (!job) throw new Error('Rekod tidak dijumpai: ' + id);
    // Claim waranti: sambung waranti asal secara automatik (staff tak perlu kira baki)
    let cont = null;
    let contInfo = '';
    if (job.warrantyOf) {
      const orig = await DB.getJob(job.warrantyOf).catch(() => null);
      const end = orig && warrantyUntil(orig);
      if (end && end.getTime() > Date.now()) {
        const left = Math.ceil((end.getTime() - Date.now()) / 864e5);
        cont = { end: end.toISOString(), days: left, label: 'Sambung waranti asal' };
        contInfo = `<span class="small w-ok cont-info">🛡 Sehingga <strong>${fmtDate(end.toISOString(), false)}</strong> (baki ${left} hari) – sama dengan waranti asal ${esc(orig.id)}. Tak perlu ubah.</span>`;
      } else if (orig) {
        contInfo = `<span class="small muted cont-info">Waranti asal ${esc(orig.id)} telah tamat${end ? ' ' + fmtDate(end.toISOString(), false) : ''}.</span>`;
      }
    }
    const final = job.estimate !== '' && job.estimate != null ? job.estimate : '';
    const toPay = final !== '' ? Math.max(0, Number(final) - Number(job.deposit || 0)) : '';

    app.innerHTML = `
      <form id="pkForm" class="card form" novalidate>
        <h2>Serahan Semula – ${esc(job.id)}</h2>
        <p class="muted">${esc(job.customer.name)} · ${esc([job.device.brand, job.device.model].join(' '))}</p>
        <div class="notice small">Semak resit / mesej WhatsApp pelanggan dan pastikan no. resit <strong>${esc(job.id)}</strong> sepadan sebelum serahkan device.</div>
        <div class="grid3">
          <label>Harga akhir (RM)<input name="finalPrice" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(final)}"></label>
          <label>Deposit (RM)<input type="number" value="${esc(job.deposit || 0)}" disabled></label>
          <label>Dibayar sekarang (RM)<input name="paid" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(toPay)}"></label>
        </div>
        <div class="grid3">
          <label>Cara bayaran<select name="method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></label>
          <label>🛡 Waranti${warrantyField('warranty', job.warrantyOf ? 0 : settings.warrantyDays === '' ? 0 : settings.warrantyDays, cont)}${contInfo}</label>
          <label>Diambil oleh<input name="by" value="${esc(job.customer.name)}"></label>
        </div>
        <label>Nota (kerja yang dibuat, part ditukar, dll)<textarea name="note" rows="2"></textarea></label>
        ${
          job.pickupCode
            ? `<div class="code-check">
          <label>🔑 Kod Ambil — minta pelanggan sebut / tunjuk kod pada resit
            <input name="code" class="code-input" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••">
          </label>
          <div id="codeStatus" class="code-status" aria-live="polite"></div>
          <label class="check"><input type="checkbox" name="noCode"><span>Pelanggan tiada / lupa kod</span></label>
          <label id="altWrap" hidden>Cara pengesahan lain *<input name="altVerify" placeholder="cth: Semak IC – nama & no. telefon sepadan"></label>
        </div>`
            : ''
        }
        <label class="check"><input type="checkbox" name="checked" required><span>Pelanggan telah memeriksa device dan berpuas hati.</span></label>
        <div class="sig-wrap">
          <div class="sig-label">Tandatangan pengambil *</div>
          <canvas id="sig" class="sig-pad"></canvas>
          <button type="button" class="btn small" id="sigClear">Padam tandatangan</button>
        </div>
        <div class="form-error" id="formError" hidden></div>
        <div class="actions">
          <a class="btn" href="#/job/${encodeURIComponent(job.id)}">Batal</a>
          <button class="btn primary" type="submit">Sahkan Serahan</button>
        </div>
      </form>`;

    const finalInput = $('[name=finalPrice]');
    finalInput.addEventListener('input', () => {
      const v = num(finalInput.value);
      if (v !== '') $('[name=paid]').value = Math.max(0, v - Number(job.deposit || 0)).toFixed(2);
    });

    const pad = signaturePad($('#sig'));
    $('#sigClear').addEventListener('click', () => pad.clear());

    const codeInput = $('#pkForm [name=code]');
    if (codeInput) {
      const showCode = () => {
        codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 4);
        const st = $('#codeStatus');
        if (codeInput.value.length < 4) {
          st.className = 'code-status';
          st.textContent = '';
        } else if (codeInput.value === job.pickupCode) {
          $('#formError').hidden = true;
          st.className = 'code-status good';
          st.textContent = '✔ Kod betul — serahkan device ini';
        } else {
          st.className = 'code-status bad';
          st.textContent = '✖ Kod salah — semak semula resit pelanggan';
        }
      };
      codeInput.addEventListener('input', showCode);
      $('#pkForm [name=noCode]').addEventListener('change', (e) => {
        $('#altWrap').hidden = !e.target.checked;
        codeInput.disabled = e.target.checked;
      });
    }

    bindWarrantyField($('#pkForm'), 'warranty');

    $('#pkForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const errors = [];
      const war = readWarranty(fd, 'warranty', cont);
      if (!war) errors.push('Bilangan hari waranti');
      let verified = '';
      if (job.pickupCode) {
        if (fd.get('noCode')) {
          const alt = (fd.get('altVerify') || '').trim();
          if (!alt) errors.push('Cara pengesahan lain (pelanggan tiada kod)');
          verified = 'Tanpa kod – ' + alt;
        } else if ((fd.get('code') || '') !== job.pickupCode) {
          errors.push('Kod Ambil yang betul');
        } else verified = 'Kod ambil betul';
      }
      if (!fd.get('checked')) errors.push('Pengesahan pelanggan');
      if (pad.isEmpty()) errors.push('Tandatangan');
      const b = $('#formError');
      if (errors.length) {
        b.hidden = false;
        b.innerHTML = '<strong>Sila lengkapkan:</strong> ' + errors.join(', ');
        return;
      }
      // Guna data terkini (elak simpanan ditolak jika staff lain baru ubah job ini)
      const cur = await freshJob(job);
      if (cur.status === 'diambil') {
        b.hidden = false;
        b.textContent = 'Device ini sudah direkod diambil (mungkin oleh staff lain). Buka semula rekod.';
        return;
      }
      Object.keys(job).forEach((k) => delete job[k]);
      Object.assign(job, cur);
      const now = new Date().toISOString();
      job.pickup = {
        at: now,
        finalPrice: num(fd.get('finalPrice')),
        paid: num(fd.get('paid')),
        method: fd.get('method'),
        warrantyDays: war ? war.days || '' : '',
        warrantyLabel: war ? war.label : '',
        warrantyEnd: war && war.end ? war.end : null,
        by: fd.get('by').trim(),
        note: fd.get('note').trim(),
        signOut: pad.toDataURL(),
        staff: me(),
        verified,
      };
      const changes = [
        { f: 'Harga akhir', from: '', to: fmtVal(job.pickup.finalPrice, 'money') },
        { f: 'Dibayar', from: '', to: fmtVal(job.pickup.paid, 'money') + ' (' + job.pickup.method + ')' },
      ];
      changes.push({
        f: 'Waranti',
        from: '',
        to: job.pickup.warrantyEnd
          ? `Sambung waranti asal (sehingga ${fmtDate(job.pickup.warrantyEnd, false)})`
          : warrantyText(job.pickup.warrantyDays, job.pickup.warrantyLabel),
      });
      if (verified) changes.push({ f: 'Pengesahan', from: '', to: verified });
      if (job.device && job.device.passcode) {
        // Passcode tidak diperlukan lagi selepas device diserahkan – padam untuk privasi pelanggan
        job.device = Object.assign({}, job.device, { passcode: '' });
        changes.push({ f: 'Passcode', from: '***', to: '(dipadam automatik)' });
      }
      addLog(job, 'serahan', changes);
      job.status = 'diambil';
      job.updatedAt = now;
      job.history = (job.history || []).concat([{ status: 'diambil', at: now, note: job.pickup.note, by: me() }]);
      let result;
      try {
        result = await saveJob(job);
      } catch (err) {
        b.hidden = false;
        b.textContent = 'Gagal simpan: ' + errMsg(err);
        return;
      }
      savedToast(result, 'Serahan direkodkan');
      location.hash = '#/job/' + encodeURIComponent(job.id) + '?serah=1';
    });
  }

  /* ---------------- kutipan harian (rekod kutipan sebulan) ---------------- */
  const KP_FIELDS = [
    ['cash', 'Cash'],
    ['qr', 'QR'],
    ['tng', 'QR TNG'],
    ['transfer', 'Transfer'],
    ['card', 'Card'],
  ];
  const KP_LABELS = { cash: 'Cash', qr: 'QR', tng: 'QR TNG', transfer: 'Transfer', card: 'Card', niagawan: 'Total Niagawan', note: 'Nota' };
  const BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  let kpMonth = '';
  let kpDate = '';

  const kpHas = (v) => v !== '' && v != null && !isNaN(Number(v));
  const kpSum = (d) => KP_FIELDS.reduce((s, [k]) => s + (d && kpHas(d[k]) ? Number(d[k]) : 0), 0);
  const kpFilled = (d) => !!d && (KP_FIELDS.some(([k]) => kpHas(d[k])) || kpHas(d.niagawan));
  const kpRound = (n) => Math.round(n * 100) / 100;
  const kpDiff = (d) => (d && kpHas(d.niagawan) ? kpRound(kpSum(d) - Number(d.niagawan)) : null);
  const kpN = (v) => (kpHas(v) ? Number(v).toLocaleString('en-MY', { maximumFractionDigits: 2 }) : '');
  const kpDiffHtml = (diff) =>
    diff == null ? '' : diff === 0 ? '<span class="kp-ok">✓ 0</span>' : `<span class="kp-bad">${diff > 0 ? '+' : '−'}${kpN(Math.abs(diff))}</span>`;
  function kpMonthLabel(month) {
    const [y, m] = month.split('-').map(Number);
    return `${BULAN[m - 1]} ${y}`;
  }
  function kpShift(month, delta) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }
  function kpTotals(days) {
    const t = { cash: 0, qr: 0, tng: 0, transfer: 0, card: 0, total: 0, niagawan: 0, diff: 0, filled: 0, diffDays: 0 };
    days.forEach((d) => {
      if (!kpFilled(d)) return;
      t.filled++;
      KP_FIELDS.forEach(([k]) => (t[k] += kpHas(d[k]) ? Number(d[k]) : 0));
      t.total += kpSum(d);
      if (kpHas(d.niagawan)) t.niagawan += Number(d.niagawan);
      const df = kpDiff(d);
      if (df != null) {
        t.diff += df;
        if (df !== 0) t.diffDays++;
      }
    });
    Object.keys(t).forEach((k) => (t[k] = kpRound(t[k])));
    return t;
  }

  async function viewKutipan() {
    const today = ymd(new Date());
    if (!kpMonth) kpMonth = today.slice(0, 7);
    if (!kpDate || kpDate.slice(0, 7) !== kpMonth) kpDate = kpMonth === today.slice(0, 7) ? today : kpMonth + '-01';
    const owner = canEditSettings();
    let data = { days: [], sah: null };
    const byDate = () => new Map(data.days.map((d) => [d.date, d]));

    app.innerHTML = `
      <section class="hero hero-sm kp-screen">
        <div>
          <div class="eyebrow">Rekod kutipan harian</div>
          <h1>💰 Kutipan</h1>
          <p class="muted">Isi kutipan setiap hari sebelum tutup kedai. Jumlah, beza dengan Niagawan dan ringkasan sebulan dikira sendiri.</p>
        </div>
        <div class="kp-month">
          <button type="button" class="btn" id="kpPrev" aria-label="Bulan sebelum">‹</button>
          <strong id="kpMonthLbl">${esc(kpMonthLabel(kpMonth))}</strong>
          <button type="button" class="btn" id="kpNext" aria-label="Bulan seterusnya">›</button>
        </div>
      </section>
      <div class="kp-screen" id="kpLock"></div>
      <div class="kp-screen" id="kpRack"></div>
      <div class="kp-layout kp-screen">
        <section class="card kp-form-card">
          <h2>Isi kutipan</h2>
          <form id="kpForm" autocomplete="off">
            <label>Tarikh<input type="date" name="date" id="kpDateIn" max="${today}" value="${esc(kpDate)}" required></label>
            <div class="kp-inputs">
              ${KP_FIELDS.map(([k, l]) => `<label>${l} (RM)<input name="${k}" type="number" inputmode="decimal" min="0" step="0.01"></label>`).join('')}
              <label class="kp-niaga">Total Niagawan (RM)<input name="niagawan" type="number" inputmode="decimal" min="0" step="0.01"></label>
            </div>
            <div class="kp-live" id="kpLive"></div>
            <label>Nota <span class="muted small">(contoh: sebab ada beza)</span><textarea name="note" rows="2"></textarea></label>
            <div class="form-error" id="kpErr" hidden></div>
            <button class="btn primary block" type="submit" id="kpSave">Simpan</button>
          </form>
          <div id="kpLog"></div>
        </section>
        <section class="kp-side">
          <div class="card">
            <h2>Ringkasan ${esc(BULAN[Number(kpMonth.slice(5)) - 1])}</h2>
            <div id="kpSum"></div>
          </div>
          <div class="card" id="kpSah"></div>
        </section>
      </div>
      <section class="card kp-screen">
        <div class="kp-table-head">
          <h2>Jadual sebulan</h2>
          <div class="btn-row">
            <button type="button" class="btn small" id="kpPrint">🖨 Cetak / PDF</button>
            <button type="button" class="btn small" id="kpCsv">📊 Eksport CSV (Excel)</button>
          </div>
        </div>
        <p class="small muted">Tekan satu hari untuk isi atau ubah.</p>
        <div class="kp-scroll" id="kpTable"><div class="empty">Memuatkan…</div></div>
      </section>
      <div class="kp-print" id="kpPrintBox"></div>`;

    const form = $('#kpForm');
    const locked = () => !!data.sah && !owner;
    // Peringatan: sebelum tutup kedai, pastikan device yang diambil hari ni dah direkod serahan
    let rackSeq = 0;
    let rackFocus = false; // selepas simpan kutipan: buka & serlahkan kad semak rak
    const drawRack = async () => {
      const seq = ++rackSeq;
      if (kpDate !== today) return ($('#kpRack').innerHTML = '');
      const jobs = await DB.allJobs().catch(() => []);
      if (seq !== rackSeq || currentView !== 'kutipan' || !$('#kpRack')) return;
      const picked = jobs.filter((j) => j.status === 'diambil' && j.pickup && j.pickup.at && ymd(new Date(j.pickup.at)) === today);
      const paid = picked.reduce((t, j) => t + (Number(j.pickup.paid) || 0), 0);
      $('#kpRack').innerHTML =
        `<div class="card kp-pickup"><h3>🤝 Serahan hari ini</h3><p class="small">${
          picked.length ? `<b>${picked.length}</b> device direkod diambil hari ini · bayaran direkod <b>${money(paid)}</b>` : 'Belum ada serahan direkod hari ini.'
        }</p></div>` +
        rackCardHtml(jobs, {
          title: 'Sebelum tutup kedai: semak rak',
          help: 'Ada customer ambil device hari ni tapi staff lupa rekod? Semak rak. Device yang tiada dalam rak: tekan "Dah diambil" dan rekod serahan supaya kutipan & komisen tepat.',
        });
      if (rackFocus) {
        rackFocus = false;
        const box = $('#kpRack .rack-card:not(.all-ok)');
        if (box) {
          box.open = true;
          box.classList.add('pulse');
          box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    };
    rackRedraw = () => currentView === 'kutipan' && drawRack();
    const vals = () => {
      const fd = new FormData(form);
      const o = {};
      KP_FIELDS.forEach(([k]) => (o[k] = num(fd.get(k))));
      o.niagawan = num(fd.get('niagawan'));
      o.note = String(fd.get('note') || '').trim();
      return o;
    };
    const drawLive = () => {
      const v = vals();
      const diff = kpDiff(v);
      $('#kpLive').innerHTML = `<div><span class="muted">Jumlah</span><strong>${money(kpSum(v))}</strong></div>
        <div><span class="muted">Beza dengan Niagawan</span><strong>${diff == null ? '<span class="muted">isi Niagawan</span>' : kpDiffHtml(diff)}</strong></div>`;
    };
    const fillForm = () => {
      const d = byDate().get(kpDate) || {};
      KP_FIELDS.concat([['niagawan']]).forEach(([k]) => (form.elements[k].value = kpHas(d[k]) ? d[k] : ''));
      form.elements.note.value = d.note || '';
      form.elements.date.value = kpDate;
      $('#kpErr').hidden = true;
      const dis = locked();
      $$('input, textarea, button', form).forEach((el) => el.name !== 'date' && (el.disabled = dis));
      $('#kpSave').textContent = kpFilled(d) ? 'Simpan perubahan' : 'Simpan';
      drawRack();
      drawLive();
      const log = (d.log || []).slice().reverse();
      $('#kpLog').innerHTML = log.length
        ? `<details class="kp-log"><summary class="small">Log suntingan ${esc(fmtDate(kpDate + 'T12:00:00', false))} (${log.length})</summary><ul class="log">${log
            .map(
              (e) => `<li><div class="small"><strong>${esc(e.by || '-')}</strong> <span class="muted">· ${fmtDate(e.at)}</span></div>${
                e.changes && e.changes.length
                  ? `<ul class="log-changes">${e.changes
                      .map((c) => `<li>${esc(c.f)}: ${c.from !== '' && c.from != null ? `<s>${esc(c.from)}</s> → ` : ''}${esc(c.to === '' ? '(kosong)' : c.to)}</li>`)
                      .join('')}</ul>`
                  : ''
              }</li>`
            )
            .join('')}</ul><p class="small muted">Log tidak boleh dipadam atau diubah oleh staff.</p></details>`
        : '';
    };

    const monthDays = () => {
      const [y, m] = kpMonth.split('-').map(Number);
      const n = new Date(y, m, 0).getDate();
      return Array.from({ length: n }, (_, i) => {
        const dt = new Date(y, m - 1, i + 1);
        return { date: ymd(dt), day: i + 1, hari: HARI[dt.getDay()] };
      });
    };

    const draw = () => {
      if (currentView !== 'kutipan' || !$('#kpTable')) return;
      const map = byDate();
      const days = monthDays();
      const t = kpTotals(data.days.filter((d) => d.month === kpMonth));
      // kunci / status sah
      $('#kpLock').innerHTML = data.sah
        ? `<div class="notice kp-locked">🔒 Bulan ini telah <strong>disahkan</strong> oleh ${esc(data.sah.name || data.sah.by)} pada ${fmtDate(data.sah.at)}.${
            owner ? ' Anda owner, jadi masih boleh ubah (semua perubahan direkod dalam log).' : ' Angka dikunci. Hubungi owner jika perlu dibetulkan.'
          }</div>`
        : '';
      // ringkasan
      const sumRow = (l, v, cls = '') => `<div class="kp-sum-row ${cls}"><span>${l}</span><strong>${v}</strong></div>`;
      $('#kpSum').innerHTML =
        KP_FIELDS.map(([k, l]) => sumRow('Jumlah ' + l, money(t[k]))).join('') +
        sumRow('Jumlah keseluruhan', money(t.total), 'kp-sum-total') +
        sumRow('Total Niagawan', money(t.niagawan)) +
        sumRow('Beza (keseluruhan − Niagawan)', t.diff === 0 ? '<span class="kp-ok">✓ Sama</span>' : kpDiffHtml(t.diff), 'kp-sum-diff') +
        `<p class="small muted kp-sum-meta">${t.filled} / ${days.length} hari diisi${t.diffDays ? ` · <span class="kp-bad">${t.diffDays} hari ada beza</span>` : ''}</p>`;
      // sahkan
      $('#kpSah').innerHTML = `<h3>Disahkan oleh</h3>${
        data.sah
          ? `<p class="kp-sah-ok">✅ <strong>${esc(data.sah.name || data.sah.by)}</strong><br><span class="small muted">${fmtDate(data.sah.at)}</span></p>${
              owner ? '<button type="button" class="btn small" id="kpUnlock">🔓 Buka kunci</button>' : ''
            }`
          : `<p class="small muted">Belum disahkan.${owner ? ' Semak jadual, kemudian sahkan. Selepas disahkan, staff tidak boleh ubah angka bulan ini.' : ' Owner akan sahkan selepas semak.'}</p>${
              owner ? '<button type="button" class="btn primary block" id="kpVerify">✔ Sahkan bulan ini</button>' : ''
            }`
      }`;
      // jadual
      const head = `<tr><th class="kp-d">Tarikh</th>${KP_FIELDS.map(([, l]) => `<th>${l}</th>`).join('')}<th>Jumlah</th><th>Niagawan</th><th>Beza</th></tr>`;
      const rows = days
        .map((x) => {
          const d = map.get(x.date);
          const future = x.date > today;
          const cls = [x.date === kpDate ? 'sel' : '', future ? 'future' : '', d && kpFilled(d) ? '' : 'blank'].join(' ');
          return `<tr class="${cls}" data-date="${x.date}"${future ? '' : ' tabindex="0"'}>
            <td class="kp-d"><strong>${x.day}</strong> <span class="muted">${x.hari.slice(0, 3)}</span>${d && d.note ? ' <span title="Ada nota">📝</span>' : ''}</td>
            ${KP_FIELDS.map(([k]) => `<td>${kpN(d && d[k])}</td>`).join('')}
            <td class="kp-tot">${d && kpFilled(d) ? kpN(kpSum(d)) : ''}</td>
            <td>${kpN(d && d.niagawan)}</td>
            <td>${kpDiffHtml(kpDiff(d))}</td>
          </tr>`;
        })
        .join('');
      const foot = `<tr><td class="kp-d">Jumlah</td>${KP_FIELDS.map(([k]) => `<td>${kpN(t[k])}</td>`).join('')}<td class="kp-tot">${kpN(t.total)}</td><td>${kpN(t.niagawan)}</td><td>${
        t.filled ? kpDiffHtml(t.diff) : ''
      }</td></tr>`;
      $('#kpTable').innerHTML = `<table class="kp-table"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table>`;
      // versi cetak (ikut borang kertas)
      const notes = days.filter((x) => map.get(x.date) && map.get(x.date).note).map((x) => `${x.day} hb: ${map.get(x.date).note}`);
      $('#kpPrintBox').innerHTML = `
        <div class="kpp-head">${OGFIX_LOGO('wordmark')}<h1>Rekod Kutipan Harian</h1><div class="kpp-sub">Sebulan · Cash &amp; QR / Transfer / Card / Total Niagawan</div>
          <div class="kpp-meta"><span>Bulan: <b>${esc(BULAN[Number(kpMonth.slice(5)) - 1].toUpperCase())}</b></span><span>Tahun: <b>${kpMonth.slice(0, 4)}</b></span></div></div>
        <table class="kpp-table"><thead><tr><th>Tarikh</th><th>Hari</th>${KP_FIELDS.map(([, l]) => `<th>${l} (RM)</th>`).join('')}<th>Jumlah (RM)</th><th>Total Niagawan (RM)</th><th>Beza</th></tr></thead>
          <tbody>${days
            .map((x) => {
              const d = map.get(x.date);
              const df = kpDiff(d);
              return `<tr><td>${x.day}</td><td>${x.hari.toUpperCase()}</td>${KP_FIELDS.map(([k]) => `<td>${kpN(d && d[k])}</td>`).join('')}<td>${
                d && kpFilled(d) ? kpN(kpSum(d)) : ''
              }</td><td>${kpN(d && d.niagawan)}</td><td>${df == null ? '' : df === 0 ? '0' : (df > 0 ? '+' : '−') + kpN(Math.abs(df))}</td></tr>`;
            })
            .join('')}</tbody>
          <tfoot><tr><td colspan="2">Jumlah sebulan (RM)</td>${KP_FIELDS.map(([k]) => `<td>${kpN(t[k])}</td>`).join('')}<td>${kpN(t.total)}</td><td>${kpN(t.niagawan)}</td><td>${
            t.diff === 0 ? '0' : (t.diff > 0 ? '+' : '−') + kpN(Math.abs(t.diff))
          }</td></tr></tfoot></table>
        <div class="kpp-bottom">
          <div class="kpp-box"><h3>Ringkasan sebulan</h3>${KP_FIELDS.map(([k, l]) => `<div><span>Jumlah ${l} (RM)</span><b>${kpN(t[k]) || '0'}</b></div>`).join('')}
            <div><span>Jumlah keseluruhan (RM)</span><b>${kpN(t.total) || '0'}</b></div><div class="kpp-hl"><span>Total Niagawan (RM)</span><b>${kpN(t.niagawan) || '0'}</b></div></div>
          <div class="kpp-col">
            <div class="kpp-box"><h3>Disahkan oleh</h3><div><span>Nama</span><b>${data.sah ? esc(data.sah.name || data.sah.by) : ''}</b></div><div><span>Tandatangan</span><b></b></div><div><span>Tarikh</span><b>${
              data.sah ? fmtDate(data.sah.at, false) : ''
            }</b></div></div>
            <div class="kpp-box"><h3>Nota</h3><div class="kpp-notes">${notes.map((n) => esc(n)).join('<br>')}</div></div>
          </div>
        </div>
        <p class="kpp-quote">“ Setiap sen dikira, setiap hari penting. ”</p>`;
      fillForm();
    };

    // ---- muat data (live dalam mod cloud) ----
    const month = kpMonth;
    const apply = (d) => {
      if (currentView !== 'kutipan' || month !== kpMonth) return;
      data = d;
      draw();
    };
    try {
      apply(await DB.kutipanMonth(month));
    } catch (ex) {
      if (ex && ex.code === 'permission-denied') {
        app.innerHTML = `<div class="card"><h2>💰 Kutipan</h2><p>Halaman Kutipan belum diaktifkan dalam database.</p><p class="small muted">${
          owner ? 'Owner: kemas kini Firestore Rules di Firebase Console (rujuk arahan yang diberi), kemudian muat semula app.' : 'Minta owner kemas kini tetapan database (Firestore Rules).'
        }</p></div>`;
        return;
      }
      throw ex;
    }
    if (currentView !== 'kutipan') return;
    if (DB.watchKutipan) viewCleanup = DB.watchKutipan(month, apply);

    const goMonth = (m) => {
      kpMonth = m;
      kpDate = '';
      route();
    };
    $('#kpPrev').addEventListener('click', () => goMonth(kpShift(kpMonth, -1)));
    $('#kpNext').addEventListener('click', () => goMonth(kpShift(kpMonth, 1)));
    $('#kpDateIn').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v) return;
      if (v > today) {
        e.target.value = kpDate;
        return toast('Tidak boleh isi untuk tarikh akan datang');
      }
      kpDate = v;
      if (v.slice(0, 7) !== kpMonth) {
        kpMonth = v.slice(0, 7);
        return route();
      }
      draw();
    });
    form.addEventListener('input', (e) => e.target.name !== 'date' && drawLive());
    $('#kpTable').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-date]');
      if (!tr || tr.classList.contains('future')) return;
      kpDate = tr.dataset.date;
      draw();
      $('.kp-form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#kpTable').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('tr[data-date]')) e.target.click();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#kpErr');
      err.hidden = true;
      if (locked()) return;
      const v = vals();
      if (![...KP_FIELDS.map(([k]) => k), 'niagawan'].some((k) => kpHas(v[k]))) {
        err.textContent = 'Isi sekurang-kurangnya satu angka.';
        err.hidden = false;
        return;
      }
      const old = byDate().get(kpDate) || null;
      const changes = [];
      [...KP_FIELDS.map(([k]) => k), 'niagawan', 'note'].forEach((k) => {
        const a = old && old[k] != null ? old[k] : '';
        const b = v[k];
        if (String(a) !== String(b)) changes.push({ f: KP_LABELS[k], from: a === '' ? '' : String(a), to: String(b) });
      });
      if (!changes.length) return toast('Tiada perubahan');
      const doc = Object.assign({}, old || {}, v, { id: kpDate, date: kpDate, month: kpDate.slice(0, 7), updatedAt: new Date().toISOString() });
      doc.log = ((old && old.log) || []).concat([{ at: doc.updatedAt, by: actor(), action: old ? 'ubah' : 'isi', changes }]);
      const btn = $('#kpSave');
      btn.disabled = true;
      try {
        const res = await DB.putKutipan(doc);
        if (!DB.watchKutipan) data = await DB.kutipanMonth(kpMonth);
        else data.days = data.days.filter((d) => d.id !== doc.id).concat([doc]);
        draw();
        savedToast(res, `Kutipan ${fmtDate(kpDate + 'T12:00:00', false)} disimpan`);
        // Ingatkan semak rak jika masih ada device Siap/Batal belum disemak hari ni
        if (kpDate === today) {
          rackFocus = true;
          drawRack();
        }
      } catch (ex) {
        err.textContent = 'Gagal simpan: ' + errMsg(ex);
        err.hidden = false;
      }
      btn.disabled = locked();
    });

    $('#kpSah').addEventListener('click', async (e) => {
      if (e.target.id === 'kpVerify') {
        const t = kpTotals(data.days);
        if (!confirm(`Sahkan kutipan ${kpMonthLabel(kpMonth)}?\n\nJumlah keseluruhan: ${money(t.total)}\nTotal Niagawan: ${money(t.niagawan)}\n\nSelepas disahkan, staff tidak boleh ubah angka bulan ini.`)) return;
        const sah = { month: kpMonth, by: actor(), name: me() || actor() || 'Owner', at: new Date().toISOString(), total: t.total, niagawan: t.niagawan };
        try {
          await DB.setKutipanSah(kpMonth, sah);
          data.sah = sah;
          draw();
          toast('Bulan ini telah disahkan');
        } catch (ex) {
          alert('Gagal sahkan: ' + errMsg(ex));
        }
      }
      if (e.target.id === 'kpUnlock') {
        if (!confirm(`Buka kunci ${kpMonthLabel(kpMonth)}? Staff akan boleh ubah angka semula dan bulan ini perlu disahkan sekali lagi.`)) return;
        try {
          await DB.setKutipanSah(kpMonth, null);
          data.sah = null;
          draw();
          toast('Kunci dibuka');
        } catch (ex) {
          alert('Gagal buka kunci: ' + errMsg(ex));
        }
      }
    });

    $('#kpPrint').addEventListener('click', () => window.print());
    $('#kpCsv').addEventListener('click', () => {
      const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const map = byDate();
      const t = kpTotals(data.days);
      const head = ['Tarikh', 'Hari', ...KP_FIELDS.map(([, l]) => l + ' (RM)'), 'Jumlah (RM)', 'Total Niagawan (RM)', 'Beza (RM)', 'Nota'];
      const lines = monthDays().map((x) => {
        const d = map.get(x.date);
        const df = kpDiff(d);
        return [x.date, x.hari, ...KP_FIELDS.map(([k]) => (d && kpHas(d[k]) ? d[k] : '')), d && kpFilled(d) ? kpSum(d) : '', d && kpHas(d.niagawan) ? d.niagawan : '', df == null ? '' : df, (d && d.note) || '']
          .map(cell)
          .join(',');
      });
      lines.push(['Jumlah sebulan', '', ...KP_FIELDS.map(([k]) => t[k]), t.total, t.niagawan, t.diff, data.sah ? 'Disahkan oleh ' + (data.sah.name || data.sah.by) : ''].map(cell).join(','));
      const csv = '﻿' + [head.map(cell).join(',')].concat(lines).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `ogfix-kutipan-${kpMonth}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 1000);
    });
  }

  /* =====================================================================
     APP MINI "OGFIX WARANTI" (waranti.html): scan QR Kad Waranti, semak,
     buat claim. Guna database & login yang sama dengan app utama.
     ===================================================================== */
  let wQ = '';

  /* Pengesahan pemilik sebelum claim / tolak claim:
     'QR' = dibuka melalui scan Kad Waranti; 'No. telefon' = nombor yang customer sebut sepadan dengan rekod. */
  const wVerify = (() => {
    try {
      return JSON.parse(sessionStorage.getItem('wVerify') || '{}') || {};
    } catch (e) {
      return {};
    }
  })();
  function setVerified(id, how) {
    wVerify[id] = how;
    try {
      sessionStorage.setItem('wVerify', JSON.stringify(wVerify));
    } catch (e) {}
  }
  const phoneMatch = (a, b) => {
    const x = normPhone(a);
    return x.length >= 9 && x === normPhone(b);
  };
  function verifiedHow(job) {
    if (!job) return '';
    if (wVerify[job.id]) return wVerify[job.id];
    // Staff cari guna no. telefon penuh yang sama dengan rekod = sudah disahkan
    if (phoneMatch(wQ, job.customer && job.customer.phone)) {
      setVerified(job.id, 'No. telefon');
      return 'No. telefon';
    }
    return '';
  }
  // No. telefon disembunyikan untuk waranti aktif yang belum disahkan, supaya staff tidak terbaca kepada customer
  const wPhone = (j) => (j.warrantyOf || !warrantyActive(j) || verifiedHow(j) ? j.customer.phone : R.maskPhone(j.customer.phone));
  let scannerStop = null;
  let jsqrLoading = null;

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    if (!jsqrLoading) {
      jsqrLoading = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = 'js/vendor/jsQR.min.js?v=' + APP_VERSION;
        sc.onload = resolve;
        sc.onerror = () => {
          jsqrLoading = null;
          reject(new Error('Gagal muat pengimbas QR. Semak internet.'));
        };
        document.head.appendChild(sc);
      });
    }
    return jsqrLoading;
  }

  /* Teks dari QR -> { token } (link kad/resit cloud) atau { id } (no. resit / link mod tempatan) */
  function parseScan(text) {
    text = String(text || '').trim();
    if (!text) return null;
    if (/^[A-Z0-9]{2,8}-[A-Z0-9]{6}-[A-Z0-9]+$/i.test(text)) return { id: text.toUpperCase() };
    try {
      const u = new URL(text, location.href);
      const t = /#\/t\/([A-Za-z0-9_-]+)/.exec(u.hash);
      if (t) return { token: t[1] };
      const id = u.searchParams.get('id');
      if (id && /^[A-Za-z0-9_-]{8,}$/.test(id)) return { token: id };
      const d = R.decodeCustomerHash(u.hash);
      if (d && d.job && d.job.id) return { id: d.job.id };
    } catch (e) {}
    return null;
  }

  function decodeQR(ctx, w, h) {
    const img = ctx.getImageData(0, 0, w, h);
    const code = window.jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
    return code ? code.data : '';
  }

  function openScanner() {
    if (scannerStop) scannerStop();
    const ov = document.createElement('div');
    ov.className = 'scan-ov';
    ov.innerHTML = `
      <div class="scan-top"><button type="button" class="scan-x" aria-label="Tutup">✕</button><strong>Scan QR waranti</strong></div>
      <div class="scan-view"><video playsinline muted autoplay></video><div class="scan-frame"><span class="scan-laser"></span></div></div>
      <p class="scan-msg">Memulakan kamera…</p>
      <div class="scan-acts"><label class="btn">🖼 Guna gambar / screenshot QR<input type="file" accept="image/*" hidden></label></div>`;
    document.body.appendChild(ov);
    document.body.classList.add('modal-open');
    const video = ov.querySelector('video');
    const msg = ov.querySelector('.scan-msg');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let stream = null;
    let stopped = false;
    let timer = 0;
    let detector = null;
    let busy = false;

    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      ov.remove();
      document.body.classList.remove('modal-open');
      scannerStop = null;
    };
    scannerStop = stop;
    const found = (text) => {
      const r = parseScan(text);
      if (!r) {
        msg.textContent = '⚠️ QR ini bukan Kad Waranti / resit OGFIX. Cuba QR lain.';
        return false;
      }
      if (navigator.vibrate) navigator.vibrate(80);
      stop();
      if (r.id) setVerified(r.id, 'QR');
      location.hash = r.token ? '#/t/' + encodeURIComponent(r.token) : '#/w/' + encodeURIComponent(r.id);
      return true;
    };
    ov.querySelector('.scan-x').addEventListener('click', stop);

    // Cara kedua: gambar / screenshot QR (jika kamera tidak dapat dibuka)
    ov.querySelector('input[type=file]').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      msg.textContent = 'Membaca gambar…';
      try {
        await loadJsQR();
        const url = URL.createObjectURL(file);
        const img = await new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = url;
        });
        const c2 = document.createElement('canvas');
        const sc = Math.min(1, 1400 / Math.max(img.width, img.height));
        c2.width = Math.round(img.width * sc);
        c2.height = Math.round(img.height * sc);
        const x2 = c2.getContext('2d', { willReadFrequently: true });
        x2.drawImage(img, 0, 0, c2.width, c2.height);
        URL.revokeObjectURL(url);
        const text = decodeQR(x2, c2.width, c2.height);
        if (!text) msg.textContent = '⚠️ QR tidak dijumpai dalam gambar. Pastikan QR jelas & tidak terpotong.';
        else found(text);
      } catch (err) {
        msg.textContent = '⚠️ Gagal baca gambar: ' + errMsg(err);
      }
    });

    const tick = async () => {
      if (stopped) return;
      if (!busy && video.readyState >= 2 && video.videoWidth) {
        busy = true;
        try {
          const sc = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.round(video.videoWidth * sc);
          const h = Math.round(video.videoHeight * sc);
          if (canvas.width !== w) canvas.width = w;
          if (canvas.height !== h) canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          let text = '';
          if (detector) {
            const codes = await detector.detect(canvas);
            text = codes && codes[0] ? codes[0].rawValue : '';
          } else if (window.jsQR) text = decodeQR(ctx, w, h);
          if (text && found(text)) return;
        } catch (e) {
          /* cuba lagi frame seterusnya */
        }
        busy = false;
      }
      timer = setTimeout(tick, 120);
    };

    (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        msg.textContent = 'Kamera tidak dapat dibuka di sini. Guna butang gambar di bawah, atau cari manual.';
        loadJsQR().catch(() => {});
        return;
      }
      try {
        if ('BarcodeDetector' in window) {
          try {
            const fm = await window.BarcodeDetector.getSupportedFormats();
            if (fm.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch (e) {}
        }
        const libs = detector ? Promise.resolve() : loadJsQR();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        video.srcObject = stream;
        await video.play().catch(() => {});
        await libs;
        msg.textContent = 'Halakan kamera pada QR dalam phone pelanggan';
        tick();
      } catch (err) {
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        msg.textContent = denied
          ? '⚠️ Kamera tidak dibenarkan. Benarkan akses kamera untuk app ini (iPhone: Tetapan → Safari → Kamera → Benarkan), atau guna butang gambar di bawah.'
          : '⚠️ Tidak dapat buka kamera (' + errMsg(err) + '). Guna butang gambar di bawah.';
        loadJsQR().catch(() => {});
      }
    })();
  }

  function wItem(j) {
    const dev = [j.device.brand, j.device.model].filter(Boolean).join(' ');
    return `<a class="w-item" href="#/w/${encodeURIComponent(j.id)}">
      <div><strong>${esc(dev)}</strong> <span class="small muted">· ${esc(j.id)}</span></div>
      <div class="small">${esc(j.customer.name)} · ${esc(wPhone(j))}</div>
      <div class="small">${j.status === 'diambil' ? warrantyBadge(j) : badge(j.status) + (j.warrantyOf ? ' <span class="kod">🛡 Claim</span>' : '')}</div>
    </a>`;
  }

  async function viewWHome() {
    app.innerHTML = `
      <section class="w-home">
        <button type="button" class="w-scan" id="btnScan"><span class="w-scan-ic">📷</span>SCAN QR WARANTI</button>
        <div class="w-refresh">${refreshBtn('block')}</div>
        <a class="btn block terus-btn" href="#/terus">⚡ Repair Terus <span class="small">(siap terus, terus hantar resit / kad)</span></a>
        <label class="w-search">Atau cari manual
          <input type="search" id="wq" placeholder="No. telefon, nama atau no. resit…" value="${esc(wQ)}" autocomplete="off">
        </label>
        <div id="wres"></div>
      </section>
      <section class="card w-claims"><h3>🛠 Claim sedang dibaiki</h3><div id="wclaims"><div class="empty">Memuatkan…</div></div></section>
      <details class="card w-active" id="wactiveBox"><summary><h3>🛡 Waranti aktif <span class="muted" id="wactiveN"></span></h3></summary><div id="wactive"></div></details>
      <p class="center small"><a href="index.html">↗ Buka app utama (Terima Device)</a></p>`;
    $('#btnScan').addEventListener('click', openScanner);
    let all = [];
    const drawRes = () => {
      const q = wQ.trim().toLowerCase();
      const qd = q.replace(/\D/g, '');
      if (!q) {
        $('#wres').innerHTML = '';
        return;
      }
      const list = all
        .filter((j) => {
          if (!(j.status === 'diambil' && j.pickup) && !j.warrantyOf) return false;
          const hay = [j.id, j.customer.name, j.customer.phone, j.device.brand, j.device.model].join(' ').toLowerCase();
          return hay.includes(q) || (qd.length >= 3 && (normPhone(j.customer.phone).includes(qd) || hay.replace(/\D/g, '').includes(qd)));
        })
        .sort((a, b) => warrantyActive(b) - warrantyActive(a) || ((b.pickup && b.pickup.at) || b.createdAt).localeCompare((a.pickup && a.pickup.at) || a.createdAt));
      $('#wres').innerHTML = `<p class="small muted">${list.length} rekod ditemui${list.length > 30 ? ' (30 terbaru dipapar)' : ''}</p>` +
        (list.length ? `<div class="w-list">${list.slice(0, 30).map(wItem).join('')}</div>` : '<div class="empty">Tiada rekod. Semak ejaan, atau cari guna no. telefon.</div>');
    };
    const drawClaims = () => {
      const open = all.filter((j) => j.warrantyOf && j.status !== 'diambil').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      $('#wclaims').innerHTML = open.length ? `<div class="w-list">${open.map(wItem).join('')}</div>` : '<p class="small muted">Tiada claim dalam proses.</p>';
    };
    // Semua device dalam tempoh waranti, yang paling hampir tamat di atas
    const drawActive = () => {
      const act = all
        .filter((j) => j.status === 'diambil' && j.pickup && warrantyActive(j))
        .sort((a, b) => warrantyUntil(a) - warrantyUntil(b));
      $('#wactiveN').textContent = `(${act.length})`;
      $('#wactive').innerHTML = act.length
        ? `<p class="small muted">Paling hampir tamat di atas.${act.length > 100 ? ' 100 pertama dipapar, guna carian untuk yang lain.' : ''}</p><div class="w-list">${act
            .slice(0, 100)
            .map(wItem)
            .join('')}</div>`
        : '<p class="small muted">Tiada device dalam tempoh waranti.</p>';
    };
    const refresh = async () => {
      all = await DB.allJobs({ full: CLOUD });
      if (currentView !== 'list' || !$('#wres')) return;
      drawRes();
      drawClaims();
      drawActive();
    };
    listRefresh = refresh;
    let t;
    $('#wq').addEventListener('input', (e) => {
      wQ = e.target.value;
      clearTimeout(t);
      t = setTimeout(drawRes, 200);
    });
    await refresh();
  }

  async function viewWToken(token) {
    app.innerHTML = '<div class="empty">Mencari kad waranti…</div>';
    const job = await DB.findByToken(token);
    if (job) {
      setVerified(job.id, 'QR'); // token Kad Waranti hanya ada dalam QR / link customer
      return location.replace('#/w/' + encodeURIComponent(job.id));
    }
    app.innerHTML = `<div class="card"><h2>Kad tidak dijumpai</h2>
      <p>QR ini tidak sepadan dengan mana-mana rekod. Mungkin rekod telah dipadam.</p>
      <div class="btn-col"><a class="btn primary" href="#/">← Kembali</a></div></div>`;
  }

  async function viewWJob(id, params) {
    let job = await DB.getJob(id);
    if (!job) {
      app.innerHTML = `<div class="card"><h2>Rekod tidak dijumpai</h2><p>${esc(id)}</p><a class="btn primary" href="#/">← Kembali</a></div>`;
      return;
    }
    // Rekod lama tanpa token: jana sekali supaya Kad Waranti boleh dihantar
    if (CLOUD && !job.receiptToken) {
      try {
        const cur = await freshJob(job);
        cur.receiptToken = R.newReceiptToken();
        addLog(cur, 'resit', []);
        await saveJob(cur);
        job = cur;
      } catch (err) {
        console.warn('jana token', err);
      }
    }
    const all = await DB.allJobs({ full: CLOUD });
    if (currentView !== 'w') return;
    const claims = all.filter((x) => x.warrantyOf === job.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const openClaim = claims.find((c) => c.status !== 'diambil');
    const orig = job.warrantyOf ? all.find((x) => x.id === job.warrantyOf) : null;
    const w = R.warrantyInfo(job);
    const pk = job.pickup || {};
    const date = (d) => fmtDate(d.toISOString(), false);
    const banner = {
      aktif: `<div class="w-banner ok"><b>✅ WARANTI AKTIF</b>Tamat ${w.end && date(w.end)} · <strong>${w.daysLeft === 1 ? 'hari terakhir' : w.daysLeft + ' hari lagi'}</strong></div>`,
      tamat: `<div class="w-banner no"><b>❌ WARANTI TAMAT</b>Tamat ${w.end && date(w.end)} · lepas ${w.daysAgo} hari</div>`,
      tiada: `<div class="w-banner none"><b>TIADA WARANTI</b>Device ini diserahkan tanpa waranti</div>`,
      belum: `<div class="w-banner none"><b>BELUM DIAMBIL</b>Status sekarang: ${esc(R.statusInfo(job.status).label)}</div>`,
    }[w.state];
    const dev = [job.device.brand, job.device.model].filter(Boolean).join(' ');
    const rowKv = (k, v) => (v === '' || v == null ? '' : `<div class="kv"><span>${esc(k)}</span><strong>${v}</strong></div>`);

    let actions = '';
    const how = verifiedHow(job);
    if (w.state === 'aktif' && !how) {
      actions = `<div class="card w-verify">
        <h3>🔒 Sahkan pemilik dulu</h3>
        <p class="small">Device ni dibuka tanpa scan QR. Minta customer <b>sebut sendiri</b> no. telefon yang diberi masa repair, kemudian taip di bawah.</p>
        <form id="wvForm" class="w-vform" novalidate>
          <input name="ph" type="tel" inputmode="tel" placeholder="No. telefon customer" autocomplete="off">
          <button class="btn primary" type="submit">Sahkan</button>
        </form>
        <p class="w-verr" id="wvErr" hidden></p>
        <p class="small muted">Customer ada QR Kad Waranti (contoh dalam WhatsApp di phone lain)? Tekan ‹ Kembali dan scan QR.</p>
      </div>`;
    } else if (w.state === 'aktif') {
      actions = `<p class="w-verified">🔓 Pemilik disahkan melalui <b>${esc(how)}</b></p>
        <a class="btn claim-go block big" href="#/wclaim/${encodeURIComponent(job.id)}">🛠 BUAT CLAIM</a>
        <a class="btn reject-go block" href="#/wtolak/${encodeURIComponent(job.id)}">❌ Tolak claim (tak layak)</a>`;
    } else if (w.state === 'belum') {
      actions = `<a class="btn primary block big" href="index.html#/job/${encodeURIComponent(job.id)}">↗ Buka dalam app utama</a>`;
    } else {
      actions = `<div class="w-note">${w.state === 'tamat' ? 'Waranti dah tamat.' : 'Tiada waranti.'} Boleh terima sebagai <strong>repair baru</strong> (berbayar).</div>
        <a class="btn primary block big" href="index.html#/baru?dari=${encodeURIComponent(job.id)}">＋ Terima sebagai repair baru</a>`;
    }

    app.innerHTML = `
      <p class="w-back"><a href="#/">‹ Kembali</a></p>
      <div class="w-job">
        ${banner}
        ${openClaim ? `<div class="w-warn">⚠️ Ada claim belum selesai: <a href="#/w/${encodeURIComponent(openClaim.id)}"><strong>${esc(openClaim.id)}</strong></a> (${esc(R.statusInfo(openClaim.status).label)}). Pastikan bukan claim berulang.</div>` : ''}
        <div class="card">
          <div class="w-dev">${esc([dev, job.device.color].filter(Boolean).join(' · '))}</div>
          <div class="small muted">Resit ${esc(job.id)} · ${esc(job.customer.name)} · ${esc(wPhone(job))}</div>
          <div class="w-kv">
            ${rowKv(pk.note ? 'Kerja dibuat' : 'Masalah', esc(pk.note || job.problem))}
            ${job.pickup ? rowKv('Harga akhir', money(pk.finalPrice)) : ''}
            ${rowKv('PIC', esc(job.pic || '-'))}
            ${rowKv('Diterima', fmtDate(job.createdAt, false))}
            ${job.pickup ? rowKv('Diambil', fmtDate(pk.at, false)) : ''}
            ${w.end ? rowKv('Waranti', esc(w.label) + ' · hingga ' + date(w.end)) : ''}
          </div>
        </div>
        <div class="card">
          <h3>Sejarah claim</h3>
          ${orig || job.warrantyOf ? `<p class="small">🛡 Job ini ialah claim untuk <a href="#/w/${encodeURIComponent(job.warrantyOf)}"><strong>${esc(job.warrantyOf)}</strong></a>${orig && orig.pic ? ` (dibaiki oleh ${esc(orig.pic)})` : ''}${
            job.claimVerify ? ` · pemilik disahkan melalui ${esc(job.claimVerify)}` : ''
          }</p>` : ''}
          ${
            claims.length
              ? `<div class="w-list">${claims.map(wItem).join('')}</div>`
              : (job.claimRejects || []).length
                ? ''
                : '<p class="small muted">Tiada claim sebelum ni.</p>'
          }
          ${(job.claimRejects || [])
            .slice()
            .reverse()
            .map(
              (r, i) => `<div class="w-reject">
            <div><b>❌ Claim ditolak</b> <span class="small muted">· ${fmtDate(r.at)}${r.by ? ' · ' + esc(r.by) : ''}${r.verify ? ' · disahkan: ' + esc(r.verify) : ''}</span></div>
            <div class="small"><b>Sebab:</b> ${esc((r.reasons || []).join(', '))}</div>
            ${r.problem ? `<div class="small"><b>Masalah dibawa:</b> ${esc(r.problem)}</div>` : ''}
            ${r.note ? `<div class="small"><b>Nota:</b> ${esc(r.note)}</div>` : ''}
            <div class="photos rj-photos" data-rj="${(job.claimRejects || []).length - 1 - i}"><span class="small muted">Memuatkan gambar…</span></div>
          </div>`
            )
            .join('')}
        </div>
        ${actions}
        ${
          kadReady(job)
            ? `<button class="btn wa block kad-send">📲 Hantar Kad Waranti</button><p class="small muted center kad-sent-info">${esc(kadSentInfo(job))}</p>`
            : ''
        }
        <div class="btn-row w-more">
          <a class="btn" href="${esc(customerLink(job, settings))}" target="_blank" rel="noopener">📄 Lihat resit</a>
          ${job.status === 'diambil' ? `<a class="btn" href="${esc(R.kadLink(job, settings))}" target="_blank" rel="noopener">🛡 Lihat kad</a>` : ''}
          <a class="btn" href="index.html#/job/${encodeURIComponent(job.id)}">↗ App utama</a>
        </div>
      </div>`;
    $$('.kad-send').forEach((b) => b.addEventListener('click', () => sendKad(job)));
    if (params && params.get('terus'))
      sendAfterPrompt(job, '⚡ Repair terus direkodkan', () => history.replaceState(null, '', '#/w/' + encodeURIComponent(job.id)));
    if ($('#wvForm'))
      $('#wvForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = e.target.ph.value;
        const err = $('#wvErr');
        if (phoneMatch(v, job.customer.phone)) {
          setVerified(job.id, 'No. telefon');
          toast('✔ No. telefon sepadan');
          return route();
        }
        err.hidden = false;
        err.textContent = normPhone(v).length < 9
          ? 'Taip no. telefon penuh (cth 012-3456789).'
          : '❌ Nombor tak sepadan dengan rekod. Tanya semula customer, atau minta dia tunjuk QR Kad Waranti.';
      });
    // Gambar bukti tolak claim
    $$('.rj-photos').forEach(async (box) => {
      const r = job.claimRejects[Number(box.dataset.rj)];
      let list = [];
      try {
        list = r.photos || (DB.getExtraPhotos ? await DB.getExtraPhotos(r.photoKey, r.photoCount) : []);
      } catch (e) {}
      if (!box.isConnected) return;
      box.innerHTML = list.length
        ? list.map((p) => `<div class="ph"><img src="${p}" alt="Bukti"></div>`).join('')
        : '<span class="small muted">Tiada gambar</span>';
    });
  }

  /* ---------- Tolak claim: sebab + gambar bukti wajib, direkod pada job asal ---------- */
  async function viewWReject(id) {
    const src = await DB.getJob(id);
    if (!src) throw new Error('Rekod tidak dijumpai: ' + id);
    if (!verifiedHow(src)) return location.replace('#/w/' + encodeURIComponent(src.id));
    const dev = [src.device.brand, src.device.model].filter(Boolean).join(' ');
    const w = R.warrantyInfo(src);
    let photos = [];
    app.innerHTML = `
      <p class="w-back"><a href="#/w/${encodeURIComponent(src.id)}">‹ Kembali</a></p>
      <form id="rform" class="card form w-cform w-rform" novalidate>
        <div class="w-cfor rj-for">
          <div class="small muted">Tolak claim waranti untuk</div>
          <div class="w-dev">${esc(dev)} · ${esc(src.id)}</div>
          <div class="small">${esc(src.customer.name)} · ${esc(src.customer.phone)}${w.end ? ` · waranti hingga ${fmtDate(w.end.toISOString(), false)}` : ''}</div>
        </div>
        <label>Masalah yang customer bawa *<textarea name="problem" rows="2" required placeholder="cth: LCD tak menyala"></textarea></label>
        <div class="sig-label">Sebab ditolak * <span class="small muted">(boleh pilih lebih dari satu)</span></div>
        <div class="qp rj-reasons">${REJECT_REASONS.map((r) => `<button type="button" class="chip" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <label>📷 Gambar bukti * <span class="small muted">(minimum 1: kesan air, retak, seal dan lain-lain)</span><input type="file" id="photoInput" accept="image/*" capture="environment" multiple></label>
        <div class="photos" id="photoPreview"></div>
        <label>Nota <span class="small muted">(wajib jika Lain-lain)</span><textarea name="note" rows="2" placeholder="cth: Ada kesan air dalam slot SIM"></textarea></label>
        <label>Staff<input name="staff" value="${esc(localStorageGet('lastStaff') || me())}"></label>
        <div class="form-error" id="formError" hidden></div>
        <button class="btn danger-solid block big" type="submit">❌ Simpan & tolak claim</button>
        <p class="small muted center">Rekod ini disimpan dalam sejarah claim resit ${esc(src.id)}. Customer masih boleh repair sebagai kerja baru (berbayar).</p>
      </form>`;
    const picked = new Set();
    $('#rform .rj-reasons').addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      if (picked.has(b.dataset.r)) picked.delete(b.dataset.r);
      else picked.add(b.dataset.r);
      b.classList.toggle('on', picked.has(b.dataset.r));
    });
    const drawPhotos = () =>
      ($('#photoPreview').innerHTML = photos.map((p, i) => `<div class="ph"><img src="${p}" alt=""><button type="button" data-i="${i}" title="Buang">✕</button></div>`).join(''));
    $('#photoPreview').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      e.stopPropagation();
      photos.splice(Number(b.dataset.i), 1);
      drawPhotos();
    });
    $('#photoInput').addEventListener('change', async (e) => {
      for (const f of Array.from(e.target.files || [])) {
        try {
          photos.push(await resizeImage(f));
        } catch (err) {
          toast('Gagal baca gambar');
        }
      }
      e.target.value = '';
      drawPhotos();
    });
    $('#rform').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      const reasons = REJECT_REASONS.filter((r) => picked.has(r));
      const note = fd.get('note').trim();
      const errors = [];
      if (!fd.get('problem').trim()) errors.push('Masalah yang customer bawa');
      if (!reasons.length) errors.push('Sebab ditolak');
      if (reasons.includes('✏️ Lain-lain') && !note) errors.push('Nota (untuk Lain-lain)');
      if (photos.length < 1) errors.push('Gambar bukti (minimum 1)');
      const errBox = $('#formError');
      if (errors.length) {
        errBox.hidden = false;
        errBox.innerHTML = '<strong>Sila lengkapkan:</strong> ' + errors.map(esc).join(', ');
        errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      errBox.hidden = true;
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Menyimpan…';
      const staff = fd.get('staff').trim();
      localStorageSet('lastStaff', staff);
      try {
        const cur = await freshJob(src);
        const n = (cur.claimRejects || []).length;
        const rec = {
          at: new Date().toISOString(),
          by: staff || me() || '',
          reasons: reasons.map((r) => r.replace(/^\S+\s/, '')),
          problem: fd.get('problem').trim(),
          note,
          photoCount: photos.length,
          verify: verifiedHow(src),
        };
        if (CLOUD) {
          rec.photoKey = `${cur.id}__tolak${n + 1}`;
          await DB.putExtraPhotos(rec.photoKey, photos);
        } else rec.photos = photos.slice();
        cur.claimRejects = (cur.claimRejects || []).concat([rec]);
        cur.updatedAt = rec.at;
        addLog(cur, 'tolak', [{ f: 'Claim ditolak', from: '', to: rec.reasons.join(', ') + (note ? ' (' + note + ')' : '') }]);
        const res = await saveJob(cur);
        const name = (cur.customer && cur.customer.name) || '';
        const msg =
          `${greet(name)}\n\nKami telah memeriksa ${dev} anda (resit *${cur.id}*).\n\n` +
          `Harap maaf, claim waranti *tidak dapat diterima* kerana:\n${rec.reasons.map((r) => '• ' + r).join('\n')}` +
          (note ? `\n\nNota: ${note}` : '') +
          `\n\nKami masih boleh membaiki device ini sebagai kerja baru (berbayar). Sila hubungi kami jika mahu sebut harga.\n\n${signoff()}`;
        waPrompt({
          title: res === 'pending' ? '❌ Claim ditolak (akan sync bila ada internet)' : '❌ Claim ditolak & direkod',
          info: 'Hantar sebab kepada customer supaya ada rekod bertulis.',
          phone: cur.customer.phone,
          msg,
          btn: 'Hantar sebab ke WhatsApp',
          onClose: () => (location.hash = '#/w/' + encodeURIComponent(cur.id)),
        });
      } catch (err) {
        alert('Gagal simpan: ' + errMsg(err));
        btn.disabled = false;
        btn.textContent = '❌ Simpan & tolak claim';
      }
    });
  }

  async function viewWClaim(id) {
    const src = await DB.getJob(id);
    if (!src) throw new Error('Rekod tidak dijumpai: ' + id);
    const w = R.warrantyInfo(src);
    if (w.state !== 'aktif') {
      app.innerHTML = `<div class="card"><h2>Tidak boleh claim</h2><p>Waranti ${esc(src.id)} ${w.state === 'tamat' ? 'telah tamat' : 'tidak aktif'}.</p>
        <div class="btn-col"><a class="btn primary" href="#/w/${encodeURIComponent(src.id)}">← Kembali</a></div></div>`;
      return;
    }
    if (!verifiedHow(src)) return location.replace('#/w/' + encodeURIComponent(src.id));
    const dev = [src.device.brand, src.device.model].filter(Boolean).join(' ');
    const checks = (name, options) =>
      options.map((o) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join('');
    let photos = [];
    app.innerHTML = `
      <p class="w-back"><a href="#/w/${encodeURIComponent(src.id)}">‹ Kembali</a></p>
      <form id="cform" class="card form w-cform" novalidate>
        <div class="w-cfor">
          <div class="small muted">Claim waranti untuk</div>
          <div class="w-dev">${esc(dev)} · ${esc(src.id)}</div>
          <div class="small w-ok">✅ Waranti aktif, ${w.daysLeft === 1 ? 'hari terakhir' : w.daysLeft + ' hari lagi'}${src.pic ? ` · dibaiki oleh ${esc(src.pic)}` : ''}</div>
        </div>
        <div class="grid2">
          <label>Nama pelanggan *<input name="name" required value="${esc(src.customer.name)}" autocomplete="off"></label>
          <label>No. telefon (WhatsApp) *<input name="phone" type="tel" required inputmode="tel" value="${esc(src.customer.phone)}"></label>
        </div>
        <label>Masalah sekarang *<textarea name="problem" rows="3" required placeholder="cth: LCD bergaris hijau sebelah kanan, touch ok"></textarea></label>
        <div class="pc-block">
          <div class="sig-label">Kunci skrin device (untuk ujian)</div>
          <div class="seg">
            <label><input type="radio" name="pcType" value="none" checked><span>Tiada</span></label>
            <label><input type="radio" name="pcType" value="pin"><span>PIN / Kata laluan</span></label>
            <label><input type="radio" name="pcType" value="pattern"><span>Pattern</span></label>
          </div>
          <div id="pcPin" hidden><input name="passcode" autocomplete="off" placeholder="cth: 123456"></div>
          <div id="pcPattern" hidden>
            <div class="pattern-pad" id="patternPad"></div>
            <div class="pattern-info"><span id="patternText" class="small"></span><button type="button" class="btn small" id="patternClear">Lukis semula</button></div>
          </div>
        </div>
        <label>📷 Gambar device * <span class="small muted">(minimum ${MIN_CLAIM_PHOTOS})</span><input type="file" id="photoInput" accept="image/*" capture="environment" multiple></label>
        <div class="w-photo-hint">⚠️ Ambil gambar: <b>depan</b> (skrin menyala jika boleh), <b>belakang</b>, dan <b>bahagian yang rosak</b>.</div>
        <div class="photos" id="photoPreview"></div>
        <details class="w-extra"><summary>Aksesori & keadaan fizikal (pilihan)</summary>
          <div class="checks">${checks('acc', ACCESSORIES)}</div>
          <div class="checks">${checks('cond', CONDITIONS)}</div>
        </details>
        <div class="grid2">
          <label>PIC repair<select name="pic">${picOptions(src.pic || '')}</select></label>
          <label>Anggaran siap<input name="eta" type="date"></label>
        </div>
        <label>Diterima oleh (staff)<input name="staff" value="${esc(localStorageGet('lastStaff') || me())}"></label>
        <details class="terms-box"><summary>Baca Terma & Syarat</summary><ol>${String(settings.terms || '')
          .split('\n')
          .filter((t) => t.trim())
          .map((t) => `<li>${esc(t)}</li>`)
          .join('')}</ol></details>
        <label class="check"><input type="checkbox" name="agree" required><span>Pelanggan telah membaca dan bersetuju dengan terma & syarat.</span></label>
        <div class="sig-wrap">
          <div class="sig-label">Tandatangan pelanggan *</div>
          <canvas id="sig" class="sig-pad"></canvas>
          <button type="button" class="btn small" id="sigClear">Padam tandatangan</button>
        </div>
        <div class="form-error" id="formError" hidden></div>
        <button class="btn primary block big" type="submit">💾 Simpan claim</button>
        <p class="small muted center">Data pelanggan & device diisi automatik dari resit ${esc(src.id)}. Harga RM0.</p>
      </form>`;

    const pPad = patternPad($('#patternPad'), [], (seq) => showPat(seq));
    const showPat = (seq) =>
      ($('#patternText').textContent = seq.length ? `Pattern: ${seq.join(' → ')}${seq.length < 4 ? ' (minimum 4 titik)' : ''}` : 'Minta pelanggan lukis pattern di atas dengan jari');
    showPat([]);
    $('#patternClear').addEventListener('click', () => pPad.clear());
    const showPc = () => {
      const t = ($('#cform [name=pcType]:checked') || {}).value || 'none';
      $('#pcPin').hidden = t !== 'pin';
      $('#pcPattern').hidden = t !== 'pattern';
    };
    $$('#cform [name=pcType]').forEach((r) => r.addEventListener('change', showPc));
    const pad = signaturePad($('#sig'));
    $('#sigClear').addEventListener('click', () => pad.clear());
    const drawPhotos = () =>
      ($('#photoPreview').innerHTML = photos.map((p, i) => `<div class="ph"><img src="${p}" alt=""><button type="button" data-i="${i}" title="Buang">✕</button></div>`).join(''));
    $('#photoPreview').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      photos.splice(Number(b.dataset.i), 1);
      drawPhotos();
    });
    $('#photoInput').addEventListener('change', async (e) => {
      for (const f of Array.from(e.target.files || [])) {
        try {
          photos.push(await resizeImage(f));
        } catch (err) {
          toast('Gagal baca gambar');
        }
      }
      e.target.value = '';
      drawPhotos();
    });

    $('#cform').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      const errors = [];
      if (!fd.get('name').trim()) errors.push('Nama pelanggan');
      if (fd.get('phone').replace(/\D/g, '').length < 9) errors.push('No. telefon yang sah');
      if (!fd.get('problem').trim()) errors.push('Masalah sekarang');
      const pcType = fd.get('pcType') || 'none';
      const patSeq = pPad.get();
      if (pcType === 'pattern' && patSeq.length < 4) errors.push('Pattern (minimum 4 titik)');
      if (pcType === 'pin' && !fd.get('passcode').trim()) errors.push('PIN / kata laluan');
      if (!fd.get('agree')) errors.push('Persetujuan terma & syarat');
      if (pad.isEmpty()) errors.push('Tandatangan pelanggan');
      if (photos.length < MIN_CLAIM_PHOTOS) errors.push(`Gambar device (minimum ${MIN_CLAIM_PHOTOS}, sekarang ${photos.length})`);
      const errBox = $('#formError');
      if (errors.length) {
        errBox.hidden = false;
        errBox.innerHTML = '<strong>Sila lengkapkan:</strong> ' + errors.map(esc).join(', ');
        errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      errBox.hidden = true;
      if (!phoneLooksOk(fd.get('phone')) && !confirm(phoneWarn(fd.get('phone')))) return;
      const btn = f.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Menyimpan…';
      const now = new Date().toISOString();
      const staff = fd.get('staff').trim();
      localStorageSet('lastStaff', staff);
      const data = {
        customer: { name: fd.get('name').trim(), phone: fd.get('phone').trim() },
        device: {
          brand: src.device.brand || '',
          model: src.device.model || '',
          color: src.device.color || '',
          imei: src.device.imei || '',
          passcode: pcType === 'pin' ? fd.get('passcode').trim() : pcType === 'pattern' ? 'P:' + patSeq.join('-') : '',
        },
        accessories: fd.getAll('acc'),
        accessoriesOther: '',
        condition: fd.getAll('cond'),
        conditionNote: '',
        problem: `Claim waranti (${src.id}): ${fd.get('problem').trim()}`,
        estimate: 0,
        deposit: 0,
        eta: fd.get('eta') || '',
        staff,
        pic: fd.get('pic') || '',
        intakeWarranty: 'kedai',
        notes: '',
        updatedAt: now,
        createdAt: now,
        status: 'diterima',
        history: [{ status: 'diterima', at: now, note: `Claim waranti untuk ${src.id}`, by: me() || staff }],
        signIn: pad.toDataURL(),
        agreed: true,
        pickup: null,
        warrantyOf: src.id,
        claimVerify: verifiedHow(src),
      };
      try {
        data.id = await nextId();
        data.pickupCode = await newPickupCode();
        addLog(
          data,
          'cipta',
          (photos.length ? [{ f: 'Gambar', from: '', to: String(photos.length) }] : []).concat([
            { f: 'Claim waranti', from: '', to: src.id },
            { f: 'Pengesahan pemilik', from: '', to: data.claimVerify },
          ])
        );
        const result = await saveJob(data, photos);
        savedToast(result, 'Claim disimpan');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '💾 Simpan claim';
        errBox.hidden = false;
        errBox.textContent = 'Gagal simpan: ' + errMsg(err) + ' Cuba kurangkan bilangan gambar.';
        return;
      }
      location.hash = '#/wsiap/' + encodeURIComponent(data.id);
    });
  }

  async function viewWDone(id) {
    const job = await DB.getJob(id);
    if (!job) throw new Error('Rekod tidak dijumpai: ' + id);
    app.innerHTML = `
      <div class="card w-done">
        <div class="w-done-ic">✓</div>
        <h2>Claim disimpan</h2>
        <p class="muted">${esc([job.device.brand, job.device.model].filter(Boolean).join(' '))} · ${esc(job.customer.name)}</p>
        <div class="w-kv">
          <div class="kv"><span>No. resit claim</span><strong>${esc(job.id)}</strong></div>
          <div class="kv"><span>Claim untuk</span><strong>${esc(job.warrantyOf || '-')}</strong></div>
          <div class="kv"><span>PIC</span><strong>${esc(job.pic || '-')}</strong></div>
        </div>
        ${job.pickupCode ? `<div class="notice-code">✍️ Tulis <strong>${esc(job.pickupCode)}</strong> pada sticker / kertas dan lekat pada device.</div>` : ''}
        <button class="btn wa block big" id="btnWaR">📲 Hantar resit claim ke WhatsApp</button>
        <div class="btn-row w-more">
          <a class="btn" href="index.html#/job/${encodeURIComponent(job.id)}">↗ Buka dalam app utama</a>
          <a class="btn" href="#/">← Kembali ke Waranti</a>
        </div>
        <p class="small muted">Claim ini dah masuk Senarai & Kerja saya dalam app utama. Technician repair macam biasa.</p>
      </div>`;
    $('#btnWaR').addEventListener('click', () => waOpen(job.customer.phone, receiptMsg(job)));
  }

  /* ---------------- kerja saya (technician) ---------------- */
  const QUICK = {
    diterima: [['diperiksa', '🔍 Mula periksa'], ['dibaiki', '🔧 Mula repair'], ['menunggu_part', '⏳ Tunggu part'], ['siap', '✅ Siap']],
    diperiksa: [['dibaiki', '🔧 Mula repair'], ['menunggu_part', '⏳ Tunggu part'], ['siap', '✅ Siap']],
    dibaiki: [['menunggu_part', '⏳ Tunggu part'], ['siap', '✅ Siap']],
    menunggu_part: [['dibaiki', '🔧 Part sampai – repair'], ['siap', '✅ Siap']],
  };

  async function viewMine() {
    const pics = picList();
    let mine = localStorageGet('myPic');
    if (!mine) mine = pics.find((n) => n.toLowerCase() === String(me()).toLowerCase()) || '';

    app.innerHTML = `
      <section class="hero hero-sm">
        <div>
          <div class="eyebrow">Technician</div>
          <h1>Kerja saya</h1>
        </div>
        ${refreshBtn()}
        <label class="mine-pick">Saya ialah
          <select id="myPic"><option value="">— Pilih nama —</option>${pics
            .map((n) => `<option ${n === mine ? 'selected' : ''}>${esc(n)}</option>`)
            .join('')}</select>
        </label>
      </section>
      <div id="mineBody"><div class="empty">Memuatkan…</div></div>`;

    $('#myPic').addEventListener('change', (e) => {
      localStorageSet('myPic', e.target.value);
      viewMine();
    });

    let byId = {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const card = (j, actions) => {
      const days = daysSince(j.createdAt);
      const late = j.eta && new Date(j.eta + 'T23:59:59') < new Date() && ['diterima', 'diperiksa', 'dibaiki', 'menunggu_part'].includes(j.status);
      const lateDays = late ? Math.max(1, Math.floor((today - new Date(j.eta + 'T00:00:00')) / 864e5)) : 0;
      const sd = stuckDays(j);
      return `<div class="mjob ${late || sd ? 'late' : ''}">
        <div class="job-top"><a href="#/job/${encodeURIComponent(j.id)}"><strong>${esc(j.id)}</strong></a>${badge(j.status)}</div>
        <div class="job-dev">${esc([j.device.brand, j.device.model].filter(Boolean).join(' '))}${j.warrantyOf ? ' <span class="kod">🛡 Waranti</span>' : ''}</div>
        <div class="small">${esc(j.problem)}</div>
        <div class="small mjob-cust">👤 ${esc(j.customer.name)} · ${esc(j.customer.phone)}</div>
        ${contactBtns(j, true)}
        <div class="small muted">${days} hari dalam kedai${j.eta ? ` · Anggaran siap ${fmtDate(j.eta, false)}` : ''}${late ? ` · <strong class="late-txt">Lewat ${lateDays} hari</strong>` : ''}${
          sd ? ` · <strong class="late-txt">⏰ Status tak bertukar ${sd} hari</strong>` : ''
        }</div>
        <div class="mjob-acts">${actions}</div>
      </div>`;
    };

    const draw = (jobs, kt) => {
      byId = {};
      jobs.forEach((j) => (byId[j.id] = j));
      if (!mine) {
        $('#mineBody').innerHTML = '<div class="card empty">Pilih nama anda di atas untuk melihat kerja anda.</div>';
        return;
      }
      const active = jobs.filter((j) => j.status !== 'diambil');
      const sortQ = (a, b) => {
        const ea = a.eta || '9999';
        const eb = b.eta || '9999';
        return ea === eb ? (a.createdAt < b.createdAt ? -1 : 1) : ea < eb ? -1 : 1;
      };
      const my = active.filter((j) => j.pic === mine);
      let progress = '';
      if (kt && kt.ok) {
        const pct = kt.target ? Math.min(100, Math.round((kt.total / kt.target) * 100)) : 100;
        const mineCom = commissionJobs(jobs, kt.month, kt.hitDate).filter((x) => x.job.pic === mine);
        const com = kpRound(mineCom.reduce((a, x) => a + x.com, 0));
        progress = `<section class="card target-card">
          <div class="target-head"><strong>🎯 Sasaran kedai bulan ini</strong><span>${money(kt.total)} / ${money(kt.target)}</span></div>
          <div class="target-bar"><span style="width:${pct}%"></span></div>
          <div class="small">${
            kt.hitDate
              ? `✅ Kedai capai sasaran pada <strong>${fmtDate(kt.hitDate + 'T12:00:00', false)}</strong> · Komisen anda: <strong>${money(com)}</strong> (${mineCom.length} phone)`
              : `<span class="muted">${pct}% · lagi <strong>${money(kt.target - kt.total)}</strong> untuk kedai capai sasaran. Selepas itu, anda dapat ${Number(settings.commissionRate || 0)}% bagi setiap phone yang dibayar.</span>`
          }</div>
          <div class="small muted">Dikira daripada kutipan harian (halaman Kutipan).</div>
        </section>`;
      }
      const todo = my.filter((j) => ['diterima', 'diperiksa', 'dibaiki'].includes(j.status)).sort(sortQ);
      const part = my.filter((j) => j.status === 'menunggu_part').sort(sortQ);
      const done = my.filter((j) => ['siap', 'batal'].includes(j.status));
      const free = active.filter((j) => !j.pic && ['diterima', 'diperiksa', 'dibaiki', 'menunggu_part'].includes(j.status)).sort(sortQ);
      const acts = (j) =>
        (QUICK[j.status] || []).map(([s, l]) => `<button class="btn small ${s === 'siap' ? 'primary' : ''}" data-act="${s}" data-id="${esc(j.id)}">${l}</button>`).join('');
      const section = (title, list, actFn, empty) =>
        `<section class="card mine-sec"><h2>${title} <span class="muted">(${list.length})</span></h2>${
          list.length ? `<div class="mjobs">${list.map((j) => card(j, actFn(j))).join('')}</div>` : `<p class="muted small">${empty}</p>`
        }</section>`;
      $('#mineBody').innerHTML =
        progress +
        `<div class="tiles mine-tiles">
          <div class="tile" style="border-left-color:#0891b2"><span class="tile-label">Perlu dibuat</span><span class="tile-n">${todo.length}</span></div>
          <div class="tile" style="border-left-color:#d97706"><span class="tile-label">Tunggu part</span><span class="tile-n">${part.length}</span></div>
          <div class="tile" style="border-left-color:#16a34a"><span class="tile-label">Siap, tunggu pelanggan</span><span class="tile-n">${done.length}</span></div>
        </div>` +
        section('🔧 Perlu dibuat', todo, acts, 'Tiada kerja tertunggak. 👍') +
        section('⏳ Menunggu part', part, acts, 'Tiada.') +
        section('📥 Belum ada PIC', free, (j) => `<button class="btn small primary" data-take="${esc(j.id)}">Ambil kerja ini</button>`, 'Semua job sudah ada PIC.') +
        (done.length
          ? `<details class="card mine-sec"><summary><h2>✅ Siap, tunggu pelanggan <span class="muted">(${done.length})</span></h2></summary><div class="mjobs">${done
              .map((j) => card(j, `<a class="btn small" href="#/job/${encodeURIComponent(j.id)}">Buka</a>`))
              .join('')}</div></details>`
          : '');
    };

    const refresh = async () => {
      const jobs = await DB.allJobs();
      const kt = settings.showTargetToTech !== false && mine ? await shopTarget(monthKey(new Date())) : null;
      if (currentView !== 'saya' || !$('#mineBody')) return;
      draw(jobs, kt);
    };
    listRefresh = refresh;

    $('#mineBody').addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]');
      const take = e.target.closest('[data-take]');
      if (!act && !take) return;
      if (take) {
        const j2 = await freshById(take.dataset.take);
        if (!j2) return refresh();
        addLog(j2, 'edit', [{ f: 'PIC repair', from: j2.pic || '', to: mine }]);
        j2.pic = mine;
        j2.updatedAt = new Date().toISOString();
        try {
          savedToast(await saveJob(j2), `${j2.id} diambil oleh ${mine}`);
        } catch (err) {
          alert('Gagal simpan: ' + errMsg(err));
        }
        return refresh();
      }
      const status = act.dataset.act;
      act.disabled = true;
      // Data terkini (bukan salinan lama) supaya simpanan tidak ditolak server
      const j = await freshById(act.dataset.id);
      if (!j) return refresh();
      try {
        savedToast(await applyStatus(j, status, ''), `${j.id}: ${R.statusInfo(status).label}`);
      } catch (err) {
        alert('Gagal simpan: ' + errMsg(err) + '\nCuba sekali lagi.');
        return refresh();
      }
      refresh();
      // Siap: simpan dahulu, kemudian satu tekan untuk maklumkan pelanggan
      if (status === 'siap') {
        waPrompt({
          title: `✅ ${j.id} ditanda Siap`,
          info: `Maklumkan ${esc(j.customer.name)} (${esc(j.customer.phone)}) device dah siap.`,
          phone: j.customer.phone,
          msg: statusWaMsg(j, 'siap', ''),
        });
      }
    });

    await refresh();
  }

  /* ---------------- laporan jualan ---------------- */
  let reportState = { period: 'bulan', from: '', to: '' };

  function periodRange(key, from, to) {
    const now = new Date();
    const sod = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = sod(now);
    switch (key) {
      case 'hari':
        return [today, new Date(today.getTime() + DAY), 'Hari ini'];
      case 'minggu': {
        const s = new Date(today.getTime() - ((today.getDay() + 6) % 7) * DAY); // mula Isnin
        return [s, new Date(s.getTime() + 7 * DAY), 'Minggu ini'];
      }
      case 'bulan_lepas':
        return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1), 'Bulan lepas'];
      case 'tahun':
        return [new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear() + 1, 0, 1), 'Tahun ini'];
      case 'pilih': {
        const f = from ? new Date(from + 'T00:00:00') : today;
        const t = to ? new Date(to + 'T00:00:00') : today;
        return [f, new Date(t.getTime() + DAY), 'Tempoh dipilih'];
      }
      default:
        return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1), 'Bulan ini'];
    }
  }

  function computeReport(jobs, start, end) {
    const inR = (iso) => {
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return t >= start.getTime() && t < end.getTime();
    };
    const n = (v) => (v === '' || v == null || isNaN(Number(v)) ? 0 : Number(v));
    const r = {
      received: 0, collected: 0, cancelled: 0, sales: 0, cash: 0, deposits: 0, paidAtPickup: 0,
      repairDays: [], methods: {}, brands: {}, staff: {}, pics: {}, daily: {}, rows: [],
    };
    const monthly = (end - start) / DAY > 62;
    const bucketKey = (iso) => {
      const d = new Date(iso);
      return monthly ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const addCash = (iso, amt) => {
      if (!amt) return;
      const k = bucketKey(iso);
      r.daily[k] = (r.daily[k] || 0) + amt;
    };
    const staffRow = (name) => (r.staff[name] = r.staff[name] || { received: 0, pickups: 0 });
    const picRow = (name) => (r.pics[name] = r.pics[name] || { received: 0, done: 0, sales: 0, claims: 0 });
    const byId = new Map(jobs.map((x) => [x.id, x]));
    r.claims = 0;
    r.reviews = 0;

    jobs.forEach((j) => {
      let touched = false;
      if (inR(j.createdAt)) {
        touched = true;
        r.received++;
        const dep = n(j.deposit);
        r.deposits += dep;
        addCash(j.createdAt, dep);
        if (dep) r.methods['Deposit'] = (r.methods['Deposit'] || 0) + dep;
        const b = (j.device.brand || 'Lain-lain').trim();
        r.brands[b] = (r.brands[b] || 0) + 1;
        staffRow(j.staff || '(tiada nama)').received++;
        picRow(j.pic || '(tiada PIC)').received++;
        if (j.warrantyOf) {
          r.claims++;
          const orig = byId.get(j.warrantyOf);
          picRow((orig && orig.pic) || '(tiada PIC)').claims++;
        }
      }
      if (j.pickup && inR(j.pickup.at)) {
        touched = true;
        r.collected++;
        r.sales += n(j.pickup.finalPrice);
        const paid = n(j.pickup.paid);
        r.paidAtPickup += paid;
        addCash(j.pickup.at, paid);
        if (paid) r.methods[j.pickup.method || 'Lain-lain'] = (r.methods[j.pickup.method || 'Lain-lain'] || 0) + paid;
        r.repairDays.push((new Date(j.pickup.at) - new Date(j.createdAt)) / DAY);
        staffRow(j.pickup.staff || j.staff || '(tiada nama)').pickups++;
        const pr = picRow(j.pic || '(tiada PIC)');
        pr.done++;
        pr.sales += n(j.pickup.finalPrice);
      }
      if (j.reviewAsked && inR(j.reviewAsked.at)) r.reviews++;
      if ((j.history || []).some((h) => h.status === 'batal' && inR(h.at))) {
        touched = true;
        r.cancelled++;
      }
      if (touched) r.rows.push(j);
    });
    r.cash = r.deposits + r.paidAtPickup;
    r.avgDays = r.repairDays.length ? r.repairDays.reduce((a, b) => a + b, 0) / r.repairDays.length : null;

    // Siri masa lengkap (termasuk hari tanpa kutipan)
    r.series = [];
    if (monthly) {
      for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        r.series.push({ key: bucketKey(d), label: d.toLocaleString('ms-MY', { month: 'short' }), full: d.toLocaleString('ms-MY', { month: 'long', year: 'numeric' }), value: r.daily[bucketKey(d)] || 0 });
      }
    } else {
      for (let d = new Date(start); d < end; d = new Date(d.getTime() + DAY)) {
        r.series.push({ key: bucketKey(d), label: String(d.getDate()), full: fmtDate(d.toISOString(), false), value: r.daily[bucketKey(d)] || 0 });
      }
    }

    // Baki belum dikutip: semua device masih dalam kedai (bukan ikut tempoh)
    r.outstanding = 0;
    r.inShop = 0;
    jobs.forEach((j) => {
      if (j.status === 'diambil') return;
      r.inShop++;
      if (j.estimate !== '' && j.estimate != null) r.outstanding += Math.max(0, n(j.estimate) - n(j.deposit));
    });
    return r;
  }

  function rankedBars(obj, fmt, limit = 8) {
    const rows = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return '<p class="muted small">Tiada data dalam tempoh ini.</p>';
    let shown = rows.slice(0, limit);
    if (rows.length > limit) shown.push(['Lain-lain', rows.slice(limit).reduce((a, r) => a + r[1], 0)]);
    const max = Math.max(...shown.map((r) => r[1])) || 1;
    return `<ul class="hbars">${shown
      .map(
        ([k, v]) => `<li><span class="hb-name">${esc(k)}</span><span class="hb-track"><span class="hb-bar" style="width:${Math.max(2, (v / max) * 100)}%"></span></span><span class="hb-val">${fmt(v)}</span></li>`
      )
      .join('')}</ul>`;
  }

  function columnChart(series) {
    const max = Math.max(0, ...series.map((s) => s.value));
    if (!max) return '<p class="muted small">Tiada kutipan dalam tempoh ini.</p>';
    const every = series.length > 16 ? Math.ceil(series.length / 8) : 1;
    return `<div class="colchart" role="img" aria-label="Carta kutipan; lihat jadual di bawah untuk nilai">
      <div class="cc-max small muted">${money(max)}</div>
      <div class="cc-plot">${series
        .map(
          (s, i) => `<button type="button" class="cc-col" data-tip="${esc(s.full)}: ${money(s.value)}" aria-label="${esc(s.full)}: ${money(s.value)}">
            <span class="cc-bar" style="height:${s.value ? Math.max(2, (s.value / max) * 100) : 0}%"></span>
            <span class="cc-x">${i % every === 0 ? esc(s.label) : ''}</span>
          </button>`
        )
        .join('')}</div>
      <div class="cc-tip" hidden></div>
    </div>`;
  }

  async function commissionCard(jobs, start, end) {
    const fullMonths = start.getDate() === 1 && end.getDate() === 1 && start.getHours() === 0 && end.getHours() === 0;
    if (!fullMonths)
      return `<div class="card"><h3>💰 Komisen technician</h3><p class="small muted">Komisen dikira ikut bulan. Pilih tempoh <strong>Bulan ini</strong>, <strong>Bulan lepas</strong> atau <strong>Tahun ini</strong> untuk melihat kiraan komisen.</p></div>`;
    const months = [];
    for (let d = new Date(start); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(monthKey(d));
    const infos = await Promise.all(months.map(shopTarget));
    const items = [].concat(...infos.map((x) => commissionJobs(jobs, x.month, x.hitDate)));
    const pics = Array.from(new Set(picList().concat(items.map((x) => x.job.pic))));
    const rows = pics
      .map((pic) => {
        const list = items.filter((x) => x.job.pic === pic);
        return { pic, n: list.length, sales: kpRound(list.reduce((a, x) => a + x.price, 0)), com: kpRound(list.reduce((a, x) => a + x.com, 0)) };
      })
      .sort((a, b) => b.com - a.com || b.n - a.n);
    const total = kpRound(rows.reduce((a, r) => a + r.com, 0));
    const monthLine = (x) => {
      const pct = x.target ? Math.min(100, Math.round((x.total / x.target) * 100)) : 100;
      return `<tr><td>${esc(kpMonthLabel(x.month))}</td><td class="num">${money(x.total)}</td><td>${
        !x.ok
          ? '<span class="muted">Kutipan belum aktif</span>'
          : x.hitDate
            ? `<span class="w-ok">✅ ${fmtDate(x.hitDate + 'T12:00:00', false)}</span>`
            : `<div class="target-bar sm"><span style="width:${pct}%"></span></div><span class="small muted">${pct}%</span>`
      }</td></tr>`;
    };
    return `<div class="card">
      <h3>💰 Komisen technician</h3>
      <p class="small muted">${esc(commissionRule())}.</p>
      <table class="tbl"><thead><tr><th>Bulan</th><th class="num">Kutipan kedai</th><th>Capai ${money(settings.commissionTarget)} pada</th></tr></thead><tbody>${infos
        .map(monthLine)
        .join('')}</tbody></table>
      <table class="tbl" style="margin-top:12px"><thead><tr><th>PIC</th><th class="num">Phone layak</th><th class="num">Jualan layak</th><th class="num">Komisen</th></tr></thead><tbody>${rows
        .map((r) => `<tr><td>${esc(r.pic)}</td><td class="num">${r.n}</td><td class="num">${money(r.sales)}</td><td class="num"><strong>${money(r.com)}</strong></td></tr>`)
        .join('')}</tbody><tfoot><tr><td colspan="3"><strong>Jumlah komisen</strong></td><td class="num"><strong>${money(total)}</strong></td></tr></tfoot></table>
      ${
        items.length
          ? `<details class="table-view"><summary class="small">Senarai phone yang dikira (${items.length})</summary><table class="tbl"><thead><tr><th>Tarikh bayar</th><th>No. resit</th><th>PIC</th><th class="num">Harga</th><th class="num">Komisen</th></tr></thead><tbody>${items
              .map(
                (x) =>
                  `<tr><td>${fmtDate(x.at, false)}</td><td><a href="#/job/${encodeURIComponent(x.job.id)}">${esc(x.job.id)}</a></td><td>${esc(x.job.pic)}</td><td class="num">${money(x.price)}</td><td class="num">${money(x.com)}</td></tr>`
              )
              .join('')}</tbody></table></details>`
          : ''
      }
    </div>`;
  }

  async function viewReport() {
    if (CLOUD && !DB.isOwner()) {
      app.innerHTML = '<div class="card"><h2>Laporan</h2><p>Hanya owner boleh melihat laporan jualan.</p></div>';
      return;
    }
    app.innerHTML = '<p class="muted">Memuatkan laporan…</p>';
    const jobs = await DB.allJobs({ full: true });
    if (currentView !== 'laporan') return;
    const [start, end, label] = periodRange(reportState.period, reportState.from, reportState.to);
    const r = computeReport(jobs, start, end);
    const periods = [
      ['hari', 'Hari ini'], ['minggu', 'Minggu ini'], ['bulan', 'Bulan ini'], ['bulan_lepas', 'Bulan lepas'], ['tahun', 'Tahun ini'], ['pilih', 'Pilih tarikh…'],
    ];
    const rangeText = `${fmtDate(start.toISOString(), false)} – ${fmtDate(new Date(end.getTime() - 1).toISOString(), false)}`;
    const comHtml = await commissionCard(jobs, start, end);
    if (currentView !== 'laporan') return;
    const staffRows = Object.entries(r.staff).sort((a, b) => b[1].received + b[1].pickups - (a[1].received + a[1].pickups));

    app.innerHTML = `
      <div class="report">
        <div class="toolbar">
          <select id="period">${periods.map(([k, l]) => `<option value="${k}" ${reportState.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${
            reportState.period === 'pilih'
              ? `<input type="date" id="dFrom" value="${esc(reportState.from)}"><input type="date" id="dTo" value="${esc(reportState.to)}">`
              : ''
          }
        </div>
        <p class="small muted">${esc(label)} · ${rangeText}</p>

        <div class="stats">
          <div class="stat"><span>${money(r.cash)}</span>Kutipan wang<small>deposit + bayaran semasa ambil</small></div>
          <div class="stat"><span>${money(r.sales)}</span>Jualan (device diambil)<small>${r.collected} device · harga akhir</small></div>
          <div class="stat"><span>${r.received}</span>Device diterima<small>${r.cancelled} dibatalkan</small></div>
          <div class="stat"><span>${money(r.outstanding)}</span>Anggaran baki belum dikutip<small>${r.inShop} device masih dalam kedai</small></div>
        </div>

        <div class="card">
          <h3>Kutipan ${r.series.length > 62 || (end - start) / DAY > 62 ? 'bulanan' : 'harian'}</h3>
          ${columnChart(r.series)}
          <details class="table-view"><summary class="small">Lihat jadual</summary>
            <table class="tbl"><thead><tr><th>Tarikh</th><th class="num">Kutipan</th></tr></thead><tbody>${r.series
              .filter((s) => s.value)
              .map((s) => `<tr><td>${esc(s.full)}</td><td class="num">${money(s.value)}</td></tr>`)
              .join('') || '<tr><td colspan="2" class="muted">Tiada kutipan</td></tr>'}</tbody></table>
          </details>
        </div>

        <div class="report-grid">
          <div class="card"><h3>Kutipan ikut cara bayaran</h3>${rankedBars(r.methods, money)}</div>
          <div class="card"><h3>Device diterima ikut jenama</h3>${rankedBars(r.brands, (v) => v + ' unit')}</div>
        </div>

        ${comHtml}

        <div class="card">
          <h3>Prestasi PIC repair</h3>
          ${
            Object.keys(r.pics).length
              ? `<table class="tbl"><thead><tr><th>PIC</th><th class="num">Job diterima</th><th class="num">Siap &amp; diambil</th><th class="num">Jualan</th><th class="num" title="Claim waranti ke atas kerja PIC ini">Claim waranti</th></tr></thead><tbody>${Object.entries(r.pics)
                  .sort((a, b) => b[1].sales - a[1].sales || b[1].done - a[1].done)
                  .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.received}</td><td class="num">${v.done}</td><td class="num">${money(v.sales)}</td><td class="num">${v.claims}</td></tr>`)
                  .join('')}</tbody></table>`
              : '<p class="muted small">Tiada data dalam tempoh ini.</p>'
          }
        </div>

        <div class="card">
          <h3>Prestasi staff kaunter</h3>
          ${
            staffRows.length
              ? `<table class="tbl"><thead><tr><th>Staff</th><th class="num">Device diterima</th><th class="num">Serahan direkod</th></tr></thead><tbody>${staffRows
                  .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.received}</td><td class="num">${v.pickups}</td></tr>`)
                  .join('')}</tbody></table>`
              : '<p class="muted small">Tiada data dalam tempoh ini.</p>'
          }
        </div>

        <div class="card">
          <h3>Ringkasan</h3>
          <div class="r-row"><span>Device diterima</span><strong>${r.received}</strong></div>
          <div class="r-row"><span>Device diambil pelanggan</span><strong>${r.collected}</strong></div>
          <div class="r-row"><span>Dibatalkan</span><strong>${r.cancelled}</strong></div>
          <div class="r-row"><span>🛡 Claim waranti diterima</span><strong>${r.claims}</strong></div>
          <div class="r-row"><span>⭐ Review Google diminta</span><strong>${r.reviews}</strong></div>
          <div class="r-row"><span>Purata tempoh repair (terima → ambil)</span><strong>${r.avgDays == null ? '-' : r.avgDays.toFixed(1) + ' hari'}</strong></div>
          <div class="r-row"><span>Deposit diterima</span><strong>${money(r.deposits)}</strong></div>
          <div class="r-row"><span>Bayaran semasa ambil</span><strong>${money(r.paidAtPickup)}</strong></div>
          <p class="small muted">Jualan dikira ikut tarikh device diambil (harga akhir). Kutipan wang dikira ikut tarikh wang diterima: deposit pada hari device diterima, baki pada hari device diambil.</p>
          <button class="btn" id="btnRepCsv">📊 Eksport CSV tempoh ini</button>
        </div>
      </div>`;

    $('#period').addEventListener('change', (e) => {
      reportState.period = e.target.value;
      if (reportState.period === 'pilih' && !reportState.from) {
        const t = new Date();
        reportState.to = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        reportState.from = reportState.to.slice(0, 8) + '01';
      }
      viewReport();
    });
    ['dFrom', 'dTo'].forEach((idName) => {
      const el = document.getElementById(idName);
      if (el)
        el.addEventListener('change', () => {
          reportState[idName === 'dFrom' ? 'from' : 'to'] = el.value;
          viewReport();
        });
    });

    // Tooltip carta (hover / tekan)
    const chart = $('.colchart');
    if (chart) {
      const tip = $('.cc-tip', chart);
      const show = (col) => {
        tip.textContent = col.dataset.tip;
        tip.hidden = false;
        const cr = chart.getBoundingClientRect();
        const r2 = col.getBoundingClientRect();
        const x = Math.min(Math.max(r2.left - cr.left + r2.width / 2, 60), cr.width - 60);
        tip.style.left = x + 'px';
      };
      chart.addEventListener('mouseover', (e) => e.target.closest('.cc-col') && show(e.target.closest('.cc-col')));
      chart.addEventListener('focusin', (e) => e.target.closest('.cc-col') && show(e.target.closest('.cc-col')));
      chart.addEventListener('click', (e) => e.target.closest('.cc-col') && show(e.target.closest('.cc-col')));
      chart.addEventListener('mouseleave', () => (tip.hidden = true));
    }

    $('#btnRepCsv').addEventListener('click', () => {
      const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const head = ['No Resit', 'Tarikh Terima', 'Status', 'Nama', 'Jenama', 'Model', 'Staff', 'Anggaran', 'Deposit', 'Tarikh Ambil', 'Harga Akhir', 'Dibayar Semasa Ambil', 'Cara Bayaran'];
      const lines = r.rows.map((j) =>
        [j.id, j.createdAt, R.statusInfo(j.status).label, j.customer.name, j.device.brand, j.device.model, j.staff, j.estimate, j.deposit,
          j.pickup ? j.pickup.at : '', j.pickup ? j.pickup.finalPrice : '', j.pickup ? j.pickup.paid : '', j.pickup ? j.pickup.method : '']
          .map(cell)
          .join(',')
      );
      const csv = '﻿' + [head.map(cell).join(',')].concat(lines).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `ogfix-laporan-${start.toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 1000);
    });
  }

  /* ---------------- tetapan & backup ---------------- */
  async function viewSettings() {
    const editable = canEditSettings();
    let localCount = 0;
    if (CLOUD) {
      try {
        localCount = (await LocalDB.allJobs()).length;
      } catch (e) {}
    }
    let usage = '';
    if (!CLOUD && navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      usage = `${(est.usage / 1048576).toFixed(1)} MB digunakan`;
    }
    const u = CLOUD ? DB.currentUser() : null;

    app.innerHTML = `
      ${
        CLOUD
          ? `<div class="card">
        <h2>Akaun</h2>
        <p>Log masuk sebagai <strong>${esc(u && u.email)}</strong> (${DB.isOwner() ? 'Owner' : 'Staff'})</p>
        <button class="btn" id="btnLogout">Log Keluar</button>
      </div>`
          : ''
      }

      ${
        CLOUD && DB.isOwner()
          ? `<div class="card">
        <h2>Staff</h2>
        <p class="small muted">Cara tambah staff: (1) staff buka app ini, tekan <em>"Daftar akaun"</em> guna email mereka dan <strong>klik link pengesahan</strong> yang dihantar ke email tersebut, (2) owner tambah email yang sama di bawah. Tambah email hanya selepas staff sendiri mengesahkan mereka telah mendaftar. Staff boleh terima device, kemaskini status dan rekod serahan. Hanya owner boleh padam rekod dan ubah tetapan kedai.</p>
        <ul class="staff-list" id="staffList"></ul>
        <form id="staffForm" class="inline-form">
          <input name="email" type="email" placeholder="email staff" required>
          <button class="btn primary" type="submit">Tambah</button>
        </form>
      </div>`
          : ''
      }

      <form id="setForm" class="card form">
        <h2>Tetapan Kedai</h2>
        ${editable ? '' : '<p class="small muted">Hanya owner boleh ubah tetapan kedai.</p>'}
        <fieldset ${editable ? '' : 'disabled'} class="plain">
          <div class="grid2">
            <label>Nama kedai<input name="name" value="${esc(settings.name)}"></label>
            <label>No. telefon kedai<input name="phone" value="${esc(settings.phone)}"></label>
          </div>
          <label>Alamat<textarea name="address" rows="2">${esc(settings.address)}</textarea></label>
          <div class="grid2">
            <label>Prefix no. resit<input name="prefix" value="${esc(settings.prefix)}" maxlength="6"></label>
            <label>Waranti lalai (hari)<input name="warrantyDays" type="number" min="0" value="${esc(settings.warrantyDays)}"></label>
          </div>
          <div class="grid2">
            <label>Pilihan tempoh waranti (satu baris: <code>Nama = hari</code>)<textarea name="warrantyOptions" rows="6">${esc(settings.warrantyOptions)}</textarea></label>
            <p class="small muted" style="align-self:end">Contoh: <code>2 minggu = 14</code>, <code>3 bulan = 90</code>. Staff pilih tempoh ini semasa serahan. Pilihan "Lain-lain" sentiasa ada untuk taip bilangan hari sendiri.</p>
          </div>
          <div class="grid2">
            <label>Peringatan "belum diambil" selepas (hari)<input name="remindDays" type="number" min="1" value="${esc(settings.remindDays)}"></label>
            <label>Device dianggap terbiar selepas (hari)<input name="abandonDays" type="number" min="1" value="${esc(settings.abandonDays)}"></label>
          </div>
          <div class="grid2">
            <label>Amaran "job lambat" bila status tak bertukar (hari)<input name="lateDays" type="number" min="1" value="${esc(settings.lateDays || 2)}"></label>
            <p class="small muted" style="align-self:end">Untuk status Diterima, Diperiksa, Menunggu part dan Dalam pembaikan.</p>
          </div>
          <div class="grid2">
            <label>Butang masalah pantas (satu baris satu)<textarea name="quickProblems" rows="6">${esc(quickList().join('\n'))}</textarea></label>
            <label>Senarai ujian device semasa terima (satu baris satu)<textarea name="testItems" rows="6">${esc(testList().join('\n'))}</textarea></label>
          </div>
          <div class="grid2">
            <label>PIC repair / technician (satu nama satu baris)<textarea name="pics" rows="5">${esc((settings.pics || []).join('\n'))}</textarea></label>
            <label>Slogan (jalur atas)<input name="slogan" value="${esc(settings.slogan)}"></label>
          </div>
          <div class="grid2">
            <label>💰 Sasaran kutipan kedai sebulan (RM)<input name="commissionTarget" type="number" min="0" step="1" value="${esc(settings.commissionTarget)}"></label>
            <label>Kadar komisen setiap phone (%)<input name="commissionRate" type="number" min="0" max="100" step="0.1" value="${esc(settings.commissionRate)}"></label>
            <p class="small muted" style="margin-top:-4px">Bila kutipan kedai bulan itu (Jumlah di halaman Kutipan) capai sasaran, setiap phone yang dibayar pada hari itu dan selepasnya: PIC dapat kadar ini daripada harga akhir.</p>
            <label class="check"><input type="checkbox" name="showTargetToTech" ${settings.showTargetToTech !== false ? 'checked' : ''}><span>Tunjuk progres sasaran kepada technician (Kerja saya)</span></label>
          </div>
          <div class="grid2">
            <label>👋 Sapaan mesej WhatsApp<input name="greeting" value="${esc(settings.greeting)}" placeholder="Assalamualaikum / Salam Sejahtera"></label>
          </div>
          <label>✅ Templat mesej Siap (dihantar bila status ditukar ke Siap)
            <textarea name="siapMsg" rows="11">${esc(settings.siapMsg)}</textarea>
          </label>
          <p class="small muted" style="margin-top:-6px">Boleh guna: <code>{salam}</code> <code>{nama}</code> <code>{device}</code> <code>{resit}</code> <code>{kod}</code> <code>{harga}</code> <code>{link}</code> <code>{kedai}</code> <code>{nota}</code>. Baris yang kosong (cth tiada baki bayaran) dibuang secara automatik.
            <button type="button" class="linkbtn" id="siapReset">Guna semula ayat asal</button></p>
          <label>🛡 Templat mesej Kad Waranti (resit waranti, dihantar selepas serahan)
            <textarea name="kadMsg" rows="14">${esc(settings.kadMsg)}</textarea>
          </label>
          <p class="small muted" style="margin-top:-6px">Boleh guna: <code>{salam}</code> <code>{nama}</code> <code>{device}</code> <code>{resit}</code> <code>{kerja}</code> <code>{tempoh}</code> <code>{tamat}</code> <code>{link}</code> <code>{kedai}</code>. <code>{link}</code> wajib ada (link Kad Waranti + QR). Baris yang kosong dibuang secara automatik.
            <button type="button" class="linkbtn" id="kadReset">Guna semula ayat asal</button></p>
          <div class="grid2">
            <label>⭐ Link Google Review<input name="reviewLink" type="url" value="${esc(settings.reviewLink)}" placeholder="https://g.page/r/…/review"></label>
            <label>Mesej minta review ({kedai}, {nama}, {link})<textarea name="reviewMsg" rows="4">${esc(settings.reviewMsg)}</textarea></label>
          </div>
          <label>⚠️ Kotak amaran pada resit & kad waranti (baris pertama = tajuk besar)
            <textarea name="warnMsg" rows="3">${esc(settings.warnMsg == null ? DEFAULT_SETTINGS.warnMsg : settings.warnMsg)}</textarea>
          </label>
          <p class="small muted" style="margin-top:-6px">Kosongkan jika tak mahu kotak amaran.
            <button type="button" class="linkbtn" id="warnReset">Guna semula ayat asal</button></p>
          <label>Terma & syarat (satu baris = satu syarat)<textarea name="terms" rows="8">${esc(settings.terms)}</textarea></label>
          <div class="actions"><button class="btn primary" type="submit">Simpan Tetapan</button></div>
        </fieldset>
      </form>

      ${
        CLOUD && localCount && DB.isOwner()
          ? `<div class="card">
        <h2>Pindah Data Lama ke Cloud</h2>
        <p>Peranti ini ada <strong>${localCount}</strong> rekod yang disimpan sebelum sistem cloud diaktifkan. Pindahkan ke cloud supaya semua staff boleh lihat. Rekod yang sudah ada di cloud akan dilangkau.</p>
        <button class="btn primary" id="btnMigrate">⬆ Pindah ${localCount} rekod ke cloud</button>
      </div>`
          : ''
      }

      <div class="card">
        <h2>Backup Data</h2>
        <p class="small muted">Versi app: ${APP_VERSION}</p>
        <p>${
          CLOUD
            ? 'Data disimpan dalam cloud (Firebase) secara automatik dan boleh diakses dari semua peranti staff. Backup di bawah adalah salinan tambahan (pilihan).'
            : `Semua rekod disimpan dalam browser peranti ini${usage ? ' (' + usage + ')' : ''}. <strong>Buat backup secara berkala</strong> dan simpan fail di Google Drive / WhatsApp sendiri.`
        }</p>
        <div class="btn-row">
          <button class="btn primary" id="btnExport">⬇ Muat turun backup</button>
          ${editable ? '<label class="btn">⬆ Pulihkan dari backup<input type="file" id="importFile" accept="application/json,.json" hidden></label>' : ''}
          <button class="btn" id="btnCsv">📊 Eksport CSV (Excel)</button>
        </div>
      </div>`;

    if (CLOUD) $('#btnLogout').addEventListener('click', () => DB.signOut());

    if ($('#staffForm')) {
      const drawStaff = () => {
        const list = DB.getStaff();
        $('#staffList').innerHTML = list.length
          ? list.map((e) => `<li><span>${esc(e)}</span><button class="btn small danger" data-email="${esc(e)}">Buang</button></li>`).join('')
          : '<li class="muted small">Belum ada staff ditambah.</li>';
      };
      drawStaff();
      $('#staffList').addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-email]');
        if (!b || !confirm(`Buang akses ${b.dataset.email}?`)) return;
        try {
          await DB.saveStaff(DB.getStaff().filter((x) => x !== b.dataset.email));
          drawStaff();
          toast('Akses staff dibuang');
        } catch (err) {
          alert(errMsg(err));
        }
      });
      $('#staffForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = e.target.email.value.trim().toLowerCase();
        if (!email) return;
        try {
          await DB.saveStaff(DB.getStaff().concat([email]));
          e.target.reset();
          drawStaff();
          toast('Staff ditambah');
        } catch (err) {
          alert(errMsg(err));
        }
      });
    }

    if ($('#warnReset'))
      $('#warnReset').addEventListener('click', () => {
        $('#setForm [name=warnMsg]').value = DEFAULT_SETTINGS.warnMsg;
        toast('Ayat asal dimasukkan – tekan Simpan Tetapan');
      });

    if ($('#kadReset'))
      $('#kadReset').addEventListener('click', () => {
        $('#setForm [name=kadMsg]').value = DEFAULT_SETTINGS.kadMsg;
        toast('Ayat asal dimasukkan – tekan Simpan Tetapan');
      });

    if ($('#siapReset'))
      $('#siapReset').addEventListener('click', () => {
        $('#setForm [name=siapMsg]').value = DEFAULT_SETTINGS.siapMsg;
        toast('Ayat asal dimasukkan – tekan Simpan Tetapan');
      });

    $('#setForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!editable) return;
      const fd = new FormData(e.target);
      const next = {
        name: fd.get('name').trim() || 'OGFIX',
        phone: fd.get('phone').trim(),
        address: fd.get('address').trim(),
        prefix: (fd.get('prefix').trim() || 'OGF').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OGF',
        warrantyDays: num(fd.get('warrantyDays')),
        warrantyOptions: fd.get('warrantyOptions').trim() || DEFAULT_SETTINGS.warrantyOptions,
        remindDays: num(fd.get('remindDays')) || 3,
        abandonDays: num(fd.get('abandonDays')) || 30,
        lateDays: num(fd.get('lateDays')) || 2,
        quickProblems: fd.get('quickProblems').trim(),
        testItems: fd.get('testItems').trim() || DEFAULT_SETTINGS.testItems,
        terms: fd.get('terms').trim(),
        warnMsg: fd.get('warnMsg').trim(),
        pics: fd.get('pics').split('\n').map((x) => x.trim()).filter(Boolean),
        slogan: fd.get('slogan').trim(),
        reviewLink: fd.get('reviewLink').trim(),
        greeting: fd.get('greeting').trim() || DEFAULT_SETTINGS.greeting,
        siapMsg: fd.get('siapMsg').trim() || DEFAULT_SETTINGS.siapMsg,
        kadMsg: fd.get('kadMsg').trim() || DEFAULT_SETTINGS.kadMsg,
        reviewMsg: fd.get('reviewMsg').trim() || DEFAULT_SETTINGS.reviewMsg,
        commissionTarget: num(fd.get('commissionTarget')) === '' ? 0 : num(fd.get('commissionTarget')),
        commissionRate: num(fd.get('commissionRate')) === '' ? 0 : num(fd.get('commissionRate')),
        showTargetToTech: !!fd.get('showTargetToTech'),
      };
      try {
        await DB.saveSettings(next);
      } catch (err) {
        alert('Gagal simpan: ' + errMsg(err));
        return;
      }
      settings = next;
      applyShopName();
      toast('Tetapan disimpan');
    });

    if ($('#btnMigrate')) {
      $('#btnMigrate').addEventListener('click', async (e) => {
        const btn = e.target;
        btn.disabled = true;
        const local = await LocalDB.allJobs();
        let done = 0;
        let skipped = 0;
        for (const j of local) {
          btn.textContent = `Memindah… ${done + skipped}/${local.length}`;
          try {
            if (await DB.getJob(j.id)) {
              skipped++;
              continue;
            }
            const photos = j.photos || [];
            const copy = Object.assign({}, j);
            delete copy.photos;
            addLog(copy, 'pindah');
            await saveJob(copy, photos);
            done++;
          } catch (err) {
            alert(`Gagal pindah ${j.id}: ${errMsg(err)}`);
            break;
          }
        }
        btn.textContent = `Selesai: ${done} dipindah, ${skipped} dilangkau`;
        toast('Data lama dipindah ke cloud');
      });
    }

    const download = (name, content, type) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 1000);
    };
    const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

    $('#btnExport').addEventListener('click', async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = 'Menyediakan…';
      try {
        const all = await DB.allJobs({ full: true });
        const jobs = [];
        for (const j of all) jobs.push(Object.assign({}, j, { photos: await DB.getPhotos(j) }));
        download(
          `ogfix-backup-${stamp()}.json`,
          JSON.stringify({ app: 'ogfix-terima-device', version: 1, exportedAt: new Date().toISOString(), settings, jobs }),
          'application/json'
        );
        localStorageSet('lastBackup', new Date().toISOString());
        toast('Backup dimuat turun');
      } catch (err) {
        alert('Gagal backup: ' + errMsg(err));
      } finally {
        btn.disabled = false;
        btn.textContent = '⬇ Muat turun backup';
      }
    });

    $('#btnCsv').addEventListener('click', async () => {
      const all = await DB.allJobs({ full: true });
      const cols = [
        ['No Resit', (j) => j.id],
        ['Tarikh Terima', (j) => j.createdAt],
        ['Status', (j) => R.statusInfo(j.status).label],
        ['Nama', (j) => j.customer.name],
        ['Telefon', (j) => j.customer.phone],
        ['Jenama', (j) => j.device.brand],
        ['Model', (j) => j.device.model],
        ['Masalah', (j) => j.problem],
        ['Anggaran', (j) => j.estimate],
        ['Deposit', (j) => j.deposit],
        ['Harga Akhir', (j) => (j.pickup ? j.pickup.finalPrice : '')],
        ['Tarikh Ambil', (j) => (j.pickup ? j.pickup.at : '')],
        ['Staff', (j) => j.staff],
      ];
      const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const csv =
        '﻿' +
        [cols.map((c) => cell(c[0])).join(',')]
          .concat(all.map((j) => cols.map((c) => cell(c[1](j))).join(',')))
          .join('\r\n');
      download(`ogfix-rekod-${stamp()}.csv`, csv, 'text/csv');
    });

    if ($('#importFile')) {
      $('#importFile').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!data || !Array.isArray(data.jobs)) throw new Error('Fail bukan backup yang sah');
          if (
            !confirm(
              `Pulihkan ${data.jobs.length} rekod dari backup?\nRekod dengan no. resit yang sama akan ditulis semula. Rekod lain dikekalkan.`
            )
          )
            return;
          for (const j of data.jobs) {
            if (!j || !j.id) continue;
            const photos = j.photos || [];
            const copy = Object.assign({}, j);
            delete copy.photos;
            addLog(copy, 'pulih');
            await saveJob(copy, photos);
          }
          if (data.settings && confirm('Pulihkan juga tetapan kedai dari backup?')) {
            settings = Object.assign({}, settings, data.settings);
            await DB.saveSettings(settings);
            applyShopName();
          }
          toast('Backup dipulihkan');
          route();
        } catch (err) {
          alert('Gagal pulihkan: ' + errMsg(err));
        } finally {
          e.target.value = '';
        }
      });
    }
  }

  function localStorageGet(k) {
    try {
      return localStorage.getItem('ogfix.' + k) || '';
    } catch (e) {
      return '';
    }
  }
  function localStorageSet(k, v) {
    try {
      localStorage.setItem('ogfix.' + k, v);
    } catch (e) {}
  }

  function applyShopName() {
    $$('.shop-name').forEach((el) => (el.textContent = settings.name));
    const bs = $('#bandShop');
    if (bs) bs.textContent = `${settings.name} / Repair desk`;
    const sl = $('#bandSlogan');
    if (sl) sl.textContent = settings.slogan || '';
    if (MODE === 'waranti') {
      if (bs) bs.textContent = `${settings.name} / Waranti`;
      document.title = settings.name + ' – Waranti';
    } else document.title = settings.name + ' – Terima Device';
  }

  async function loadSettings() {
    const s = await DB.getSettings();
    settings = Object.assign({}, DEFAULT_SETTINGS, s || {});
    if (!s && canEditSettings()) {
      try {
        await DB.saveSettings(settings);
      } catch (e) {}
    }
    applyShopName();
  }

  /* ---------------- start ---------------- */
  /* ---------- semakan versi: pastikan semua telefon guna versi terbaru ----------
     Bila kemaskini app: naikkan APP_VERSION, version.json dan ?v= dalam index.html/resit.html */
  const APP_VERSION = '41';

  async function latestVersion() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return null;
      return String((await r.json()).v);
    } catch (e) {
      return null;
    }
  }

  function reloadToVersion(v) {
    const u = new URL(location.href);
    u.searchParams.set('v', v); // URL baru = elak halaman lama dari cache browser
    location.replace(u.toString());
  }

  async function checkUpdate(onStart) {
    const v = await latestVersion();
    if (!v || v === APP_VERSION) return false;
    let tried = '';
    try {
      tried = sessionStorage.getItem('ogfix.reloadFor') || '';
      sessionStorage.setItem('ogfix.reloadFor', v);
    } catch (e) {}
    if (onStart && tried === v) return false; // elak muat semula berulang
    if (onStart || ['list', 'job'].includes(currentView)) {
      reloadToVersion(v);
      return true;
    }
    if (!$('#updateBar')) {
      const bar = document.createElement('div');
      bar.id = 'updateBar';
      bar.innerHTML = 'Versi baru app tersedia. <button class="btn small">Kemaskini</button>';
      bar.querySelector('button').addEventListener('click', () => reloadToVersion(v));
      document.body.appendChild(bar);
    }
    return true;
  }

  async function init() {
    if (await checkUpdate(true)) return;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkUpdate(false);
    });
    window.addEventListener('hashchange', route);
    try {
      await DB.init(window.FIREBASE_CONFIG);
    } catch (err) {
      app.innerHTML = `<div class="card login"><h2>Tidak dapat dimuatkan</h2><p>${esc(errMsg(err))}</p>
        <button class="btn primary" onclick="location.reload()">Cuba Lagi</button></div>`;
      return;
    }
    if (!CLOUD) {
      document.body.classList.add('is-owner');
      await loadSettings();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      ready = true;
      setLoggedIn(true);
      return route();
    }
    DB.onChange(() => {
      if (ready && ['list', 'saya'].includes(currentView) && listRefresh) listRefresh();
    });
    if (MODE === 'main') DB.onNewJob((job) => ready && showNewJob(job));
    // Buka semula app selepas lama di belakang / internet kembali: ambil data terkini
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (ready && hiddenAt && Date.now() - hiddenAt > 30000) syncNow(true);
    });
    window.addEventListener('online', () => ready && syncNow(true));
    // Simpanan yang ditolak server SELEPAS app papar "akan sync": beritahu staff
    DB.onWriteError((err, label) => {
      alert(`⚠️ Perubahan ${label ? 'pada ' + label + ' ' : ''}BELUM tersimpan ke server.\n\n${errMsg(err)}\n\nPaparan dah dikembalikan kepada data sebenar. ${err && err.code === 'ogfix/sudah-diambil' ? 'Tak perlu rekod sekali lagi.' : 'Buka semula rekod itu dan buat sekali lagi.'}`);
      if (ready) route();
    });
    DB.onAuth((u) => enterSession(u));
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  init();
})();
