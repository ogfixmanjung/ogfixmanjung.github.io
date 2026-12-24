/* Fungsi dikongsi: format, status, paparan resit, encode link customer. */
(function () {
  const STATUS = [
    { key: 'diterima', label: 'Diterima', color: '#2563eb' },
    { key: 'diperiksa', label: 'Sedang Diperiksa', color: '#7c3aed' },
    { key: 'menunggu_part', label: 'Menunggu Part', color: '#d97706' },
    { key: 'dibaiki', label: 'Dalam Pembaikan', color: '#0891b2' },
    { key: 'siap', label: 'Siap – Sedia Diambil', color: '#16a34a' },
    { key: 'diambil', label: 'Telah Diambil', color: '#475569' },
    { key: 'batal', label: 'Dibatalkan / Tak Dapat Dibaiki', color: '#dc2626' },
  ];

  const DEFAULT_TERMS = [
    'Kedai tidak bertanggungjawab atas kehilangan data. Sila backup data anda sebelum menghantar device.',
    'Anggaran harga mungkin berubah selepas pemeriksaan. Pelanggan akan dimaklumkan sebelum kerja diteruskan.',
    'Deposit yang telah dibayar tidak akan dikembalikan jika pelanggan membatalkan pembaikan selepas part ditempah.',
    'Device yang tidak dituntut dalam tempoh 30 hari selepas dimaklumkan siap bukan lagi tanggungjawab kedai.',
    'Waranti hanya untuk part yang ditukar sahaja dan terbatal jika device terjatuh, terkena air atau dibuka oleh pihak lain.',
    'Sila tunjukkan resit digital ini semasa mengambil device.',
  ].join('\n');

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function statusInfo(key) {
    return STATUS.find((s) => s.key === key) || { key, label: key, color: '#475569' };
  }

  /* Warna lut sinar tanpa color-mix() (supaya boleh dijana sebagai gambar/PDF) */
  function tint(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function badge(key) {
    const s = statusInfo(key);
    return `<span class="badge" style="color:${s.color};background:${tint(s.color, 0.1)};border-color:${tint(s.color, 0.35)}">${esc(s.label)}</span>`;
  }

  function money(n) {
    if (n === '' || n == null || isNaN(Number(n))) return '-';
    return 'RM ' + Number(n).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtDate(iso, withTime = true) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d)) return esc(iso);
    const opts = { day: '2-digit', month: 'short', year: 'numeric' };
    if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleString('ms-MY', opts);
  }

  function maskPhone(p) {
    if (String(p || '').includes('*')) return p; // sudah di-mask
    const d = String(p || '').replace(/\D/g, '');
    if (d.length < 7) return p || '';
    return d.slice(0, 3) + '-' + '*'.repeat(d.length - 7) + d.slice(-4);
  }

  /* No. telefon untuk link WhatsApp (format antarabangsa tanpa +).
     012-3456789 -> 60123456789 · +60 012-345 6789 -> 60123456789 · 0060... -> 60... */
  function waPhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('600')) d = '60' + d.slice(3);
    else if (d.startsWith('0')) d = '6' + d;
    else if (d.startsWith('1')) d = '60' + d;
    return d;
  }

  function waUrl(phone, text) {
    return `https://api.whatsapp.com/send?phone=${waPhone(phone)}&text=${encodeURIComponent(text || '')}`;
  }

  function addDays(iso, days) {
    const d = new Date(iso);
    d.setDate(d.getDate() + Number(days));
    return d.toISOString();
  }

  /* Pattern disimpan sebagai "P:1-2-3-6-9" (titik 1-9, kiri ke kanan, atas ke bawah) */
  function isPattern(code) {
    return /^P:\d(-\d)*$/.test(String(code || ''));
  }

  function patternSeq(code) {
    return isPattern(code) ? String(code).slice(2).split('-').map(Number) : [];
  }

  function patternSvg(code, size = 96) {
    const seq = patternSeq(code);
    const xy = (n) => [((n - 1) % 3) * 40 + 20, Math.floor((n - 1) / 3) * 40 + 20];
    const dots = [1, 2, 3, 4, 5, 6, 7, 8, 9]
      .map((n) => {
        const [x, y] = xy(n);
        const k = seq.indexOf(n);
        const fill = k === 0 ? '#16a34a' : k > 0 ? '#0f172a' : '#cbd5e1';
        return `<circle cx="${x}" cy="${y}" r="${k === 0 ? 7 : 5}" fill="${fill}"/>`;
      })
      .join('');
    const line = seq.length > 1 ? `<polyline points="${seq.map((n) => xy(n).join(',')).join(' ')}" fill="none" stroke="#f97316" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` : '';
    const last = seq.length > 1 ? xy(seq[seq.length - 1]) : null;
    const end = last ? `<circle cx="${last[0]}" cy="${last[1]}" r="9" fill="none" stroke="#f97316" stroke-width="2"/>` : '';
    return `<svg class="pattern-mini" viewBox="0 0 120 120" width="${size}" height="${size}" role="img" aria-label="Pattern ${seq.join(' ke ')}">${line}${dots}${end}</svg>`;
  }

  function passcodeHtml(code) {
    if (!code) return '';
    if (!isPattern(code)) return esc(code);
    return `<span class="pc-pattern">${patternSvg(code)}<span class="small">Pattern: ${patternSeq(code).join(' → ')}<br><span class="muted"><span style="color:#16a34a">●</span> mula · <span style="color:#f97316">○</span> tamat</span></span></span>`;
  }

  function row(label, value) {
    if (value === '' || value == null || value === '-') return '';
    return `<div class="r-row"><span>${esc(label)}</span><strong>${value}</strong></div>`;
  }

  function list(items) {
    if (!items || !items.length) return '<p class="muted">Tiada</p>';
    return '<ul class="chips">' + items.map((i) => `<li>${esc(i)}</li>`).join('') + '</ul>';
  }

  /* opts.isPublic = paparan untuk customer (tiada passcode/gambar/tandatangan) */
  /* Ujian device semasa diterima (job.test = { items, bad, dead }) */
  function testSection(t) {
    if (!t || !t.items) return '';
    if (t.dead)
      return `<section><h3>Ujian Device Semasa Diterima</h3><p class="r-test-dead">📴 Device mati / tidak dapat diuji semasa diterima.</p></section>`;
    const bad = t.bad || [];
    const good = t.items.filter((x) => !bad.includes(x));
    return `<section><h3>Ujian Device Semasa Diterima</h3>
        ${bad.length ? `<p class="r-test-bad">❌ <strong>Tidak berfungsi:</strong> ${esc(bad.join(', '))}</p>` : ''}
        ${good.length ? `<p class="r-test-ok">✅ <strong>Berfungsi:</strong> ${esc(good.join(', '))}</p>` : ''}
      </section>`;
  }

  /* Kotak amaran untuk pelanggan (resit & kad). Baris pertama = tajuk besar, selebihnya kecil.
     shop.warnMsg kosong = tiada kotak; tiada medan (resit lama) = ayat lalai. */
  const DEFAULT_WARN =
    '⚠️ JANGAN BAGI JATUH, PECAH, CALAR DAN MASUK AIR\nWaranti terbatal jika device terjatuh, pecah, calar atau masuk air.';
  function warnHtml(shop) {
    const raw = shop && shop.warnMsg != null ? String(shop.warnMsg) : DEFAULT_WARN;
    const lines = raw.split('\n').map((t) => t.trim()).filter(Boolean);
    if (!lines.length) return '';
    return `<div class="warn-box"><div class="warn-big">${esc(lines[0])}</div>${lines
      .slice(1)
      .map((t) => `<div class="warn-small">${esc(t)}</div>`)
      .join('')}</div>`;
  }

  function renderReceipt(job, shop, opts = {}) {
    const isPublic = !!opts.isPublic;
    shop = shop || {};
    const c = job.customer || {};
    const d = job.device || {};
    const pk = job.pickup;
    const balance =
      job.estimate !== '' && job.estimate != null
        ? Number(job.estimate || 0) - Number(job.deposit || 0)
        : '';

    const terms = String(shop.terms || '')
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean);

    const history = (job.history || [])
      .slice()
      .reverse()
      .map(
        (h) => `<li>
          <div class="tl-dot" style="background:${statusInfo(h.status).color};box-shadow:0 0 0 3px ${tint(statusInfo(h.status).color, 0.2)}"></div>
          <div><strong>${esc(statusInfo(h.status).label)}</strong>
          <div class="muted small">${fmtDate(h.at)}</div>
          ${h.note ? `<div class="small">${esc(h.note)}</div>` : ''}</div>
        </li>`
      )
      .join('');

    const photos =
      !isPublic && job.photos && job.photos.length
        ? `<section><h3>Gambar Device</h3><div class="photos">${job.photos
            .map((p, i) => `<a href="#" class="ph-open" data-i="${i}" title="Tekan untuk lihat besar"><img src="${p}" alt="Gambar ${i + 1}"></a>`)
            .join('')}</div></section>`
        : '';

    let signIn = '';
    if (job.signIn && !isPublic) {
      signIn = `<div class="sig"><img src="${job.signIn}" alt="Tandatangan pelanggan"><div class="small muted">Tandatangan pelanggan semasa hantar</div></div>`;
    } else if (job.signed || job.signIn) {
      signIn = `<p class="small">✔ Pelanggan telah bersetuju dengan terma dan menandatangani secara digital pada ${fmtDate(job.createdAt)}.</p>`;
    }

    // Repair terus (kerja siap masa customer tunggu): kerja + bayaran + waranti sahaja
    function walkInBody(job, pk) {
      pk = pk || {};
      const until = pk.warrantyEnd ? fmtDate(pk.warrantyEnd, false) : pk.warrantyDays ? fmtDate(addDays(pk.at, pk.warrantyDays), false) : '';
      return `<section><h3>Kerja Dibuat</h3><p>${esc(pk.note || job.problem) || '-'}</p>
        ${row('Jenis', 'Repair terus (siap semasa pelanggan tunggu)')}
        ${row('Dibuat oleh', esc(job.staff))}
        ${!isPublic ? row('PIC repair', esc(job.pic)) : ''}
      </section>
      <section><h3>Bayaran & Waranti</h3>
        ${row('Harga', money(pk.finalPrice))}
        ${row('Dibayar', money(pk.paid))}
        ${row('Cara bayaran', esc(pk.method))}
        ${pk.warrantyDays ? row('Waranti', `${esc(pk.warrantyLabel || pk.warrantyDays + ' hari')} (sehingga ${until})`) : row('Waranti', 'Tiada waranti')}
      </section>`;
    }

    let pickup = '';
    if (pk) {
      const warrantyUntil = pk.warrantyEnd ? fmtDate(pk.warrantyEnd, false) : pk.warrantyDays ? fmtDate(addDays(pk.at, pk.warrantyDays), false) : '';
      pickup = `<section><h3>Penyerahan Semula</h3>
        ${row('Tarikh diambil', fmtDate(pk.at))}
        ${row('Diambil oleh', esc(pk.by || c.name))}
        ${row('Harga akhir', money(pk.finalPrice))}
        ${row('Deposit', money(job.deposit))}
        ${row('Dibayar semasa ambil', money(pk.paid))}
        ${row('Cara bayaran', esc(pk.method))}
        ${pk.warrantyDays ? row('Waranti', `${esc(pk.warrantyLabel || pk.warrantyDays + ' hari')} (sehingga ${warrantyUntil})`) : row('Waranti', 'Tiada waranti')}
        ${pk.note ? row('Nota', esc(pk.note)) : ''}
        ${!isPublic && pk.verified ? row('Pengesahan', esc(pk.verified)) : ''}
        ${
          pk.signOut && !isPublic
            ? `<div class="sig"><img src="${pk.signOut}" alt="Tandatangan ambil"><div class="small muted">Tandatangan semasa ambil</div></div>`
            : pk.signOut || pk.signed
            ? '<p class="small">✔ Ditandatangan secara digital semasa mengambil device.</p>'
            : ''
        }
      </section>`;
    }

    return `<article class="receipt">
      <header class="r-head">
        ${window.OGFIX_LOGO ? OGFIX_LOGO('r-logo') : `<div class="r-shop">${esc(shop.name || 'OGFIX')}</div>`}
        ${shop.address ? `<div class="small">${esc(shop.address)}</div>` : ''}
        ${shop.phone ? `<div class="small">Tel: ${esc(shop.phone)}</div>` : ''}
        <div class="r-title">${job.walkIn ? 'RESIT REPAIR' : 'RESIT PENERIMAAN DEVICE'}</div>
        <div class="r-no">${esc(job.id)}</div>
        <div class="small muted">${job.walkIn ? 'Tarikh' : 'Diterima'}: ${fmtDate(job.createdAt)}</div>
        <div class="r-status">${badge(job.status)}</div>
        ${job.warrantyOf ? `<div class="r-warranty">🛡 Claim waranti · resit asal ${esc(job.warrantyOf)}</div>` : ''}
        ${
          job.pickupCode && job.status !== 'diambil'
            ? `<div class="r-code"><div class="r-code-label">KOD AMBIL</div><div class="r-code-num">${esc(job.pickupCode)}</div><div class="small">${
                isPublic ? 'Sebut / tunjuk kod ini semasa mengambil device' : 'Tulis kod ini pada sticker / kertas di device'
              }</div></div>`
            : ''
        }
      </header>
      ${warnHtml(shop)}

      <section><h3>Pelanggan</h3>
        ${row('Nama', esc(c.name))}
        ${row('No. Telefon', esc(isPublic ? maskPhone(c.phone) : c.phone))}
      </section>

      <section><h3>Device</h3>
        ${row('Jenama / Model', esc([d.brand, d.model].filter(Boolean).join(' ')))}
        ${row('Warna', esc(d.color))}
        ${!isPublic ? row(isPattern(d.passcode) ? 'Pattern' : 'Passcode / PIN', passcodeHtml(d.passcode)) : ''}
      </section>

      ${job.walkIn ? walkInBody(job, pk) : `<section><h3>Aksesori Diterima</h3>${list(
        (job.accessories || []).concat(job.accessoriesOther ? [job.accessoriesOther] : [])
      )}</section>

      <section><h3>Keadaan Fizikal</h3>${list(job.condition)}
        ${job.conditionNote ? `<p class="small">${esc(job.conditionNote)}</p>` : ''}
      </section>
${testSection(job.test)}

      <section><h3>Masalah Dilaporkan</h3><p>${esc(job.problem) || '-'}</p>
        ${job.intakeWarranty ? `<div class="r-row"><span>Status waranti semasa diterima</span><strong>${esc({ tidak: 'Tiada waranti', kedai: 'Waranti kedai', pengeluar: 'Waranti pengeluar / lain' }[job.intakeWarranty] || '')}</strong></div>` : ''}
      </section>

      <section><h3>Kos & Tempoh</h3>
        ${row('Anggaran harga', money(job.estimate))}
        ${row('Deposit dibayar', money(job.deposit))}
        ${balance !== '' ? row('Anggaran baki', money(balance)) : ''}
        ${row('Anggaran siap', job.eta ? fmtDate(job.eta, false) : '')}
        ${row('Diterima oleh', esc(job.staff))}
        ${!isPublic ? row('PIC repair', esc(job.pic)) : ''}
      </section>

      ${job.notes ? `<section><h3>Nota</h3><p>${esc(job.notes)}</p></section>` : ''}
      ${photos}

      <section><h3>Status Pembaikan</h3><ul class="timeline">${history}</ul></section>

      ${pickup}

      <section><h3>Pengesahan</h3>${signIn || '<p class="muted small">Tiada tandatangan</p>'}</section>`}

      ${
        terms.length
          ? `<section class="terms"><h3>Terma & Syarat</h3><ol>${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>`
          : ''
      }
    </article>`;
  }

  /* ---- Link untuk customer: data resit diencode dalam URL (tiada server) ---- */
  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlDecode(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function publicPayload(job, shop) {
    const pk = job.pickup
      ? {
          at: job.pickup.at,
          by: job.pickup.by,
          finalPrice: job.pickup.finalPrice,
          paid: job.pickup.paid,
          method: job.pickup.method,
          warrantyDays: job.pickup.warrantyDays,
          warrantyEnd: job.pickup.warrantyEnd || null,
          warrantyLabel: job.pickup.warrantyLabel || '',
          note: job.pickup.note,
          signed: !!job.pickup.signOut,
        }
      : null;
    return {
      v: 1,
      job: {
        id: job.id,
        createdAt: job.createdAt,
        status: job.status,
        customer: { name: job.customer.name, phone: maskPhone(job.customer.phone) },
        device: {
          brand: job.device.brand,
          model: job.device.model,
          color: job.device.color,
        },
        accessories: job.accessories,
        accessoriesOther: job.accessoriesOther,
        condition: job.condition,
        conditionNote: job.conditionNote,
        test: job.test || null,
        problem: job.problem,
        estimate: job.estimate,
        deposit: job.deposit,
        eta: job.eta,
        pickupCode: job.status !== 'diambil' ? job.pickupCode || '' : '',
        staff: job.staff,
        history: (job.history || []).map((h) => ({ status: h.status, at: h.at, note: h.note || '' })),
        signed: !!job.signIn,
        warrantyOf: job.warrantyOf || '',
        intakeWarranty: job.intakeWarranty || '',
        walkIn: !!job.walkIn,
        pickup: pk,
      },
      shop: { name: shop.name, address: shop.address, phone: shop.phone, terms: shop.terms, warnMsg: shop.warnMsg == null ? DEFAULT_WARN : shop.warnMsg },
    };
  }

  /* Link resit untuk pelanggan.
     - Mod cloud: link pendek ?id=<token>, data resit diambil dari cloud (status sentiasa terkini)
     - Mod tempatan: data resit dimasukkan dalam link (#r=...) */
  function customerLink(job, shop) {
    const base = new URL('resit.html', location.href);
    if (job.receiptToken) {
      base.search = 'id=' + job.receiptToken;
      return base.toString();
    }
    base.hash = 'r=' + b64urlEncode(JSON.stringify(publicPayload(job, shop)));
    return base.toString();
  }

  /* Link Kad Waranti untuk pelanggan (kad.html). Sama seperti resit:
     mod cloud guna ?id=<token>, mod tempatan data dalam link (#r=...). */
  function kadLink(job, shop) {
    const base = new URL('kad.html', location.href);
    if (job.receiptToken) {
      base.search = 'id=' + job.receiptToken;
      return base.toString();
    }
    base.hash = 'r=' + b64urlEncode(JSON.stringify(publicPayload(job, shop)));
    return base.toString();
  }

  /* Status waranti job yang telah diambil.
     Pulang { state: 'aktif' | 'tamat' | 'tiada' | 'belum', end, daysLeft, daysAgo, label } */
  function warrantyInfo(job) {
    const pk = job && job.pickup;
    if (!pk || job.status !== 'diambil') return { state: 'belum', end: null };
    let end = null;
    if (pk.warrantyEnd) end = new Date(pk.warrantyEnd);
    else if (Number(pk.warrantyDays || 0) > 0) end = new Date(new Date(pk.at).getTime() + Number(pk.warrantyDays) * 864e5);
    if (!end || isNaN(end)) return { state: 'tiada', end: null, label: 'Tiada waranti' };
    const label = pk.warrantyEnd && pk.warrantyLabel === 'Sambung waranti asal' ? 'Sambungan waranti asal' : pk.warrantyLabel || `${pk.warrantyDays} hari`;
    const ms = end.getTime() - Date.now();
    if (ms >= 0) return { state: 'aktif', end, daysLeft: Math.ceil(ms / 864e5), label };
    return { state: 'tamat', end, daysAgo: Math.max(1, Math.floor(-ms / 864e5)), label };
  }

  /* QR sebagai SVG (perlukan js/vendor/qrcode.min.js) */
  function qrSvg(text, size = 200) {
    if (typeof window.qrcode !== 'function') return '';
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const m = 4; // jidar putih (quiet zone)
    let d = '';
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg class="qr" viewBox="0 0 ${n + m * 2} ${n + m * 2}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="Kod QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  /* Kad Waranti Digital (paparan pelanggan). link = link kad ini (untuk QR). */
  function renderKad(job, shop, link) {
    shop = shop || {};
    const w = warrantyInfo(job);
    const d = job.device || {};
    const pk = job.pickup || {};
    const dev = [d.brand, d.model].filter(Boolean).join(' ');
    const terms = String(shop.terms || '')
      .split('\n')
      .map((t) => t.trim())
      .filter((t) => t && /waranti|warranty/i.test(t));
    const state = {
      aktif: { cls: 'on', big: `${w.daysLeft} hari`, txt: `✅ Waranti masih aktif · tamat ${w.end ? fmtDate(w.end.toISOString(), false) : ''}` },
      tamat: { cls: 'off', big: 'Tamat', txt: `❌ Waranti tamat pada ${w.end ? fmtDate(w.end.toISOString(), false) : ''}` },
      tiada: { cls: 'none', big: 'Tiada waranti', txt: 'Repair ini tiada tempoh waranti.' },
      belum: { cls: 'none', big: 'Belum diambil', txt: 'Kad waranti aktif selepas device diambil & dibayar.' },
    }[w.state];
    const dayTxt = w.state === 'aktif' && w.daysLeft === 1 ? 'Hari terakhir' : state.big;
    return `<article class="kad kad-${state.cls}">
      <div class="kad-top">
        ${window.OGFIX_LOGO ? OGFIX_LOGO('kad-logo') : `<div class="r-shop">${esc(shop.name || 'OGFIX')}</div>`}
        <div class="kad-title">KAD WARANTI</div>
        ${link ? `<div class="kad-qr">${qrSvg(link, 190)}</div>` : ''}
        <div class="kad-hint">${w.state === 'aktif' ? 'Tunjuk QR ini di kedai untuk claim waranti' : w.state === 'tamat' ? 'Waranti telah tamat' : 'Simpan kad ini'}</div>
      </div>
      <div class="kad-days"><div class="kad-big">${esc(dayTxt)}</div><div class="kad-state">${esc(state.txt)}</div></div>
      ${warnHtml(shop)}
      <div class="kad-body">
        ${row('Device', esc([dev, d.color].filter(Boolean).join(' · ')))}
        ${row('No. resit', esc(job.id))}
        ${row('Pelanggan', esc(job.customer && job.customer.name))}
        ${row(pk.note ? 'Kerja dibuat' : 'Masalah', esc(pk.note || String(job.problem || '').replace(/^Claim waranti \([^)]*\):\s*/, '')))}
        ${row(job.walkIn ? 'Tarikh repair' : 'Tarikh diambil', pk.at ? fmtDate(pk.at, false) : '')}
        ${w.end ? row('Tempoh waranti', esc(w.label)) : ''}
        ${w.end ? row('Waranti sehingga', fmtDate(w.end.toISOString(), false)) : ''}
        ${job.warrantyOf ? row('Claim untuk resit', esc(job.warrantyOf)) : ''}
      </div>
      ${terms.length ? `<div class="kad-terms"><strong>Terma waranti</strong><ul>${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      <div class="kad-foot">${esc(shop.name || '')}${shop.phone ? ' · ' + esc(shop.phone) : ''}</div>
    </article>`;
  }

  function newReceiptToken() {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    let bin = '';
    b.forEach((x) => (bin += String.fromCharCode(x)));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeCustomerHash(hash) {
    const m = /[#&]r=([A-Za-z0-9_-]+)/.exec(hash || '');
    if (!m) return null;
    try {
      return JSON.parse(b64urlDecode(m[1]));
    } catch (e) {
      return null;
    }
  }

  window.R = {
    isPattern,
    patternSeq,
    patternSvg,
    STATUS,
    DEFAULT_TERMS,
    DEFAULT_WARN,
    esc,
    statusInfo,
    badge,
    money,
    fmtDate,
    maskPhone,
    renderReceipt,
    customerLink,
    kadLink,
    warrantyInfo,
    qrSvg,
    renderKad,
    waPhone,
    waUrl,
    decodeCustomerHash,
    publicPayload,
    newReceiptToken,
  };
})();
