/* SPEGANA — Laporan IKS (iuran sosial & pensiun). Berpassword; data dari sheet bendahara lewat Apps Script. */
(function () {
  'use strict';
  const $ = function (id) { return document.getElementById(id); };
  const el = App.el;
  const stage = $('stage');
  const KEY = 'laporan';
  const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BLN_PENUH = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const state = { tab: 'sosial', q: '', bln: '', reset: false, hanya: false, nama: { sosial: '', pensiun: '' }, thn: '', sub: 'daftar' };
  let last = '';
  let timer = 0;

  const themeBtn = $('themeBtn');
  themeBtn.append(App.svg('moon', 'moon'), App.svg('sun', 'sun'));
  themeBtn.addEventListener('click', App.theme.toggle);
  App.pasangBack('laporan-iks');

  // ── Format ──
  function rp(n) {
    const neg = n < 0;
    return (neg ? '−' : '') + 'Rp' + Math.abs(Math.round(n)).toLocaleString('id-ID');
  }
  function bulanPendek(k, denganTahun) { return BLN[+k.slice(5, 7) - 1] + (denganTahun ? ' ' + k.slice(2, 4) : ''); }
  function bulanPenuh(k) { return BLN_PENUH[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4); }
  function tglPendek(t) { return t ? +t.slice(8, 10) + ' ' + BLN[+t.slice(5, 7) - 1] + ' ' + t.slice(0, 4) : '-'; }

  function note(title, text, retry) {
    const c = el('div', 'card');
    c.append(el('h2', '', title));
    if (text) c.append(el('p', 'hint', text));
    if (retry) {
      const b = el('button', 'btn', 'Coba lagi'); b.type = 'button';
      b.addEventListener('click', function () { load(false); });
      c.append(b);
    }
    return c;
  }

  // ── Bagian-bagian halaman ──
  // Tabel iuran seperti spreadsheet: NAMA | bulan… | JUMLAH. Kolom nama dan judul bulan tetap terlihat saat digulir.
  // Bulan setelah bulan berjalan tidak ditampilkan. Bila semua bulan lebih baru dari hari ini, bulan pertama tetap tampil.
  function bulanTampil(daftar, bulanIni) {
    const v = daftar.filter(function (b) { return b <= bulanIni; });
    return v.length ? v : daftar.slice(0, 1);
  }

  function angka(n) { return n > 0 ? Math.round(n).toLocaleString('id-ID') : ''; }

  // Daftar bulan untuk picker (gabungan sosial dan pensiun, sampai bulan berjalan).
  function bulanGabungan(d) {
    const set = {};
    ['sosial', 'pensiun'].forEach(function (j) { if (d[j].ok) d[j].bulan.forEach(function (b) { set[b] = 1; }); });
    return bulanTampil(Object.keys(set).sort(), d.bulan_ini);
  }

  // Bulan terpilih dipakai bersama oleh ketiga tab; bawaannya bulan berjalan.
  function pastikanBulan(d) {
    const daftar = bulanGabungan(d);
    if (daftar.length && daftar.indexOf(state.bln) < 0) {
      state.bln = daftar.indexOf(d.bulan_ini) >= 0 ? d.bulan_ini : daftar[daftar.length - 1];
    }
    return daftar;
  }

  function pilihBulan(daftar) {
    const sel = el('select', 'input iks-bln'); sel.setAttribute('aria-label', 'Pilih bulan');
    daftar.forEach(function (bk) { const o = el('option', '', bulanPenuh(bk)); o.value = bk; if (bk === state.bln) o.selected = true; sel.append(o); });
    sel.addEventListener('change', function () { state.bln = sel.value; state.q = ''; state.reset = true; draw(); });
    return sel;
  }

  // Huruf Kapital Tiap Kata (kata tugas seperti "dan", "pada", "di" tetap huruf kecil, kecuali di awal).
  const KATA_KECIL = { dan: 1, pada: 1, di: 1, ke: 1, dari: 1, yang: 1, untuk: 1, atau: 1, dengan: 1, serta: 1, oleh: 1, bagi: 1, dalam: 1 };
  function judul(t) {
    return String(t || '').trim().split(/\s+/).filter(Boolean).map(function (w, k) {
      const l = w.toLowerCase();
      if (/^s\.?d\.?$/.test(l)) return 's.d';
      if (/[A-Z]/.test(w.slice(1))) return w;   // sudah bercampur huruf (S.Pd., BPJS, McD): biarkan
      if (k > 0 && KATA_KECIL[l]) return l;
      return l.replace(/^([^a-z]*)([a-z])/, function (_, p, c) { return p + c.toUpperCase(); });
    }).join(' ');
  }
  // Penulisan bulan di Ket maksimal dua sebutan:
  //   2 bulan -> "Jul 26 dan Agu 26"; berurutan 3+ -> "Jan 26 s.d Sep 26"; loncat, satu tahun, sampai 3 -> "Jul, Agu, dan Okt 26";
  //   selain itu -> "awal s.d akhir".
  function daftarBulan(L) {
    const no = function (b) { return +b.slice(0, 4) * 12 + +b.slice(5, 7); };
    const n = L.length;
    const pd = function (b) { return bulanPendek(b, true); };
    if (n === 1) return pd(L[0]);
    const urut = L.every(function (b, k) { return k === 0 || no(b) === no(L[k - 1]) + 1; });
    if (n === 2) return pd(L[0]) + ' dan ' + pd(L[1]);
    const setahun = L.every(function (b) { return b.slice(0, 4) === L[0].slice(0, 4); });
    if (!urut && setahun && n === 3) return bulanPendek(L[0]) + ', ' + bulanPendek(L[1]) + ', dan ' + pd(L[2]);
    return pd(L[0]) + ' s.d ' + pd(L[n - 1]);
  }

  // Pembayaran susulan satu bulan = "Dibayar Agu 26"; dua bulan atau lebih sekaligus = "Rapel Agu 26".
  // Kolom Ket dibuat sendiri dari nominal dan keterangan di sheet. Dipakai tabel bulanan dan kartu digital.
  function ketBulan(x, o, i, bln, v, rd, ops) {
    const L = o.lunas && o.lunas[i];
    if (L && L.length) return { teks: 'Bayar ' + (L.length > 1 ? L.length + ' ' : '') + 'Bulan' + (L.length > 1 ? ': ' : ' ') + daftarBulan(L), kurang: (o.kurang && o.kurang[i]) || 0 };
    if (rd && rd !== bln) {
      const Lp = o.lunas && o.lunas[x.bulan.indexOf(rd)];
      return { teks: (Lp && Lp.length > 1 ? 'Rapel, ' : '') + 'Dibayar ' + bulanPendek(rd, true), kurang: 0 };
    }
    const raw = (o.ket && o.ket[i]) || '';
    if (raw) return { teks: judul(raw.replace(/\(\s*[-−–][^)]*\)/g, ' ')), kurang: (o.kurang && o.kurang[i]) || 0 };
    if (v > 0 || rd) return { teks: '', kurang: 0 };
    return { teks: ops ? 'Belum Nitip' : 'Belum Bayar', kurang: 0 };
  }

  // Iuran sebuah bulan = nominal yang dibayar minimal 10 anggota (pembayaran rapel/susulan tidak dihitung).
  // Dua nominal sama-sama lolos: dipilih yang lebih banyak pembayarnya, bila sama banyak yang lebih kecil. Tidak ada yang lolos: kosong (0).
  const IURAN_MIN = 10;
  function iuranBulan(x, i) {
    x._iur = x._iur || {};
    if (i in x._iur) return x._iur[i];
    const key = x.bulan[i];
    const hit = {};
    x.orang.forEach(function (o) {
      const v = o.bayar[i] || 0;
      if (o.pensiun && key >= o.pensiun && !(v > 0 || (o.rapel && o.rapel[i]))) return;   // sudah pensiun: bukan anggota bulan itu
      const L = o.lunas && o.lunas[i];
      if (v > 0 && !(L && L.length) && !(o.rapel && o.rapel[i]) && !/rapel/i.test((o.ket && o.ket[i]) || '')) hit[v] = (hit[v] || 0) + 1;
    });
    let best = 0, bc = 0;
    Object.keys(hit).forEach(function (k) {
      const n = hit[k], v = +k;
      if (n >= IURAN_MIN && (n > bc || (n === bc && v < best))) { best = v; bc = n; }
    });
    return (x._iur[i] = best);
  }

  // Tabel iuran satu bulan: NAMA | IURAN | KET. Yang belum membayar diberi warna merah muda.
  // opsional = iuran sukarela (Pensiun): yang tidak membayar tidak diberi warna merah dan tidak disebut "belum".
  function tabel(x, daftar, opsional) {
    const c = el('section', 'card dsec iks-sheetcard');
    const lb = el('label', 'iks-fld'); lb.append(el('span', 'iks-cap', 'Bulan'), pilihBulan(daftar));
    c.append(lb);
    const i = x.bulan.indexOf(state.bln);
    if (i < 0) { c.append(el('p', 'hint', 'Bulan ini belum ada di sheet iuran.')); return c; }
    // Rapel: bulan yang dilunasi lewat pembayaran di bulan lain (keterangan "Rapel Sep 26, Okt 26") dihitung sudah membayar.
    const rapelDi = function (o) { return (o.rapel && o.rapel[i]) || ''; };
    const ketBaris = function (o, v, rd, ops) { return ketBulan(x, o, i, state.bln, v, rd, ops); };
    // Sudah pensiun (tercatat di PENSIUN_OUT) dan tidak membayar: tidak dihitung dan tidak disebut "Belum".
    const pensiunDi = function (o) { return !!(o.pensiun && state.bln >= o.pensiun && !(o.bayar[i] > 0 || rapelDi(o))); };
    const nAktif = x.orang.filter(function (o) { return !pensiunDi(o); }).length;
    const nBayar = x.orang.filter(function (o) { return o.bayar[i] > 0 || rapelDi(o); }).length;
    const nRapel = x.orang.filter(function (o) { return rapelDi(o); }).length;
    c.append(el('p', 'hint iks-ring', (opsional ? nBayar + ' orang menitip · ' : nBayar + ' dari ' + nAktif + ' sudah membayar · ') + bulanPenuh(state.bln) + (nRapel ? ' · ' + nRapel + ' dibayar susulan' : '')));
    const q = el('input', 'input iks-q'); q.type = 'search'; q.placeholder = 'Cari nama…'; q.setAttribute('aria-label', 'Cari nama');
    q.value = state.q;
    let hanyaBox = null;
    if (opsional) {
      hanyaBox = el('label', 'iks-only');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = state.hanya;
      cb.addEventListener('change', function () { state.hanya = cb.checked; gambarBaris(); });
      hanyaBox.append(cb, el('span', '', 'Tampilkan yang menitip saja'));
    }
    const box = el('div', 'iks-sheet'); box.tabIndex = 0; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Tabel iuran per anggota');
    const t = el('table', 'iks-tbl');
    const hd = el('thead'); const hr = el('tr');
    hr.append(el('th', 'c-nama', 'Nama'), el('th', 'c-num', 'Iuran'), el('th', 'c-ket', 'Ket'));
    hd.append(hr); t.append(hd);

    const body = el('tbody');
    const ft = el('tfoot');
    const gambarBaris = function () {
      body.replaceChildren(); ft.replaceChildren();
      const s = state.q.trim().toLowerCase();
      let n = 0, jml = 0;
      x.orang.forEach(function (o) {
        if (s && o.nama.toLowerCase().indexOf(s) < 0) return;
        if (pensiunDi(o)) return;   // sudah pensiun: tidak tampil lagi mulai bulan sesudah pencairan
        const v = o.bayar[i];
        const rd = rapelDi(o);
        if (opsional && state.hanya && !(v > 0 || rd)) return;
        n++;
        jml += v;
        const k = ketBaris(o, v, rd, opsional);
        const tr = el('tr', rd ? 'rapel' : (v > 0 ? (opsional ? 'menitip' : '') : (opsional ? 'opsional' : 'belum')));
        const td = el('td', 'c-num' + (v > 0 ? '' : ' kosong'));
        td.append(el('span', 'iks-v', v > 0 ? rp(v) : '–'));
        const tk = el('td', 'c-ket');
        if (k.teks) tk.append(el('span', 'iks-ket', k.teks));
        if (k.kurang > 0) tk.append(el('span', 'iks-pil kurang', 'Kurang ' + rp(k.kurang)));
        tr.append(el('th', 'c-nama', o.nama), td, tk);
        const jenisIni = opsional ? 'pensiun' : 'sosial';
        tr.classList.add('klik'); tr.tabIndex = 0; tr.setAttribute('role', 'button');
        tr.setAttribute('aria-label', 'Lihat kartu iuran ' + o.nama);
        if (o.nama === state.nama[jenisIni]) { tr.classList.add('dipilih'); tr.setAttribute('aria-pressed', 'true'); }
        const pilih = function () { pilihNama(jenisIni, o.nama); };
        tr.addEventListener('click', pilih);
        tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pilih(); } });
        body.append(tr);
      });
      if (!n) {
        const tr = el('tr'); const td = el('td', 'iks-none', 'Nama tidak ditemukan.'); td.colSpan = 3; tr.append(td); body.append(tr);
        return;
      }
      const fr = el('tr');
      fr.append(el('th', 'c-nama', s ? 'Jumlah (hasil cari)' : 'Jumlah'), el('td', 'c-num', jml > 0 ? rp(jml) : '–'), el('td', 'c-ket'));
      ft.append(fr);
    };
    t.append(body, ft);
    box.append(t);
    q.addEventListener('input', function () { state.q = q.value; gambarBaris(); });
    c.append(q);
    c.append(el('p', 'hint iks-ktip', 'Ketuk sebuah nama untuk melihat kartunya.'));
    if (hanyaBox) c.append(hanyaBox);
    c.append(box);
    gambarBaris();
    return c;
  }

  // Ketuk nama di daftar: pindah ke sub-tab Cek Kartu dengan kartu orang itu.
  function pilihNama(jenis, nama) {
    state.nama[jenis] = nama;
    state.sub = 'kartu';
    draw();
    window.scrollTo({ top: 0 });
  }

  // Tab Sosial dan Pensiun punya dua sub-tab, ditampilkan sendiri-sendiri: Daftar Iuran per Bulan dan Cek Kartu Iuran.
  function tabelView(x, daftar, opsional) {
    const f = document.createDocumentFragment();
    if (!x.ok) { f.append(note('Data belum tersedia', x.pesan)); return f; }
    if (!x.bulan.length || !x.orang.length) { f.append(note('Belum ada data iuran', 'Daftar anggota atau judul bulan belum diisi.')); return f; }
    const st = el('div', 'iks-stabs'); st.setAttribute('role', 'tablist'); st.setAttribute('aria-label', 'Tampilan');
    [['daftar', 'Daftar Iuran per Bulan'], ['kartu', 'Cek Kartu Iuran']].forEach(function (t) {
      const b = el('button', 'iks-stab', t[1]); b.type = 'button'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', state.sub === t[0] ? 'true' : 'false');
      b.addEventListener('click', function () { if (state.sub !== t[0]) { state.sub = t[0]; state.reset = true; draw(); } });
      st.append(b);
    });
    f.append(st, state.sub === 'kartu' ? kartuView(data, opsional ? 'pensiun' : 'sosial') : tabel(x, daftar, opsional));
    return f;
  }

  // ── Rincian keuangan: total kas + pemasukan/pengeluaran per bulan terpilih ──
  // Saldo awal dan akhir sebuah bulan: saldo awal sheet + pemasukan − pengeluaran sampai bulan itu (berantai antarbulan).
  function saldoBulan(x, bln) {
    let awal = x.saldo_awal || 0, masuk = 0, keluar = 0;
    x.per_bulan.forEach(function (m) { if (m.bln < bln) awal += m.masuk; else if (m.bln === bln) masuk = m.masuk; });
    x.keluar.forEach(function (k) {
      if (!k.tgl) return;
      const b = k.tgl.slice(0, 7);
      if (b < bln) awal -= k.nominal; else if (b === bln) keluar += k.nominal;
    });
    return { awal: awal, masuk: masuk, keluar: keluar, akhir: awal + masuk - keluar };
  }

  function rincianDana(x, nama, bln, opsional) {
    const c = el('section', 'card dsec');
    c.append(el('h2', '', nama));
    if (!x.ok) { c.append(el('p', 'hint', x.pesan)); return c; }
    const i = x.bulan.indexOf(bln);
    const pb = i >= 0 ? x.per_bulan[i] : { masuk: 0, keluar: 0, n_bayar: 0 };
    const sb = saldoBulan(x, bln);
    const grid = el('div', 'iks-kpis iks-bulan');
    const t = function (value, label, cls) {
      const kp = el('div', 'kpi' + (cls ? ' ' + cls : '')); kp.append(el('strong', '', value), el('span', '', label)); grid.append(kp);
    };
    t(rp(sb.awal), 'Saldo Awal Bulan');
    t(rp(sb.akhir), 'Saldo Akhir Bulan', 'akhir');
    t(rp(sb.masuk), 'Pemasukan');
    t(rp(sb.keluar), 'Pengeluaran');
    c.append(grid);
    const sel = pb.masuk - pb.keluar;
    c.append(el('p', 'hint iks-sel', 'Selisih bulan ini ' + (sel > 0 ? '+' : '') + rp(sel) + (i >= 0 ? ' · ' + (opsional ? pb.n_bayar + ' orang menitip' : pb.n_bayar + ' dari ' + (pb.n_anggota != null ? pb.n_anggota : x.n_anggota) + ' orang membayar') : '')));
    const daftar = x.keluar.filter(function (k) { return k.tgl && k.tgl.slice(0, 7) === bln; });
    c.append(el('h3', 'iks-sub', 'Pengeluaran bulan ini'));
    if (!daftar.length) { c.append(el('p', 'hint', 'Tidak ada pengeluaran.')); return c; }
    const list = el('ul', 'iks-out');
    daftar.forEach(function (k) {
      const li = el('li');
      const kiri = el('div', 'o-l');
      kiri.append(el('strong', '', judul(k.jenis) || 'Pengeluaran'));
      if (k.penerima || k.catatan) {
        const pil = el('div', 'o-pills');
        if (k.penerima) { const pn = el('span', 'o-pill o-pen'); pn.append(el('small', '', 'Penerima'), document.createTextNode(judul(k.penerima))); pil.append(pn); }
        if (k.catatan) pil.append(el('span', 'o-pill ' + (/tersalur|selesai|lunas|diterima/i.test(k.catatan) ? 'o-ok' : 'o-cat'), judul(k.catatan)));
        kiri.append(pil);
      }
      kiri.append(el('span', 'o-d', tglPendek(k.tgl)));
      li.append(kiri, el('div', 'o-r', rp(k.nominal)));
      list.append(li);
    });
    c.append(list);
    return c;
  }

  function rincianView(d) {
    const f = el('div', 'iks-rincian');
    const s = d.sosial, p = d.pensiun;
    // Total kas saat ini: saldo awal + semua pemasukan − semua pengeluaran.
    const kas = el('section', 'iks-kpis');
    const total = (s.ok ? s.saldo : 0) + (p.ok ? p.saldo : 0);
    const big = el('div', 'kpi main saldo');
    big.append(el('strong', '', rp(total)), el('span', '', 'Total kas saat ini'));
    const a = el('div', 'kpi'); a.append(el('strong', '', s.ok ? rp(s.saldo) : '-'), el('span', '', 'Kas Sosial'));
    const b = el('div', 'kpi'); b.append(el('strong', '', p.ok ? rp(p.saldo) : '-'), el('span', '', 'Kas Pensiun'));
    kas.append(big, a, b);
    f.append(kas);

    const bulan = pastikanBulan(d);
    if (!bulan.length) { f.append(note('Belum ada data bulanan', 'Judul bulan di sheet iuran belum diisi.')); return f; }
    const pick = el('section', 'card dsec');
    pick.append(el('h2', '', 'Per bulan'), pilihBulan(bulan));
    // Saldo gabungan Sosial + Pensiun untuk bulan terpilih
    const gs = s.ok ? saldoBulan(s, state.bln) : { awal: 0, akhir: 0 }, gp = p.ok ? saldoBulan(p, state.bln) : { awal: 0, akhir: 0 };
    const gab = el('div', 'iks-gab');
    [['Saldo Awal', gs.awal + gp.awal], ['Saldo Akhir', gs.akhir + gp.akhir]].forEach(function (r) {
      const kp = el('div', 'kpi'); kp.append(el('strong', '', rp(r[1])), el('span', '', r[0] + ' ' + bulanPenuh(state.bln) + ' (Sosial + Pensiun)')); gab.append(kp);
    });
    pick.append(gab);
    f.append(pick, rincianDana(s, 'Sosial', state.bln, false), rincianDana(p, 'Pensiun', state.bln, true));
    return f;
  }

  // ── Kartu iuran per orang: ketuk nama di tab Sosial atau Pensiun. Layar berupa tabel HTML responsif; unduhan PDF/JPEG digambar di kanvas. ──
  const KARTU = { w: 840, h: 696, skala: 2 };
  const LOGO_URL = 'assets/logo-disc.png';
  let logoImg = null;
  function muatLogo() {
    if (logoImg) return logoImg.p;
    const im = new Image();
    logoImg = { im: im, p: new Promise(function (ok) { im.onload = function () { ok(im); }; im.onerror = function () { ok(null); }; im.src = LOGO_URL; }) };
    return logoImg.p;
  }

  // Isi baris kartu (12 bulan, atau mulai bulan pertama data pada tahun pertama). st: 'ok' (tercatat), 'bad' (belum bayar; hanya iuran sosial) atau '' (belum tiba / di luar data / sudah pensiun).
  function barisKartu(d, jenis, o, thn) {
    const x = d[jenis];
    const ops = jenis === 'pensiun';
    const rows = [];
    // Tahun pertama data (masa kerja pengurus mulai Juli 2026) dimulai dari bulan pertama datanya; tahun berikutnya Januari.
    const awal = x.bulan.length && x.bulan[0].slice(0, 4) === String(thn) ? (+x.bulan[0].slice(5, 7) || 1) : 1;
    for (let m = awal; m <= 12; m++) {
      const key = thn + '-' + (m < 10 ? '0' : '') + m;
      const i = x.bulan.indexOf(key);
      const v = i >= 0 ? (o.bayar[i] || 0) : 0;
      const rd = i >= 0 ? ((o.rapel && o.rapel[i]) || '') : '';
      // Sudah pensiun (PENSIUN_OUT): bulan sesudah bulan pensiun tidak ditampilkan, kecuali ada pembayaran tercatat.
      if (o.pensiun && key >= o.pensiun && !(v > 0 || rd)) continue;
      const r = { bulan: BLN_PENUH[m - 1], iur: '', jml: '', kej: '', st: '' };
      if (i >= 0 && key <= d.bulan_ini) {
        const lunasDi = !!(o.lunas && o.lunas[i] && o.lunas[i].length);
        const iu = iuranBulan(x, i);
        r.iur = iu > 0 ? rp(iu) : '';
        const k = ketBulan(x, o, i, key, v, rd, ops);
        const bayar = v > 0 || !!rd || lunasDi;
        r.st = bayar ? 'ok' : (ops ? '' : 'bad');
        r.jml = r.st ? (v > 0 ? rp(v) : '–') : '';
        r.kej = ops && k.teks === 'Belum Nitip' ? '' : k.teks;
        if (k.kurang > 0) r.kej += (r.kej ? ' · ' : '') + 'Kurang ' + rp(k.kurang);
      }
      rows.push(r);
    }
    return rows;
  }

  function inisialJudul(jenis) { return 'Kartu IKS ' + (jenis === 'pensiun' ? 'Pensiun' : 'Sosial'); }

  // Kanvas untuk PDF/JPEG: versi terang (hemat tinta, jelas saat dicetak).
  function gambarKartu(canvas, jenis, nama, thn, rows, stamp, logo) {
    const N = rows.length;
    const S = KARTU.skala, W = KARTU.w, H = KARTU.h - (12 - N) * 36;
    canvas.width = W * S; canvas.height = H * S;
    const c = canvas.getContext('2d');
    c.scale(S, S);
    const FONT = '"Plus Jakarta Sans", Arial, Helvetica, sans-serif';
    const INK = '#121a33', MUTED = '#5a6683', LINE = '#d5dbe9';
    const rr = function (x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
    // kepala bernuansa emas lembut
    c.save(); rr(8, 8, W - 16, H - 16, 26); c.clip();
    const g = c.createRadialGradient(W, 0, 10, W, 0, 400);
    g.addColorStop(0, 'rgba(245,168,0,0.26)'); g.addColorStop(1, 'rgba(245,168,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.restore();
    c.strokeStyle = LINE; c.lineWidth = 1.5; rr(8, 8, W - 16, H - 16, 26); c.stroke();

    // logo + organisasi
    if (logo) {
      c.save(); c.beginPath(); c.arc(60, 56, 24, 0, Math.PI * 2); c.closePath(); c.clip();
      c.fillStyle = '#fff'; c.fillRect(36, 32, 48, 48); c.drawImage(logo, 36, 32, 48, 48); c.restore();
      c.strokeStyle = LINE; c.lineWidth = 1; c.beginPath(); c.arc(60, 56, 24, 0, Math.PI * 2); c.stroke();
    }
    c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillStyle = MUTED; c.font = '800 11px ' + FONT;
    if ('letterSpacing' in c) c.letterSpacing = '1.4px';
    c.fillText('IKATAN KESETIAKAWANAN SOSIAL', 96, 47);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    c.fillStyle = INK; c.font = '800 17px ' + FONT; c.fillText('SMP Negeri 36 Semarang', 96, 68);

    // nama dan jenis kartu
    c.fillStyle = INK; c.font = '800 30px ' + FONT;
    let fs = 30; while (c.measureText(nama).width > W - 80 && fs > 16) { fs -= 1; c.font = '800 ' + fs + 'px ' + FONT; }
    c.fillText(nama, 36, 116);
    c.fillStyle = MUTED; c.font = '800 15px ' + FONT; c.fillText(inisialJudul(jenis) + ' · ' + thn, 36, 144);

    // tabel
    const KOL = [['Bulan', 118], ['Iuran', 104], ['Jumlah', 112], ['Keterangan', 272], ['Verifikasi', 170]];
    const x0 = 32, y0 = 170, hh = 36, rh = 36;
    const tw = KOL.reduce(function (a, k) { return a + k[1]; }, 0);
    const xs = [x0]; KOL.forEach(function (k) { xs.push(xs[xs.length - 1] + k[1]); });
    const yb = y0 + hh + rh * N;
    c.save(); rr(x0, y0, tw, yb - y0, 16); c.clip();
    c.fillStyle = '#eef1f8'; c.fillRect(x0, y0, tw, hh);
    rows.forEach(function (r, n) {
      const y = y0 + hh + rh * n;
      c.fillStyle = r.st === 'ok' ? '#e3f4ea' : r.st === 'bad' ? '#fbe6e3' : '#ffffff';
      c.fillRect(x0, y, tw, rh);
    });
    c.strokeStyle = LINE; c.lineWidth = 1;
    for (let n = 0; n <= N; n++) { const y = y0 + hh + rh * n + 0.5; c.beginPath(); c.moveTo(x0, y); c.lineTo(x0 + tw, y); c.stroke(); }
    xs.slice(1, -1).forEach(function (x) { c.beginPath(); c.moveTo(x + 0.5, y0); c.lineTo(x + 0.5, yb); c.stroke(); });
    c.restore();
    c.strokeStyle = LINE; c.lineWidth = 1; rr(x0 + 0.5, y0 + 0.5, tw, yb - y0, 16); c.stroke();

    c.fillStyle = MUTED; c.font = '800 10.5px ' + FONT;
    KOL.forEach(function (k, j) {
      c.textAlign = (j === 1 || j === 2) ? 'right' : j === 4 ? 'center' : 'left';
      const tx = (j === 1 || j === 2) ? xs[j + 1] - 14 : j === 4 ? (xs[j] + xs[j + 1]) / 2 : xs[j] + 14;
      if ('letterSpacing' in c) c.letterSpacing = '0.9px';
      c.fillText(k[0].toUpperCase(), tx, y0 + hh / 2 + 0.5);
      if ('letterSpacing' in c) c.letterSpacing = '0px';
    });

    const muat = function (t, lebar, px, bobot) {
      let f = px; c.font = bobot + ' ' + f + 'px ' + FONT;
      while (c.measureText(t).width > lebar && f > 9) { f -= 0.5; c.font = bobot + ' ' + f + 'px ' + FONT; }
      if (c.measureText(t).width > lebar) { while (t.length > 1 && c.measureText(t + '…').width > lebar) t = t.slice(0, -1); t += '…'; }
      return t;
    };
    rows.forEach(function (r, n) {
      const cy = y0 + hh + rh * n + rh / 2 + 0.5;
      c.textAlign = 'left'; c.fillStyle = INK; c.font = '800 13.5px ' + FONT; c.fillText(r.bulan, xs[0] + 14, cy);
      if (r.iur) { c.textAlign = 'right'; c.fillStyle = MUTED; c.font = '600 13.5px ' + FONT; c.fillText(r.iur, xs[2] - 14, cy); }
      if (r.jml) { c.textAlign = 'right'; c.fillStyle = r.jml === '–' ? MUTED : INK; c.font = '800 13.5px ' + FONT; c.fillText(r.jml, xs[3] - 14, cy); }
      if (r.kej) {
        c.textAlign = 'left';
        c.fillStyle = r.st === 'bad' ? '#c62d24' : MUTED;
        c.fillText(muat(r.kej, KOL[3][1] - 28, 12.5, r.st === 'bad' ? '800' : '600'), xs[3] + 14, cy);
      }
      if (r.st === 'ok') {
        const t = 'Tercatat di Sistem';
        c.font = '800 11px ' + FONT;
        const pw = c.measureText(t).width + 24, px = (xs[4] + xs[5]) / 2 - pw / 2;
        c.fillStyle = '#cdeedb'; rr(px, cy - 11, pw, 22, 11); c.fill();
        c.fillStyle = '#17794a'; c.textAlign = 'center'; c.fillText(t, px + pw / 2, cy + 0.5);
      }
    });
    c.textAlign = 'left'; c.fillStyle = MUTED; c.font = '600 11px ' + FONT;
    c.fillText('Data mengikuti Laporan IKS', 36, H - 32);
    c.textAlign = 'right'; c.fillText(stamp, W - 36, H - 32);
  }

  // PDF satu halaman berisi gambar JPEG kartu (tanpa pustaka luar). Ukuran halaman 21 cm lebar, tinggi mengikuti kartu.
  function buatPdf(jpegBytes, pxW, pxH) {
    const pw = 595.28, ph = Math.round(pw * pxH / pxW * 100) / 100;
    const enc = new TextEncoder();
    const bagian = [];
    const offs = [];
    let len = 0;
    const tulis = function (b) { const u = typeof b === 'string' ? enc.encode(b) : b; bagian.push(u); len += u.length; };
    const obj = function (n, isi) { offs[n] = len; tulis(n + ' 0 obj\n' + isi + '\nendobj\n'); };
    tulis('%PDF-1.4\n%âãÏÓ\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>');
    const cs = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q';
    obj(4, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
    offs[5] = len;
    tulis('5 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pxW + ' /Height ' + pxH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\nstream\n');
    tulis(jpegBytes);
    tulis('\nendstream\nendobj\n');
    const xref = len;
    let t = 'xref\n0 6\n0000000000 65535 f \n';
    for (let n = 1; n <= 5; n++) t += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
    tulis(t + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(bagian, { type: 'application/pdf' });
  }

  function unduh(blob, nama) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nama;
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }

  // Kartu di layar: dropdown nama + tahun, lalu kartu orang yang dipilih. Tema mengikuti situs; bulan tercatat hijau, belum bayar merah, selain itu polos.
  function kartuView(d, jenis) {
    const x = d[jenis];
    // Anggota yang sudah pensiun tampil sampai akhir tahun pensiunnya; mulai tahun berikutnya tidak tampil lagi.
    const ang = x.orang.filter(function (o) { return !(o.pensiun && +o.pensiun.slice(0, 4) < +d.bulan_ini.slice(0, 4)); });
    const tahun = [];
    x.bulan.forEach(function (b) { const y = b.slice(0, 4); if (b <= d.bulan_ini && tahun.indexOf(y) < 0) tahun.push(y); });
    if (!tahun.length) tahun.push(d.bulan_ini.slice(0, 4));
    if (tahun.indexOf(state.thn) < 0) state.thn = tahun.indexOf(d.bulan_ini.slice(0, 4)) >= 0 ? d.bulan_ini.slice(0, 4) : tahun[tahun.length - 1];
    const stamp = 'Diperbarui ' + d.diperbarui.slice(8, 10) + '/' + d.diperbarui.slice(5, 7) + ' ' + d.diperbarui.slice(11, 16);

    const c = el('section', 'card dsec iks-kpage');
    c.append(el('p', 'hint iks-ksub', 'Ketik nama atau pilih dari daftar untuk melihat riwayat pembayaran iuran.'));
    const bar = el('div', 'iks-kbar');
    // Kolom nama: bisa diketik (mencari) atau dibuka sebagai daftar penuh.
    let cur = ang.findIndex(function (o) { return o.nama === state.nama[jenis]; });
    let act = -1, tampil = [];
    const cb = el('div', 'iks-cb');
    const inp = el('input', 'input iks-cbin'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.placeholder = 'Ketik atau pilih nama anggota…';
    const lid = 'iks-cb-' + jenis;
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false'); inp.setAttribute('aria-controls', lid);
    inp.setAttribute('aria-label', 'Nama anggota');
    const tbl = el('button', 'iks-cbbtn'); tbl.type = 'button'; tbl.tabIndex = -1; tbl.setAttribute('aria-label', 'Tampilkan semua nama'); tbl.textContent = '▾';
    const ul = el('ul', 'iks-cblist'); ul.id = lid; ul.setAttribute('role', 'listbox'); ul.hidden = true;
    cb.append(inp, tbl, ul);
    const lnm = el('div', 'iks-fld iks-knm-l'); lnm.append(el('span', 'iks-cap', 'Nama anggota'), cb);
    function tutupDaftar() { ul.hidden = true; inp.setAttribute('aria-expanded', 'false'); act = -1; }
    function bukaDaftar(q) {
      const kata = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
      tampil = [];
      ang.forEach(function (o, k) { const n = o.nama.toLowerCase(); if (kata.every(function (w) { return n.indexOf(w) >= 0; })) tampil.push(k); });
      ul.replaceChildren();
      if (!tampil.length) { const li = el('li', 'iks-cbnone', 'Nama tidak ditemukan.'); li.setAttribute('role', 'presentation'); ul.append(li); }
      tampil.forEach(function (k, n) {
        const li = el('li', 'iks-cbopt' + (k === cur ? ' dipilih' : ''), ang[k].nama); li.setAttribute('role', 'option'); li.id = lid + '-' + k;
        li.setAttribute('aria-selected', k === cur ? 'true' : 'false');
        li.addEventListener('mousedown', function (e) { e.preventDefault(); });
        li.addEventListener('click', function () { pilih(k); });
        ul.append(li);
      });
      act = -1;
      ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
    }
    function sorot(n) {
      const li = ul.querySelectorAll('.iks-cbopt');
      li.forEach(function (e) { e.classList.remove('aktif'); });
      if (n < 0 || n >= li.length) { act = -1; inp.removeAttribute('aria-activedescendant'); return; }
      act = n; li[n].classList.add('aktif'); inp.setAttribute('aria-activedescendant', li[n].id);
      li[n].scrollIntoView({ block: 'nearest' });
    }
    function pilih(k) { cur = k; inp.value = ang[k].nama; tutupDaftar(); inp.blur(); gambar(); }
    inp.addEventListener('focus', function () { inp.select(); bukaDaftar(''); });
    inp.addEventListener('input', function () { bukaDaftar(inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (ul.hidden) bukaDaftar(inp.value); sorot(Math.min(act + 1, tampil.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sorot(Math.max(act - 1, 0)); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!ul.hidden && tampil.length) pilih(tampil[act >= 0 ? act : 0]); }
      else if (e.key === 'Escape') { tutupDaftar(); inp.value = cur >= 0 ? ang[cur].nama : ''; }
    });
    inp.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement === inp) return; tutupDaftar(); inp.value = cur >= 0 ? ang[cur].nama : ''; }, 120); });
    tbl.addEventListener('mousedown', function (e) { e.preventDefault(); });
    tbl.addEventListener('click', function () { if (ul.hidden) { inp.focus(); } else { tutupDaftar(); } });
    if (cur >= 0) inp.value = ang[cur].nama;
    const chips = el('div', 'iks-kchips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Tahun');
    const lth = el('div', 'iks-fld iks-kth-l'); lth.append(el('span', 'iks-cap', 'Tahun'), chips);
    bar.append(lnm, lth);
    const holder = el('div', 'iks-kisi');
    c.append(bar, holder);

    function gambar() {
      chips.replaceChildren();
      tahun.forEach(function (y) {
        const b = el('button', 'iks-kchip', y); b.type = 'button'; b.setAttribute('aria-pressed', y === state.thn ? 'true' : 'false');
        b.addEventListener('click', function () { state.thn = y; gambar(); });
        chips.append(b);
      });
      const o = cur < 0 ? null : ang[cur];
      state.nama[jenis] = o ? o.nama : '';
      if (!o) { holder.replaceChildren(el('p', 'hint iks-kkosong', 'Kartu akan tampil di sini setelah kamu memilih nama.')); return; }
      const thn = state.thn;
      const rows = barisKartu(d, jenis, o, thn);

      const card = el('div', 'iks-kcard');
      const head = el('div', 'iks-khead');
      const org = el('div', 'iks-korg');
      const img = el('img'); img.src = LOGO_URL; img.alt = ''; img.width = 40; img.height = 40;
      const ot = el('div'); ot.append(el('small', '', 'Ikatan Kesetiakawanan Sosial'), el('b', '', 'SMP Negeri 36 Semarang'));
      org.append(img, ot);
      head.append(org, el('h2', 'iks-knm', o.nama), el('p', 'iks-kjn', inisialJudul(jenis) + ' · ' + thn));

      const wrap = el('div', 'iks-ktw');
      const t = el('table', 'iks-ktbl');
      const hd = el('thead'); const hr = el('tr');
      [['Bulan', ''], ['Iuran', 'jr'], ['Jumlah', 'jr'], ['Keterangan', ''], ['Verifikasi', 'vr']].forEach(function (h) { hr.append(el('th', h[1], h[0])); });
      hd.append(hr);
      const tb = el('tbody');
      rows.forEach(function (r) {
        const tr = el('tr', r.st);
        tr.append(el('td', 'b', r.bulan), el('td', 'i', r.iur), el('td', 'j' + (r.jml === '–' ? ' nol' : ''), r.jml), el('td', 'k', r.kej));
        const tv = el('td', 'v');
        if (r.st === 'ok') {
          const pil = el('span', 'iks-kpil'); pil.title = 'Tercatat di Sistem';
          pil.append(el('i', '', '✓'), el('em', '', 'Tercatat di Sistem'));
          tv.append(pil);
        }
        tr.append(tv);
        tb.append(tr);
      });
      t.append(hd, tb); wrap.append(t);
      const key = el('p', 'iks-kkey', '✓ = Tercatat di Sistem');
      const foot = el('div', 'iks-kfoot'); foot.append(el('span', '', 'Data mengikuti Laporan IKS'), el('span', '', stamp));
      card.append(head, wrap, key, foot);

      const aksi = el('div', 'iks-kact');
      const nm = inisialJudul(jenis) + ' - ' + o.nama.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + ' - ' + thn;
      const bp = el('button', 'btn btn-primary', 'Unduh PDF'); bp.type = 'button';
      const bj = el('button', 'btn', 'Unduh JPEG'); bj.type = 'button';
      const buatKanvas = function () {
        return Promise.all([muatLogo(), document.fonts && document.fonts.ready ? document.fonts.ready : null]).then(function (r) {
          const cv = document.createElement('canvas');
          gambarKartu(cv, jenis, o.nama, thn, rows, stamp, r[0]);
          return new Promise(function (ok) { cv.toBlob(function (b) { ok({ blob: b, w: cv.width, h: cv.height }); }, 'image/jpeg', 0.93); });
        });
      };
      bj.addEventListener('click', function () { buatKanvas().then(function (k) { if (k.blob) unduh(k.blob, nm + '.jpg'); }); });
      bp.addEventListener('click', function () {
        buatKanvas().then(function (k) {
          if (!k.blob) return;
          return k.blob.arrayBuffer().then(function (ab) { unduh(buatPdf(new Uint8Array(ab), k.w, k.h), nm + '.pdf'); });
        });
      });
      aksi.append(bp, bj);
      holder.replaceChildren(card, aksi);
    }
    gambar();
    return c;
  }

  let data = null;
  function draw() {
    const d = data;
    if (!d) return;
    $('dhead').hidden = false;
    $('dtitle').textContent = 'Laporan IKS';
    const desc = $('ddesc');
    const ref = el('button', 'icon-btn sm iks-reload'); ref.type = 'button';
    ref.setAttribute('aria-label', 'Muat ulang'); ref.append(App.svg('refresh'));
    ref.addEventListener('click', function () { load(false, ref); });
    const stamp = el('div', 'iks-stamp');
    stamp.append(el('span', '', 'Diperbarui ' + d.diperbarui.slice(8, 10) + '/' + d.diperbarui.slice(5, 7) + ' ' + d.diperbarui.slice(11, 16) + '.'), ref);
    desc.replaceChildren(el('div', '', 'Iuran Kesetiakawanan Sosial dan Pensiun.'), stamp);

    const tabs = el('div', 'iks-tabs'); tabs.setAttribute('role', 'tablist');
    [['sosial', 'Sosial'], ['pensiun', 'Pensiun'], ['rincian', 'Rincian Keuangan']].forEach(function (t) {
      const b = el('button', 'iks-tab', t[1]); b.type = 'button'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', state.tab === t[0] ? 'true' : 'false');
      b.addEventListener('click', function () { if (state.tab !== t[0]) { state.tab = t[0]; state.q = ''; state.reset = true; draw(); } });
      tabs.append(b);
    });
    const sheet = stage.querySelector('.iks-sheet');
    const pos = sheet && !state.reset ? { l: sheet.scrollLeft, t: sheet.scrollTop } : null;
    state.reset = false;
    const frag = document.createDocumentFragment();
    const daftar = pastikanBulan(d);
    frag.append(tabs, state.tab === 'rincian' ? rincianView(d) : tabelView(d[state.tab], daftar, state.tab === 'pensiun'));
    stage.replaceChildren(frag);
    const baru = stage.querySelector('.iks-sheet');
    if (pos && baru) { baru.scrollLeft = pos.l; baru.scrollTop = pos.t; }
  }

  // ── Pengambilan data + password ──
  async function fetchIks(first, btn) {
    const quiet = { silent: !first && !btn };
    const pw = App.sandi.get('iks', KEY);
    if (pw) {
      try {
        const r = await App.post({ action: 'iks', sandi: pw }, quiet);
        if (!r.terkunci && !r.belum_dibuka) return r;
      } catch (e) {
        if (e.code !== 'BADPASS') throw e;
        App.sandi.set('iks', KEY, '');
      }
    }
    const d = await App.post({ action: 'iks' }, quiet);
    if (d.belum_dibuka) return d;
    if (!d.terkunci) return d;
    clearInterval(timer);
    if (first) App.splash.hide(300);
    $('dhead').hidden = true;
    const ask = function () {
      App.askPassword({
        title: 'Laporan IKS',
        text: 'Laporan ini dikunci. Masukkan password yang diberikan kepada anggota.',
        submit: async function (p) {
          await App.post({ action: 'iks', sandi: p });
          App.sandi.set('iks', KEY, p);
          load(true);
        }
      });
    };
    const c = note('Laporan IKS', 'Laporan ini hanya untuk anggota. Minta password kepada pengurus.');
    const b = el('button', 'btn btn-primary', 'Masukkan password'); b.type = 'button';
    b.addEventListener('click', ask);
    c.append(b);
    stage.replaceChildren(c);
    last = '';
    if (first) ask();
    return null;
  }

  async function load(first, btn) {
    if (btn) btn.classList.add('is-busy');
    try {
      const d = await fetchIks(first, btn);
      if (!d) return;
      if (d.belum_dibuka) {
        if (first) App.splash.hide(400);
        $('dhead').hidden = true;
        stage.replaceChildren(note('Laporan belum dibuka.', 'Pengurus belum membuka laporan ini. Silakan coba lagi nanti.'));
        return;
      }
      const s = JSON.stringify(d);
      if (s !== last) { last = s; data = d; draw(); }
      if (first) App.splash.hide(1000);
      clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden) load(false); }, 60000);
    } catch (e) {
      if (first) App.splash.hide(400);
      if (!last) {
        $('dhead').hidden = true;
        stage.replaceChildren(note('Laporan belum bisa dimuat.', e.message, true));
      }
    } finally {
      if (btn) btn.classList.remove('is-busy');
    }
  }

  load(true);
})();
