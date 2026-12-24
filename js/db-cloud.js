/* Mod cloud: data disimpan dalam Firebase (Firestore) dan dikongsi semua staff. */
(function () {
  const SDK = '10.14.1';
  const SDK_FILES = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js'];
  const RECENT_DAYS = 60;

  let auth, fs;
  let user = null;
  let staffDoc = null;
  const maps = { active: new Map(), recent: new Map(), full: new Map() };
  let fullLoaded = false;
  let fullLoading = null;
  let listenersReady = null;
  let unsubs = [];
  const changeCbs = [];
  const writeErrCbs = [];
  const newJobCbs = [];
  // Job yang sudah diketahui (untuk kesan "job baru" daripada staff lain)
  const seenIds = new Set();
  let listenStart = 0;
  // Salinan job yang diberi kepada app untuk diubah (asas bila perlu gabung semula)
  const bases = new Map();
  // Job yang sedang disimpan semula selepas ditolak (paparan kekal versi staff)
  const inflight = new Set();

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Gagal muat ' + src + '. Semak sambungan internet.'));
      document.head.appendChild(s);
    });
  }

  /* Tunggu server, tapi jangan tersekat bila offline (data tetap disimpan & akan sync). */
  function settle(promise, ms = 5000, label = '') {
    let late = false;
    // Jika simpanan gagal SELEPAS app sudah papar "akan sync" (cth: ditolak server),
    // beritahu app supaya staff tahu perubahan tidak tersimpan.
    promise.catch((err) => {
      if (late) writeErrCbs.forEach((cb) => cb(err, label));
    });
    return Promise.race([
      promise.then(() => 'saved'),
      new Promise((resolve) =>
        setTimeout(() => {
          late = true;
          resolve('pending');
        }, ms)
      ),
    ]);
  }

  function friendlyError(err) {
    const code = (err && err.code) || '';
    const map = {
      'auth/invalid-email': 'Format email tidak sah.',
      'auth/user-not-found': 'Email atau password salah.',
      'auth/wrong-password': 'Email atau password salah.',
      'auth/invalid-credential': 'Email atau password salah.',
      'auth/invalid-login-credentials': 'Email atau password salah.',
      'auth/email-already-in-use': 'Email ini sudah didaftarkan. Sila log masuk.',
      'auth/weak-password': 'Password terlalu lemah (minimum 6 aksara).',
      'auth/too-many-requests': 'Terlalu banyak cubaan. Cuba lagi sebentar.',
      'auth/network-request-failed': 'Tiada sambungan internet.',
      'permission-denied': 'Akaun anda tiada kebenaran untuk tindakan ini.',
      'unavailable': 'Tiada sambungan internet.',
      'ogfix/sudah-diambil': 'Device ini sudah direkod diambil oleh staff lain.',
    };
    return map[code] || (err && err.message) || String(err);
  }

  function emit() {
    changeCbs.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        console.error(e);
      }
    });
  }

  /* ---- Simpanan job tahan konflik ----
     Staff mesti simpan dari salinan terkini (rules: tambah tepat satu log). Kalau phone
     pegang salinan lama (line putus / staff lain baru ubah), server tolak. Kita ambil
     versi server, gabungkan perubahan staff ini, dan simpan semula. */
  const logKey = (e) => [e && e.at, e && e.by, e && e.action].join('|');
  const histKey = (h) => [h && h.status, h && h.at].join('|');
  const SKIP_FIELDS = { id: 1, log: 1, history: 1, updatedAt: 1, active: 1 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function stable(v) {
    if (v === undefined || v === null) return 'null';
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (typeof v === 'object')
      return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    return JSON.stringify(v);
  }
  const isPrefix = (a, b) => a.length <= b.length && a.every((k, i) => k === b[i]);

  /* Salinan asal yang menjadi punca perubahan ini (lognya awalan log job baru) */
  function pickBase(id, job) {
    const L = (job.log || []).map(logKey);
    let best = null;
    [bases.get(id), maps.full.get(id), maps.recent.get(id), maps.active.get(id)].forEach((c) => {
      if (!c) return;
      const cl = (c.log || []).map(logKey);
      if (cl.length >= L.length || !isPrefix(cl, L)) return;
      if (!best || cl.length > (best.log || []).length) best = c;
    });
    return best ? clone(best) : null;
  }

  /* Gabung: versi server + medan yang staff ini ubah + log/sejarah baru staff ini */
  function rebase(base, mine, server) {
    const out = clone(server);
    Object.keys(Object.assign({}, base, mine)).forEach((k) => {
      if (SKIP_FIELDS[k] || stable(mine[k]) === stable(base[k])) return;
      if (mine[k] === undefined) delete out[k];
      else out[k] = clone(mine[k]);
    });
    const sLog = server.log || [];
    const sKeys = new Set(sLog.map(logKey));
    const newLogs = (mine.log || []).filter((e) => !sKeys.has(logKey(e)));
    out.log = sLog.concat(clone(newLogs));
    const sH = server.history || [];
    const known = new Set(sH.concat(base.history || []).map(histKey));
    out.history = sH.concat(clone((mine.history || []).filter((h) => !known.has(histKey(h)))));
    const now = new Date().toISOString();
    out.updatedAt = mine.updatedAt && mine.updatedAt > now ? mine.updatedAt : now;
    out.active = out.status !== 'diambil';
    out.id = server.id;
    return { data: out, newLogs };
  }

  function takenError() {
    const e = new Error('Device ini sudah direkod diambil oleh staff lain. Buka semula rekod untuk lihat.');
    e.code = 'ogfix/sudah-diambil';
    return e;
  }

  function fromDoc(doc) {
    const d = doc.data();
    d.id = doc.id;
    return d;
  }

  function stopListeners() {
    unsubs.forEach((u) => u());
    unsubs = [];
    maps.active.clear();
    maps.recent.clear();
    maps.full.clear();
    fullLoaded = false;
    listenersReady = null;
    seenIds.clear();
  }

  /* Job baru dari peranti lain: belum pernah dilihat, dicipta selepas app mula dengar. */
  function noteJob(job, local) {
    if (seenIds.has(job.id)) return;
    seenIds.add(job.id);
    if (local || !listenStart) return;
    const at = Date.parse(job.createdAt || '') || 0;
    if (at < listenStart - 120000) return;
    newJobCbs.forEach((cb) => {
      try {
        cb(Object.assign({}, job));
      } catch (e) {
        console.error(e);
      }
    });
  }

  /* ---- Jimat bacaan (v40) ----
     Firestore percuma: 50,000 bacaan sehari. Setiap dokumen yang diambil dari server = 1 bacaan.
     Jadi: data lama diambil dari simpanan dalam phone (cache, 0 bacaan), dan dari server
     hanya job yang BERUBAH sejak kali terakhir phone ini sync. */
  const MARGIN = 20 * 60000; // jam phone staff mungkin tak sama: ambil lebih 20 minit ke belakang
  const WEEK = 7 * 864e5;
  const isoAt = (ms) => new Date(ms).toISOString();
  const syncKey = () => 'ogfixSync:' + ((user && user.uid) || '');
  function loadSync() {
    try {
      return JSON.parse(localStorage.getItem(syncKey()) || '{}') || {};
    } catch (e) {
      return {};
    }
  }
  function saveSync(patch) {
    try {
      localStorage.setItem(syncKey(), JSON.stringify(Object.assign(loadSync(), patch)));
    } catch (e) {}
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  }
  const jobsCol = () => fs.collection('jobs');
  const recentQuery = () => jobsCol().where('updatedAt', '>=', isoAt(Date.now() - RECENT_DAYS * 864e5));
  const changedSince = (ms) => jobsCol().where('updatedAt', '>', isoAt(ms - MARGIN));

  /* Masukkan versi terbaru satu job ke semua salinan dalam phone */
  function applyJob(job, opts = {}) {
    if (inflight.has(job.id)) return;
    maps.recent.set(job.id, job);
    if (maps.full.has(job.id) || fullLoaded) maps.full.set(job.id, job);
    if (opts.fixActive) {
      if (job.active) maps.active.set(job.id, job);
      else maps.active.delete(job.id);
    }
  }
  function forgetJob(id) {
    maps.active.delete(id);
    maps.recent.delete(id);
    maps.full.delete(id);
  }

  /* Job keluar dari senarai aktif (cth: diambil): ambil versi terkini (1 bacaan) supaya
     salinan lama (Siap) tidak muncul balik */
  function refetch(id) {
    jobsCol()
      .doc(id)
      .get()
      .then((doc) => {
        if (doc.exists) applyJob(fromDoc(doc));
        else forgetJob(id);
        emit();
      })
      .catch(() => {});
  }

  function listen(query, onDoc, onRemoved) {
    return new Promise((resolve) => {
      let first = true;
      const unsub = query.onSnapshot(
        (snap) => {
          snap.docChanges().forEach((ch) => {
            if (ch.type === 'removed') return onRemoved(ch.doc.id, first);
            const job = fromDoc(ch.doc);
            onDoc(job);
            if (first) seenIds.add(job.id);
            else if (ch.type === 'added') noteJob(job, ch.doc.metadata.hasPendingWrites);
          });
          if (first) {
            first = false;
            resolve();
          } else emit();
        },
        (err) => {
          console.error('listener', err);
          first = false;
          resolve();
        }
      );
      unsubs.push(unsub);
    });
  }

  /* Job 60 hari terakhir: dari cache + perubahan sahaja (sync penuh dari server seminggu sekali) */
  async function loadRecent(startAt) {
    const rec = loadSync();
    const put = (snap) => snap.forEach((doc) => {
      const j = fromDoc(doc);
      maps.recent.set(j.id, j);
      seenIds.add(j.id);
    });
    try {
      if (rec.at && startAt - rec.at < WEEK && (!rec.recentAt || startAt - rec.recentAt < WEEK)) {
        try {
          put(await recentQuery().get({ source: 'cache' }));
        } catch (e) {}
        put(await withTimeout(changedSince(rec.at).get({ source: 'server' }), 10000));
      } else {
        put(await withTimeout(recentQuery().get({ source: 'server' }), 15000));
        saveSync({ recentAt: startAt });
      }
      saveSync({ at: startAt });
    } catch (e) {
      // Offline / lambat: guna apa yang ada dalam phone
      try {
        put(await recentQuery().get({ source: 'cache' }));
      } catch (e2) {}
    }
  }

  /* Muat semua rekod: dari simpanan phone (0 bacaan) bila lengkap, atau dari server */
  async function loadFull() {
    const rec = loadSync();
    const fill = (snap) =>
      snap.forEach((doc) => {
        if (inflight.has(doc.id)) return;
        maps.full.set(doc.id, fromDoc(doc));
        seenIds.add(doc.id);
      });
    let snap = null;
    // Rekod penuh dari simpanan phone (0 bacaan) jika lengkap & disync penuh < 7 hari lalu
    if (rec.fullAt && Date.now() - rec.fullAt < WEEK && rec.at) {
      try {
        const c = await jobsCol().get({ source: 'cache' });
        if (c.size >= Math.floor((rec.fullCount || 0) * 0.98)) snap = c;
      } catch (e) {}
    }
    if (snap) fill(snap);
    else {
      const at = Date.now();
      snap = await jobsCol().get();
      fill(snap);
      if (!snap.metadata.fromCache) saveSync({ fullAt: at, fullCount: snap.size });
    }
    // Versi yang lebih baru (dari listener / perubahan) kekal diutamakan
    ['recent', 'active'].forEach((k) =>
      maps[k].forEach((j, id) => {
        const f = maps.full.get(id);
        if (!f || (j.updatedAt || '') >= (f.updatedAt || '')) maps.full.set(id, j);
      })
    );
    fullLoaded = true;
    if (!rec.fullAt || snap.metadata.fromCache) saveSync({ fullCount: Math.max(rec.fullCount || 0, maps.full.size) });
  }

  function startListeners() {
    if (listenersReady) return listenersReady;
    const startAt = Date.now();
    listenersReady = Promise.all([
      // Job aktif (sedikit): dengar terus
      listen(
        jobsCol().where('active', '==', true),
        (job) => {
          maps.active.set(job.id, job);
          if (maps.full.has(job.id) && !inflight.has(job.id)) maps.full.set(job.id, job);
        },
        (id, first) => {
          maps.active.delete(id);
          if (!first) refetch(id);
        }
      ),
      loadRecent(startAt),
      // Perubahan baru (semua staff) sejak app dibuka
      listen(changedSince(startAt), (job) => applyJob(job), (id) => refetch(id)),
    ]).then(() => {
      listenStart = Date.now();
    });
    return listenersReady;
  }

  function merged() {
    const out = new Map();
    ['full', 'recent', 'active'].forEach((k) =>
      maps[k].forEach((job, id) => {
        const cur = out.get(id);
        if (!cur || (job.updatedAt || '') >= (cur.updatedAt || '')) out.set(id, job);
      })
    );
    return Array.from(out.values()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  const CloudDB = {
    mode: 'cloud',
    friendlyError,

    async init(config) {
      for (const f of SDK_FILES) await loadScript(`https://www.gstatic.com/firebasejs/${SDK}/${f}`);
      firebase.initializeApp(config);
      auth = firebase.auth();
      auth.languageCode = 'ms';
      fs = firebase.firestore();
      try {
        // Simpanan dalam phone lebih besar (lalai 40MB): rekod lama kekal, kurang bacaan dari server
        fs.settings({ cacheSizeBytes: 250 * 1024 * 1024, merge: true });
      } catch (e) {}
      if (String(config.projectId || '').startsWith('demo-')) {
        // Untuk ujian dengan Firebase Emulator sahaja
        auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
        fs.useEmulator('127.0.0.1', 8080);
      }
      try {
        await fs.enablePersistence({ synchronizeTabs: true });
      } catch (e) {
        /* browser tidak sokong offline cache – tetap berfungsi online */
      }
    },

    /* ---- akaun ---- */
    onAuth(cb) {
      auth.onAuthStateChanged((u) => {
        user = u;
        if (!u) stopListeners();
        cb(u);
      });
    },
    currentUser: () => user,
    userName() {
      if (!user) return '';
      return user.displayName || (user.email || '').split('@')[0];
    },
    signIn: (email, pw) => auth.signInWithEmailAndPassword(email.trim(), pw),
    async register(email, pw) {
      const cred = await auth.createUserWithEmailAndPassword(email.trim(), pw);
      try {
        await cred.user.sendEmailVerification();
      } catch (e) {
        console.warn('verify email', e);
      }
      return cred;
    },
    sendVerification: () => auth.currentUser.sendEmailVerification(),
    /* Muat semula status akaun selepas pengguna klik link pengesahan email */
    async refreshUser() {
      await auth.currentUser.reload();
      user = auth.currentUser;
      await user.getIdToken(true);
      return user.emailVerified;
    },
    isVerified: () => !!(user && user.emailVerified),
    userEmail: () => ((user && user.email) || '').toLowerCase(),
    resetPassword: (email) => auth.sendPasswordResetEmail(email.trim()),
    signOut: () => auth.signOut(),

    /* Semak sama ada akaun ini owner / staff yang diluluskan.
       Pulang 'owner' | 'staff' | 'pending'. */
    async startSession() {
      const ref = fs.collection('config').doc('staff');
      const email = (user.email || '').toLowerCase();
      let snap;
      try {
        snap = await ref.get();
      } catch (e) {
        if (e.code === 'permission-denied') return 'pending';
        throw e;
      }
      if (!snap.exists) {
        // Kali pertama: hanya owner (ditetapkan dalam Firestore Rules) boleh cipta senarai staff.
        try {
          await ref.set({ owner: email, emails: [] });
          staffDoc = { owner: email, emails: [] };
        } catch (e) {
          if (e.code === 'permission-denied') return 'pending';
          throw e;
        }
      } else {
        staffDoc = snap.data();
      }
      await startListeners();
      return staffDoc.owner === email ? 'owner' : 'staff';
    },
    isOwner: () => !!(user && staffDoc && staffDoc.owner === (user.email || '').toLowerCase()),
    getStaff: () => (staffDoc ? (staffDoc.emails || []).slice() : []),
    async saveStaff(emails) {
      const clean = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
      await fs.collection('config').doc('staff').update({ emails: clean });
      staffDoc.emails = clean;
    },

    /* ---- job ---- */
    async allJobs(opts = {}) {
      await startListeners();
      if (opts.full && !fullLoaded) {
        // Satu muatan sahaja walaupun dipanggil serentak (cth: carian + harga kali lepas)
        if (!fullLoading) fullLoading = loadFull().finally(() => (fullLoading = null));
        await fullLoading;
      }
      return merged();
    },
    isFullLoaded: () => fullLoaded,

    /* Kod ambil sudah diguna mana-mana job? true / false, null = tak dapat semak (offline) */
    async codeTaken(code) {
      try {
        const snap = await withTimeout(jobsCol().where('pickupCode', '==', String(code)).limit(1).get({ source: 'server' }), 5000);
        return !snap.empty;
      } catch (e) {
        return null;
      }
    },

    /* Cari job melalui token resit (QR Kad Waranti) */
    async findByToken(token) {
      if (!token) return null;
      const hit = merged().find((j) => j.receiptToken === token);
      if (hit) return Object.assign({}, hit);
      const snap = await fs.collection('jobs').where('receiptToken', '==', token).limit(1).get();
      return snap.empty ? null : fromDoc(snap.docs[0]);
    },

    /* Salinan TERKINI dari server untuk diubah & disimpan (fallback: cache bila offline) */
    async getJobFresh(id, ms = 3000) {
      const keep = (j) => {
        const c = clone(j);
        bases.set(c.id, clone(c));
        return c;
      };
      const local = merged().find((j) => j.id === id);
      let doc;
      try {
        doc = await Promise.race([
          fs.collection('jobs').doc(id).get({ source: 'server' }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)),
        ]);
      } catch (e) {
        if (local) return keep(local);
        const j = await CloudDB.getJob(id);
        return j ? keep(j) : null;
      }
      if (!doc.exists) return local ? keep(local) : null;
      const srv = fromDoc(doc);
      if (local) {
        // Simpanan sendiri yang belum sampai server: guna salinan tempatan
        const sl = (srv.log || []).map(logKey);
        const ll = (local.log || []).map(logKey);
        if (ll.length > sl.length && isPrefix(sl, ll)) return keep(local);
      }
      if (!inflight.has(id)) maps.full.set(id, srv);
      return keep(srv);
    },

    async getJob(id) {
      const hit = merged().find((j) => j.id === id);
      if (hit) return Object.assign({}, hit);
      const doc = await fs.collection('jobs').doc(id).get();
      return doc.exists ? fromDoc(doc) : null;
    },

    /* photos: array dataURL (jika undefined, gambar sedia ada tidak diubah) */
    /* receipt: salinan resit untuk pelanggan (tanpa passcode/gambar/tandatangan) */
    async putJob(job, photos, receipt) {
      const data = Object.assign({}, job);
      delete data.photos;
      data.active = data.status !== 'diambil';
      const old = Number(job.photoCount || 0);
      if (photos !== undefined) data.photoCount = photos.length;
      const base = pickBase(job.id, data);
      const prev = maps.full.get(job.id);
      const write = (d) => {
        const batch = fs.batch();
        if (photos !== undefined) {
          photos.forEach((p, i) =>
            batch.set(fs.collection('photos').doc(`${d.id}__${i}`), { jobId: d.id, i, data: p })
          );
          for (let i = photos.length; i < old; i++) batch.delete(fs.collection('photos').doc(`${d.id}__${i}`));
        }
        batch.set(fs.collection('jobs').doc(d.id), clone(d));
        const rec = typeof receipt === 'function' ? receipt(d) : receipt;
        if (rec && d.receiptToken) {
          batch.set(fs.collection('receipts').doc(d.receiptToken), {
            data: JSON.stringify(rec),
            updatedAt: new Date().toISOString(),
          });
        }
        return batch.commit();
      };
      const run = async () => {
        try {
          await write(data);
          return;
        } catch (err) {
          if (!err || err.code !== 'permission-denied' || !base) throw err;
          // Ditolak: phone pegang salinan lama. Ambil versi server, gabung, simpan semula.
          inflight.add(job.id);
          let last = err;
          try {
            for (let i = 0; i < 3; i++) {
              if (i) await sleep(1500);
              let srv;
              try {
                const doc = await fs.collection('jobs').doc(job.id).get({ source: 'server' });
                if (!doc.exists) throw new Error('Rekod ini sudah dipadam.');
                srv = fromDoc(doc);
              } catch (e) {
                last = e;
                continue;
              }
              if (data.status === 'diambil' && base.status !== 'diambil' && srv.status === 'diambil') throw takenError();
              const { data: d2, newLogs } = rebase(base, data, srv);
              if (newLogs.length !== 1) continue;
              try {
                await write(d2);
                maps.full.set(job.id, d2);
                bases.set(job.id, clone(d2));
                return;
              } catch (e) {
                last = e;
                if (!e || e.code !== 'permission-denied') throw e;
              }
            }
            throw last;
          } finally {
            inflight.delete(job.id);
          }
        }
      };
      maps.full.set(job.id, data);
      const p = run().catch(async (err) => {
        // Gagal juga: kembalikan paparan kepada data sebenar (bukan versi yang tak tersimpan)
        try {
          const doc = await fs.collection('jobs').doc(job.id).get({ source: 'server' });
          if (doc.exists) maps.full.set(job.id, fromDoc(doc));
          else maps.full.delete(job.id);
        } catch (e) {
          if (prev) maps.full.set(job.id, prev);
          else maps.full.delete(job.id);
        }
        emit();
        throw err;
      });
      return settle(p, 5000, job.id);
    },

    async deleteJob(id) {
      const job = await CloudDB.getJob(id);
      const batch = fs.batch();
      for (let i = 0; i < Number((job && job.photoCount) || 0); i++)
        batch.delete(fs.collection('photos').doc(`${id}__${i}`));
      ((job && job.claimRejects) || []).forEach((r) => {
        for (let i = 0; i < Number(r.photoCount || 0); i++) if (r.photoKey) batch.delete(fs.collection('photos').doc(`${r.photoKey}__${i}`));
      });
      batch.delete(fs.collection('jobs').doc(id));
      if (job && job.receiptToken) batch.delete(fs.collection('receipts').doc(job.receiptToken));
      await batch.commit();
      forgetJob(id);
      emit();
    },

    /* Gambar tambahan (cth bukti tolak claim): photos/{key}__{i} */
    putExtraPhotos(key, photos) {
      const batch = fs.batch();
      photos.forEach((p, i) => batch.set(fs.collection('photos').doc(`${key}__${i}`), { jobId: key, i, data: p }));
      return settle(batch.commit(), 8000, 'Gambar ' + key);
    },
    async getExtraPhotos(key, n) {
      const out = [];
      for (let i = 0; i < Number(n || 0); i++) {
        const doc = await fs.collection('photos').doc(`${key}__${i}`).get();
        if (doc.exists) out.push(doc.data().data);
      }
      return out;
    },

    async getPhotos(job) {
      if (job.photos) return job.photos;
      const n = Number(job.photoCount || 0);
      const out = [];
      for (let i = 0; i < n; i++) {
        const doc = await fs.collection('photos').doc(`${job.id}__${i}`).get();
        if (doc.exists) out.push(doc.data().data);
      }
      return out;
    },

    /* No. resit unik walaupun beberapa staff terima device serentak. */
    async nextId(head) {
      const counter = fs.collection('counters').doc(head);
      const run = fs.runTransaction(async (t) => {
        const c = await t.get(counter);
        let n = c.exists ? c.data().n : 0;
        for (let k = 0; k < 50; k++) {
          n++;
          const id = head + String(n).padStart(3, '0');
          const j = await t.get(fs.collection('jobs').doc(id));
          if (!j.exists) {
            t.set(counter, { n });
            return id;
          }
        }
        throw new Error('Tidak dapat jana no. resit');
      });
      const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 6000));
      const id = await Promise.race([run.catch(() => null), timeout]);
      if (id) return id;
      // Offline: guna masa sebagai no. unik
      const d = new Date();
      return head + 'T' + [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join('');
    },

    /* ---- tetapan ---- */
    async getSettings() {
      const doc = await fs.collection('config').doc('shop').get();
      return doc.exists ? doc.data() : null;
    },
    async saveSettings(value) {
      await fs.collection('config').doc('shop').set(JSON.parse(JSON.stringify(value)));
    },

    /* ---- kutipan harian: satu dokumen sehari (kutipan/TARIKH), pengesahan bulan (kutipanSah/BULAN) ---- */
    async kutipanMonth(month) {
      const [q, s] = await Promise.all([
        fs.collection('kutipan').where('month', '==', month).get(),
        fs.collection('kutipanSah').doc(month).get(),
      ]);
      return { days: q.docs.map(fromDoc), sah: s.exists ? s.data() : null };
    },
    /* Kemaskini langsung bila staff lain isi / owner sahkan. Pulang fungsi untuk berhenti. */
    watchKutipan(month, cb) {
      let days = null;
      let sah = null;
      let gotSah = false;
      const fire = () => days && gotSah && cb({ days: days.slice(), sah });
      const u1 = fs
        .collection('kutipan')
        .where('month', '==', month)
        .onSnapshot(
          (snap) => {
            days = snap.docs.map(fromDoc);
            fire();
          },
          (err) => console.error('kutipan', err)
        );
      const u2 = fs
        .collection('kutipanSah')
        .doc(month)
        .onSnapshot(
          (doc) => {
            sah = doc.exists ? doc.data() : null;
            gotSah = true;
            fire();
          },
          (err) => console.error('kutipanSah', err)
        );
      return () => {
        u1();
        u2();
      };
    },
    putKutipan(day) {
      return settle(fs.collection('kutipan').doc(day.id).set(JSON.parse(JSON.stringify(day))), 5000, 'Kutipan ' + day.id);
    },
    async setKutipanSah(month, data) {
      const ref = fs.collection('kutipanSah').doc(month);
      if (data) await ref.set(JSON.parse(JSON.stringify(data)));
      else await ref.delete();
    },

    onChange(cb) {
      changeCbs.push(cb);
    },
    onWriteError(cb) {
      writeErrCbs.push(cb);
    },
    /* Dipanggil bila staff lain menambah job baru */
    onNewJob(cb) {
      newJobCbs.push(cb);
    },
    /* Sambung semula ke server dan ambil data terkini (butang Refresh / buka semula app).
       Pulang 'ok' atau 'offline'. */
    async resync(ms = 10000) {
      if (!user) return 'offline';
      await startListeners();
      try {
        await fs.disableNetwork();
      } catch (e) {}
      await fs.enableNetwork();
      const rec = loadSync();
      const at = Date.now();
      let snap;
      try {
        // Hanya job yang berubah sejak sync terakhir (biasanya 0-5 bacaan)
        snap = await withTimeout(changedSince(rec.at || listenStart || at).get({ source: 'server' }), ms);
      } catch (e) {
        console.warn('resync', e);
        return 'offline';
      }
      snap.forEach((doc) => {
        const j = fromDoc(doc);
        applyJob(j, { fixActive: true });
        noteJob(j, false);
      });
      saveSync({ at });
      emit();
      return 'ok';
    },
  };

  window.CloudDB = CloudDB;
})();
