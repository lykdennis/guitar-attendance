/* 資料層。
   DemoStore —— config 留空時用：localStorage + 假學生，試 UI 同計數。
   SupabaseStore —— config 填咗時用：老師登入後讀寫自己嘅
            students/lessons/settlements/settings；學生版用 token call
            RPC get_student_view 攞公開 payload（冇學費／備註）。
   注意：demo 入面 token 係明文存 localStorage，純粹試用；
        真版資料庫只存 token 嘅 SHA-256 hash（見 supabase/schema.sql）。 */
(function (root) {
  'use strict';
  var KEY = 'guitar-attendance-demo-v4';

  function fmtLocal(t) {
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' +
      String(t.getDate()).padStart(2, '0');
  }
  function d(offsetDays) {
    var t = new Date(); t.setDate(t.getDate() + offsetDays);
    return fmtLocal(t);
  }
  function md(monthOffset, day) {
    var t = new Date(); t.setDate(1); t.setMonth(t.getMonth() + monthOffset);
    var last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    t.setDate(Math.min(day, last));
    return fmtLocal(t);
  }
  function ym(monthOffset) { return md(monthOffset, 1).slice(0, 7); }
  function uid(p) { return p + Math.random().toString(36).slice(2, 9); }
  function lesson(studentId, date, start, end, status, extra) {
    var l = { id: uid('l'), studentId: studentId, date: date, start: start, end: end, status: status };
    if (extra) Object.assign(l, extra);
    return l;
  }

  function seed() {
    var students = [
      { id: 's-ming', name: '阿明（示範）', type: 'term', defaultDuration: 45,
        feePerLesson: 350, feeRemarks: '示範備註：一期 $1400', token: 'demo-ming',
        linkEnabled: true, archived: false, initialMakeupMinutes: 0, initialCarry: 0 },
      { id: 's-mei', name: '小美（示範）', type: 'monthly', defaultDuration: 60,
        feePerLesson: 400, feeRemarks: '示範備註：按月預收', token: 'demo-mei',
        linkEnabled: true, archived: false, initialMakeupMinutes: 0, initialCarry: 0 },
      { id: 's-group', name: '星期六小組（示範）', type: 'group', defaultDuration: 60,
        feePerLesson: null, feeRemarks: '示範備註：按月同負責人結算', token: 'demo-group',
        linkEnabled: true, archived: false, initialMakeupMinutes: 0, initialCarry: 0 }
    ];
    var lessons = [];

    // 阿明（按期）：第 1、2 期已完成，第 3 期已上 3 堂，今日係第 3 期第 4 堂，
    // 要收第 4 期學費；第 3 期第 2 堂拆開補時，尚欠補 30 分鐘。
    for (var i = 0; i < 11; i++) {
      var st = 'completed', extra = null, end = '16:45';
      if (i === 9) { st = 'makeup_pending'; extra = { makeupMinutes: 45 }; }
      if (i === 10) { extra = { makeupTagMinutes: 15 }; end = '17:00'; }
      lessons.push(lesson('s-ming', d(-77 + i * 7), '16:00', end, st, extra));
    }
    lessons.push(lesson('s-ming', d(0), '16:00', '17:00', 'scheduled', { makeupTagMinutes: 15 }));
    lessons.push(lesson('s-ming', d(7), '16:00', '16:45', 'scheduled', { makeupTagMinutes: 15 }));

    // 小美（按月）：而家第 3 個月。
    // 第 1 個月預繳 4、上 3、撥 1；第 2 個月排 4、扣撥堂只交 3、上 3 再撥 1；
    // 第 3 個月排 5、扣撥堂需交 4（未交），已上 2、撥走 1、仲有 2 堂未上。
    [[-2, [3, 10, 24], [17]], [-1, [3, 10, 24], [17]], [0, [3, 10], [17]]].forEach(function (row) {
      row[1].forEach(function (day) {
        lessons.push(lesson('s-mei', md(row[0], day), '19:00', '20:00', 'completed'));
      });
      row[2].forEach(function (day) {
        lessons.push(lesson('s-mei', md(row[0], day), '19:00', '20:00', 'carried'));
      });
    });
    lessons.push(lesson('s-mei', md(0, 26), '19:00', '20:00', 'scheduled'));
    lessons.push(lesson('s-mei', md(0, 30), '19:00', '20:00', 'scheduled'));

    // 星期六小組：上咗 3 個月堂（4 堂、5 堂、今個月暫時 3 堂），下一堂已約。
    [[-2, [7, 14, 21, 28]], [-1, [4, 11, 18, 25, 28]], [0, [6, 13, 20]]].forEach(function (row) {
      row[1].forEach(function (day) {
        lessons.push(lesson('s-group', md(row[0], day), '14:00', '15:00', 'completed'));
      });
    });
    lessons.push(lesson('s-group', md(0, 27), '14:00', '15:00', 'scheduled'));

    var settlements = [
      { id: uid('p'), studentId: 's-ming', kind: 'term', period: '2', dueLessons: 4, amount: 1400, paid: true, paidDate: d(-56), locked: true },
      { id: uid('p'), studentId: 's-ming', kind: 'term', period: '3', dueLessons: 4, amount: 1400, paid: true, paidDate: d(-28), locked: true },
      { id: uid('p'), studentId: 's-mei', kind: 'month', period: ym(-2), dueLessons: 4, carryApplied: 0, amount: 1600, paid: true, paidDate: md(-2, 1), locked: true },
      { id: uid('p'), studentId: 's-mei', kind: 'month', period: ym(-1), dueLessons: 3, carryApplied: 1, amount: 1200, paid: true, paidDate: md(-1, 1), locked: true },
      { id: uid('p'), studentId: 's-mei', kind: 'month', period: ym(0), dueLessons: 4, carryApplied: 1, paid: false, paidDate: null, locked: false }
    ];
    return {
      students: students, lessons: lessons, settlements: settlements,
      notes: [{ id: uid('n'), studentId: 's-ming', month: ym(0), note: '示範：今個月集中練掃弦節奏。' }],
      settings: { paymentLink: 'https://example.invalid/payme-demo' }
    };
  }

  var DemoStore = {
    mode: 'demo',
    load: function () {
      try {
        var raw = localStorage.getItem(KEY);
        if (raw) return JSON.parse(raw);
      } catch (e) { /* fall through to seed */ }
      var s = seed(); this.save(s); return s;
    },
    save: function (state) {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    },
    reset: function () { var s = seed(); this.save(s); return s; }
  };

  /* ---------- Phase 2：Supabase 真同步 ----------
     用 REST 直接 call（唔使外部 library）：
     - 每個 request 都帶 apikey header = publishable key。
     - publishable key 唔係 JWT，絕對唔可以當 Authorization Bearer 用；
       老師登入後 Authorization 先帶用戶自己嘅 JWT，學生版唔帶 Authorization。
     - 學生 token 明文只存喺老師部機 localStorage（key: TOKENS_KEY），
       資料庫只存 SHA-256 hash（RPC set_student_token）。換機／清瀏覽器資料後
       舊連結仍然有效，但老師版複製唔到，要重新產生先有新連結可複製。 */
  var SESSION_KEY = 'guitar-attendance-session';
  var TOKENS_KEY = 'guitar-attendance-tokens';
  var cfg = (typeof window !== 'undefined' && window.APP_CONFIG) || {};
  var BASE = (cfg.supabaseUrl || '').replace(/\/$/, '');
  var APIKEY = cfg.supabaseAnonKey || '';

  function lsGet(key) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
    catch (e) { return null; }
  }
  function lsSet(key, val) {
    try {
      if (val == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }
  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.from(b, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' +
      h.slice(16, 20) + '-' + h.slice(20);
  }
  function generateToken() {
    // 12 位英數字隨機碼（62^12 ≈ 3×10^21 種組合，估唔中），link 短好多
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    var b = new Uint8Array(12), out = '';
    crypto.getRandomValues(b);
    b.forEach(function (x) { out += chars[x % chars.length]; });
    return out;
  }

  /* ---------- DB row <-> app shape mapping ---------- */
  function studentFromRow(r, tokens) {
    return {
      id: r.id, name: r.display_name, type: r.billing_mode,
      defaultDuration: r.default_duration,
      defaultStart: r.default_start_time ? String(r.default_start_time).slice(0, 5) : null,
      feePerLesson: r.fee_per_lesson == null ? null : +r.fee_per_lesson,
      feeRemarks: r.fee_remarks || '',
      token: r.token_plain || (tokens && tokens[r.id]) || null,
      _tokenInDb: !!r.token_plain,
      linkEnabled: !!r.link_enabled, archived: !!r.archived,
      initialMakeupMinutes: r.initial_makeup_minutes || 0,
      initialCarry: r.initial_carry || 0
    };
  }
  function studentToRow(s, ownerId) {
    return {
      id: s.id, owner_id: ownerId, display_name: s.name, billing_mode: s.type,
      default_duration: s.defaultDuration || 45,
      default_start_time: s.defaultStart || null,
      fee_per_lesson: s.feePerLesson == null ? null : s.feePerLesson,
      fee_remarks: s.feeRemarks || null,
      link_enabled: s.linkEnabled !== false, archived: !!s.archived,
      initial_makeup_minutes: s.initialMakeupMinutes || 0,
      initial_carry: s.initialCarry || 0
    };
  }
  function lessonFromRow(r) {
    return {
      id: r.id, studentId: r.student_id, date: r.lesson_date,
      start: String(r.start_time).slice(0, 5), end: String(r.end_time).slice(0, 5),
      status: r.status, makeupMinutes: r.makeup_minutes || 0,
      makeupTagMinutes: r.makeup_tag_minutes || 0,
      rescheduledFrom: r.rescheduled_from || null
    };
  }
  function lessonToRow(l) {
    return {
      id: l.id, student_id: l.studentId, lesson_date: l.date,
      start_time: l.start, end_time: l.end, status: l.status,
      makeup_minutes: l.makeupMinutes || 0,
      makeup_tag_minutes: l.makeupTagMinutes || 0,
      rescheduled_from: l.rescheduledFrom || null
    };
  }
  function settlementFromRow(r) {
    return {
      id: r.id, studentId: r.student_id, kind: r.kind, period: r.period,
      dueLessons: r.due_lessons || 0, carryApplied: r.carry_applied || 0,
      amount: r.amount == null ? null : +r.amount,
      periodFrom: r.period_from || null, periodTo: r.period_to || null,
      paid: !!r.paid, paidDate: r.paid_date || null, locked: !!r.locked
    };
  }
  function settlementToRow(x) {
    return {
      id: x.id, student_id: x.studentId, kind: x.kind, period: String(x.period),
      due_lessons: x.dueLessons || 0, carry_applied: x.carryApplied || 0,
      amount: x.amount == null ? null : x.amount,
      period_from: x.periodFrom || null, period_to: x.periodTo || null,
      paid: !!x.paid, paid_date: x.paidDate || null, locked: !!x.locked
    };
  }
  function noteFromRow(r) {
    return { id: r.id, studentId: r.student_id, month: r.month, note: r.note || '' };
  }
  function noteToRow(n) {
    return { id: n.id, student_id: n.studentId, month: n.month, note: n.note || '' };
  }
  /* get_student_view RPC payload -> app state（學生版渲染用，冇學費／備註） */
  function stateFromStudentPayload(p, token) {
    var sid = 'student-view';
    return {
      students: [{
        id: sid, name: p.name, type: p.type, defaultDuration: 45,
        feePerLesson: null, feeRemarks: '', token: token,
        linkEnabled: true, archived: false,
        initialMakeupMinutes: p.initialMakeupMinutes || 0,
        initialCarry: p.initialCarry || 0
      }],
      lessons: (p.lessons || []).map(function (l, i) {
        return {
          id: 'sv-' + i, studentId: sid, date: l.date,
          start: String(l.start).slice(0, 5), end: String(l.end).slice(0, 5),
          status: l.status, makeupMinutes: l.makeupMinutes || 0,
          makeupTagMinutes: l.makeupTagMinutes || 0,
          rescheduledFrom: l.rescheduledFrom || null
        };
      }),
      settlements: (p.settlements || []).map(function (x, i) {
        return {
          id: 'svp-' + i, studentId: sid, kind: x.kind, period: x.period,
          dueLessons: x.dueLessons || 0, carryApplied: x.carryApplied || 0,
          paid: !!x.paid, paidDate: x.paidDate || null, locked: !!x.paid
        };
      }),
      notes: (p.notes || []).map(function (n, i) {
        return { id: 'svn-' + i, studentId: sid, month: n.month, note: n.note || '' };
      }),
      settings: { paymentLink: p.paymentLink || '', fpsId: p.fpsId || '' }
    };
  }

  function httpError(status, body) {
    var msg = (body && (body.message || body.msg || body.error_description || body.error)) ||
      ('HTTP ' + status);
    var e = new Error(msg);
    e.status = status;
    e.code = body && body.code;
    return e;
  }

  var SupabaseStore = {
    mode: 'supabase',
    _queue: Promise.resolve(),
    _pending: 0,
    _lastSynced: null,      // 上次成功同步嘅 state 快照（計刪除用）
    _syncedTokens: {},      // 已寫入資料庫 hash 嘅 token

    session: function () { return lsGet(SESSION_KEY); },
    hasPending: function () { return this._pending > 0; },

    _fetch: function (path, opts) {
      opts = opts || {};
      var headers = { 'apikey': APIKEY };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      if (opts.prefer) headers['Prefer'] = opts.prefer;
      if (opts.auth) {
        var s = this.session();
        if (s && s.access_token) headers['Authorization'] = 'Bearer ' + s.access_token;
      }
      return fetch(BASE + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
      }).then(function (res) {
        return res.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) {}
          if (!res.ok) throw httpError(res.status, body);
          return body;
        });
      });
    },

    _storeSession: function (data, email) {
      var s = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
        user_id: data.user && data.user.id,
        email: (data.user && data.user.email) || email || ''
      };
      lsSet(SESSION_KEY, s);
      return s;
    },

    login: function (email, password) {
      var self = this;
      return this._fetch('/auth/v1/token?grant_type=password', {
        method: 'POST', body: { email: email, password: password }
      }).then(function (data) { return self._storeSession(data, email); });
    },

    logout: function () {
      var self = this;
      var done = function () { lsSet(SESSION_KEY, null); self._lastSynced = null; };
      return this._fetch('/auth/v1/logout', { method: 'POST', auth: true, body: {} })
        .then(done, done);
    },

    /* session 過期就用 refresh token 換新；失敗 = 要重新登入 */
    ensureSession: function () {
      var s = this.session();
      if (!s) return Promise.resolve(null);
      if (s.expires_at - Math.floor(Date.now() / 1000) > 60) return Promise.resolve(s);
      var self = this;
      return this._fetch('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: { refresh_token: s.refresh_token }
      }).then(function (data) {
        return self._storeSession(data, s.email);
      }, function () {
        lsSet(SESSION_KEY, null);
        return null;
      });
    },

    loadTeacher: function () {
      var self = this;
      return this.ensureSession().then(function (s) {
        if (!s) { var e = new Error('未登入'); e.code = 'NO_SESSION'; throw e; }
        var q = function (table, order) {
          return self._fetch('/rest/v1/' + table + '?select=*' +
            (order ? '&order=' + order : ''), { auth: true });
        };
        return Promise.all([
          q('students', 'created_at.asc'),
          q('lessons', 'lesson_date.asc,start_time.asc'),
          q('settlements', 'period.asc'),
          q('settings'),
          q('monthly_notes', 'month.asc')
        ]).then(function (r) {
          var tokens = lsGet(TOKENS_KEY) || {};
          var state = {
            students: r[0].map(function (row) { return studentFromRow(row, tokens); }),
            lessons: r[1].map(lessonFromRow),
            settlements: r[2].map(settlementFromRow),
            notes: (r[4] || []).map(noteFromRow),
            settings: { paymentLink: (r[3][0] && r[3][0].payment_link) || '', fpsId: (r[3][0] && r[3][0].fps_id) || '' }
          };
          self._lastSynced = JSON.parse(JSON.stringify(state));
          self._syncedTokens = {};
          state.students.forEach(function (st) {
            if (st.token && st._tokenInDb) self._syncedTokens[st.id] = st.token;
          });
          return state;
        });
      });
    },

    /* save(state)：排隊同步，唔會同時飛幾個 request 撞埋。
       失敗會 reject，app 要彈 alert；下次 save 會成份再試（同 _lastSynced 計差異）。 */
    save: function (state) {
      var snapshot = JSON.parse(JSON.stringify(state));
      var self = this;
      this._pending++;
      var run = function () { return self._sync(snapshot); };
      var p = this._queue.then(run, run);
      this._queue = p.then(function () {}, function () {});
      return p.then(function (v) { self._pending--; return v; },
                    function (e) { self._pending--; throw e; });
    },

    _sync: function (state) {
      var self = this;
      return this.ensureSession().then(function (s) {
        if (!s) { var e = new Error('登入已過期，請重新登入'); e.code = 'NO_SESSION'; throw e; }
        var ownerId = s.user_id;
        var upsert = function (table, rows) {
          if (!rows.length) return Promise.resolve();
          return self._fetch('/rest/v1/' + table + '?on_conflict=id', {
            method: 'POST', auth: true,
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: rows
          });
        };
        var del = function (table, ids) {
          if (!ids.length) return Promise.resolve();
          return self._fetch('/rest/v1/' + table + '?id=in.(' + ids.join(',') + ')', {
            method: 'DELETE', auth: true, prefer: 'return=minimal'
          });
        };
        var removedIds = function (before, after) {
          var keep = {};
          after.forEach(function (x) { keep[x.id] = 1; });
          return (before || []).filter(function (x) { return !keep[x.id]; })
            .map(function (x) { return x.id; });
        };
        var prev = self._lastSynced || { students: [], lessons: [], settlements: [], notes: [] };

        // 先 upsert 學生（課堂／結算 FK 指向學生），再 upsert 子表同設定，最後先刪走移除咗嘅
        return upsert('students', state.students.map(function (st) {
          return studentToRow(st, ownerId);
        })).then(function () {
          return Promise.all([
            upsert('lessons', state.lessons.map(lessonToRow)),
            upsert('settlements', state.settlements.map(settlementToRow)),
            upsert('monthly_notes', (state.notes || []).map(noteToRow)),
            self._fetch('/rest/v1/settings?on_conflict=owner_id', {
              method: 'POST', auth: true,
              prefer: 'resolution=merge-duplicates,return=minimal',
              body: [{ owner_id: ownerId, payment_link: state.settings.paymentLink || null, fps_id: state.settings.fpsId || null }]
            })
          ]);
        }).then(function () {
          return Promise.all([
            del('lessons', removedIds(prev.lessons, state.lessons)),
            del('settlements', removedIds(prev.settlements, state.settlements)),
            del('monthly_notes', removedIds(prev.notes, state.notes || []))
          ]);
        }).then(function () {
          return del('students', removedIds(prev.students, state.students));
        }).then(function () {
          // 新／改咗嘅 token：call RPC 將 hash 寫入資料庫（明文唔離開呢部機）
          var jobs = state.students.filter(function (st) {
            return st.token && self._syncedTokens[st.id] !== st.token;
          }).map(function (st) {
            return self._fetch('/rest/v1/rpc/set_student_token', {
              method: 'POST', auth: true,
              body: { p_student_id: st.id, p_token: st.token }
            }).then(function () { self._syncedTokens[st.id] = st.token; });
          });
          return Promise.all(jobs);
        }).then(function () {
          // 明文 token 只存老師部機
          var tokens = {};
          state.students.forEach(function (st) { if (st.token) tokens[st.id] = st.token; });
          lsSet(TOKENS_KEY, tokens);
          self._lastSynced = JSON.parse(JSON.stringify(state));
        });
      });
    },

    /* 學生版：只帶 apikey，唔帶 Authorization（publishable key 唔係 JWT） */
    fetchStudent: function (token) {
      return this._fetch('/rest/v1/rpc/get_student_view', {
        method: 'POST', body: { p_token: token }
      });
    },

    reset: function () { throw new Error('真版唔可以重設資料'); }
  };

  root.DataLayer = (cfg.supabaseUrl && cfg.supabaseAnonKey) ? SupabaseStore : DemoStore;
  root.DataLayer.uid = function (p) {
    return root.DataLayer.mode === 'supabase' ? uuid() : uid(p);
  };
  root.DataLayer.generateToken = generateToken;
  root.DataLayer._map = {
    studentFromRow: studentFromRow, studentToRow: studentToRow,
    lessonFromRow: lessonFromRow, lessonToRow: lessonToRow,
    settlementFromRow: settlementFromRow, settlementToRow: settlementToRow,
    stateFromStudentPayload: stateFromStudentPayload
  };
})(window);
