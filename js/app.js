/* 結他上堂點名 — 老師版 + 學生版（demo / Supabase 真同步共用介面） */
(function () {
  'use strict';
  var L = window.Logic, store = window.DataLayer;
  var state = { students: [], lessons: [], settlements: [], settings: { paymentLink: '' } };
  var app = document.getElementById('app');
  var layersEl = document.getElementById('layers');

  var STATUS = {
    scheduled: '已預約', completed: '已上', rescheduled: '改期',
    counted_absence: '缺席照計', makeup_pending: '待補時', carried: '撥入下月'
  };
  var TYPE = { term: '按期', monthly: '按月', group: '小組' };
  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var currentTab = 'students';           // students | calendar | settlement | settings
  var calMode = 'week';                  // week | month
  var calAnchor = null;                  // 日曆而家睇緊邊日（預設今日）
  var settleMonth = null;                // 結算頁月份 YYYY-MM（預設今個月）

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function todayStr() {
    var t = new Date();
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' +
      String(t.getDate()).padStart(2, '0');
  }
  function fmtDate(ds) {
    var p = ds.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return (+p[1]) + '月' + (+p[2]) + '日（週' + WEEK[dt.getDay()] + '）';
  }
  function fmtLesson(l) { return fmtDate(l.date) + ' ' + l.start + '–' + l.end; }
  function fmtMoney(v) {
    if (v == null) return '—';
    return '$' + Number(v).toLocaleString('en-HK', { maximumFractionDigits: 2 });
  }
  function parseDate(ds) { var p = ds.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function dateStr(dt) {
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getDate()).padStart(2, '0');
  }
  function shiftDate(ds, days) { var dt = parseDate(ds); dt.setDate(dt.getDate() + days); return dateStr(dt); }
  function mondayOf(ds) {
    var dt = parseDate(ds);
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
    return dateStr(dt);
  }
  function shiftMonth(ym, delta) {
    var p = ym.split('-'), dt = new Date(+p[0], +p[1] - 1 + delta, 1);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
  }
  function mins(hhmm) { var p = (hhmm || '0:0').split(':'); return (+p[0]) * 60 + (+p[1]); }
  function save() {
    if (store.mode !== 'supabase') { store.save(state); return; }
    store.save(state).catch(function (e) {
      alert('同步失敗：' + (e && e.message ? e.message : e) +
        '\n改動未儲存到雲端，請檢查網絡，唔好熄頁面；再做任何改動會自動重試。');
    });
  }
  function notesOf(studentId) {
    return (state.notes || []).filter(function (n) { return n.studentId === studentId && n.note; })
      .sort(function (a, b) { return a.month < b.month ? -1 : 1; });
  }
  function monthLabel(ym) {
    var p = ym.split('-'); return (+p[0]) + '年' + (+p[1]) + '月';
  }
  function pastNotesHtml(studentId, curMonth) {
    var past = notesOf(studentId).filter(function (n) { return n.month !== curMonth; }).reverse();
    if (!past.length) return '';
    return '<details style="margin-top:8px"><summary class="sub">過往備註（' + past.length + '）</summary>' +
      past.map(function (n) {
        return '<div class="sub" style="margin-top:6px"><b>' + monthLabel(n.month) + '</b><br>' +
          esc(n.note).replace(/\n/g, '<br>') + '</div>';
      }).join('') + '</details>';
  }
  function studentById(id) { return state.students.filter(function (s) { return s.id === id; })[0]; }
  function addMinutes(hhmm, mins) {
    var p = hhmm.split(':'), t = (+p[0]) * 60 + (+p[1]) + mins;
    return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }

  /* ---------- 彈出層：電話返回鍵關最上層 ---------- */
  var layerStack = [];
  function openLayer(html) {
    var el = document.createElement('div');
    el.className = 'layer';
    el.innerHTML = '<div class="sheet">' + html + '</div>';
    el.addEventListener('click', function (e) { if (e.target === el) closeLayer(); });
    layersEl.appendChild(el);
    layerStack.push(el);
    history.pushState({ layer: layerStack.length }, '');
    return el;
  }
  // 程式主動關層：即時移除，唔行 history.back()（非同步會同緊接住開嘅新層撞，
  // 令層同 history 對唔上，返回鍵就會直接退出 app）。當前 history entry 標記作廢，
  // 之後㩒返回鍵先逐層關，冇層先退出。
  function closeLayer() {
    var el = layerStack.pop();
    if (!el) return;
    el.remove();
    try { history.replaceState({ layer: 0 }, ''); } catch (e) {}
  }
  window.addEventListener('popstate', function () {
    var el = layerStack.pop();
    if (el) el.remove();
  });

  /* ---------- 學生版 ---------- */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'fps-copy') {
      var txt = e.target.parentNode.querySelector('b').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () {
        e.target.textContent = '已複製';
      });
    }
  });
  function renderStudent(student) {
    document.body.classList.remove('teacher');
    document.getElementById('mode-badge').textContent = '學生版';
    var p = L.studentPayload(student, state.lessons, state.settlements, state.settings, todayStr());
    try { localStorage.setItem('student-cache-' + student.token, JSON.stringify(p)); } catch (e) {}
    var h = '<div class="card"><div class="name">' + esc(p.name) + '</div>';
    if (p.nextLesson) {
      h += '<div class="sub">下一堂</div><div class="big-next">' + fmtLesson(p.nextLesson) + '</div>';
      if (p.nextLesson.makeupTagMinutes) h += '<span class="badge warn">含補時 ' + p.nextLesson.makeupTagMinutes + ' 分鐘</span>';
    } else h += '<div class="big-next">未約下一堂</div>';
    h += '</div>';

    if (p.feeDue) {
      h += '<div class="card alert-card"><div class="row"><span class="name">學費提示</span>' +
        '<span class="badge due">' + (p.type === 'monthly' ? (p.dueIsNextMonth ? '下月學費' : '本月學費') : '下一期學費') +
        '：' + p.dueLessons + ' 堂</span></div>';
      if (p.paymentLink) h += '<a class="paylink" href="' + esc(p.paymentLink) + '" target="_blank" rel="noopener">PayMe 過數</a>';
      if (p.fpsId) h += '<div class="fpsrow"><span>FPS 識別碼：<b>' + esc(p.fpsId) + '</b></span>' +
        '<button class="secondary small" id="fps-copy">複製</button></div>';
      h += '</div>';
    }
    var curMonthS = todayStr().slice(0, 7);
    var curNoteS = notesOf(student.id).filter(function (n) { return n.month === curMonthS; })[0];
    if (curNoteS || pastNotesHtml(student.id, curMonthS)) {
      h += '<div class="card"><div class="sub">本月備註（' + monthLabel(curMonthS) + '）</div>' +
        (curNoteS ? '<div style="margin-top:4px">' + esc(curNoteS.note).replace(/\n/g, '<br>') + '</div>' : '') +
        pastNotesHtml(student.id, curMonthS) + '</div>';
    }
    h += '<div class="card">';
    if (p.type === 'term') {
      var dots = '';
      for (var i = 0; i < 4; i++) dots += '<span class="' + (i < p.inTerm ? 'on' : 'off') + '">●</span>';
      h += '<div class="row"><span>第 ' + p.currentTerm + ' 期</span><span class="dots">' + dots + '</span></div>' +
        '<div class="sub">本期已上 ' + p.inTerm + ' / 4 堂</div>';
    } else if (p.type === 'monthly') {
      var curM = (p.months || []).filter(function (m) { return m.month === todayStr().slice(0, 7); })[0] ||
        (p.months || [])[(p.months || []).length - 1];
      if (curM) {
        h += '<div class="row"><span>本月 ' + curM.month + '</span>' +
          (curM.paid ? '<span class="badge ok">已繳</span>' : '<span class="badge due">待繳</span>') + '</div>' +
          '<div class="sub">' + esc(monthSummaryText(curM)) + '</div>';
      }
      if (p.carryBalance) h += '<div class="sub" style="margin-top:6px">尚有 ' + p.carryBalance + ' 堂已預繳未上（撥堂）</div>';
    } else {
      (p.monthlyCounts || []).forEach(function (m) {
        h += '<div class="row"><span>' + m.month + '</span><span>上咗 ' + m.count + ' 堂</span></div>';
      });
      if (!(p.monthlyCounts || []).length) h += '<div class="sub">未有紀錄</div>';
    }
    if (p.makeupMinutes > 0) h += '<div class="sub" style="margin-top:6px">尚欠補時 ' + p.makeupMinutes + ' 分鐘</div>';
    h += '</div>';

    h += '<h2>上堂紀錄</h2><div class="card">';
    var histLessons = p.type === 'term' ? p.history : p.history.concat(p.upcoming || []);
    h += groupedHistoryHtml(p.type, histLessons, false, studentGroupSummaries(p));
    h += '</div><div class="footer-note">有問題請聯絡老師</div>';
    if (store.mode === 'demo' && location.hash.indexOf('s=') >= 0) {
      h += '<div class="footer-note"><a href="#teacher" id="back-teacher">示範預覽：返回老師版</a></div>';
    }
    app.innerHTML = h;
    var back = document.getElementById('back-teacher');
    if (back) back.addEventListener('click', function (e) {
      e.preventDefault(); location.hash = 'teacher';
    });
  }

  /* 按月摘要一行：交咗幾多堂、撥入、排幾多、已上、撥走、未上、補時 */
  function monthSummaryText(m) {
    var bits = [m.paid ? ('月頭已繳 ' + m.dueLessons + ' 堂學費')
                        : ('學費 ' + m.dueLessons + ' 堂（待繳）')];
    if (m.carryApplied) bits.push('撥入 ' + m.carryApplied + ' 堂');
    bits.push('排 ' + m.scheduledTotal + ' 堂');
    bits.push('已上 ' + m.counted + ' 堂');
    if (m.carriedOut) bits.push('撥走 ' + m.carriedOut + ' 堂');
    if (m.upcoming) bits.push('未上 ' + m.upcoming + ' 堂');
    if (m.makeupPending) bits.push('欠補 ' + m.makeupPending + ' 分鐘');
    if (m.makeupTagged) bits.push('已補時 ' + m.makeupTagged + ' 分鐘');
    return bits.join('・');
  }
  function studentGroupSummaries(p) {
    var map = {};
    if (p.type === 'term') {
      var paid = {};
      (p.termPayments || []).forEach(function (x) { if (x.paid) paid[x.period] = 1; });
      for (var t = 1; t <= p.currentTerm; t++) {
        map['t' + t] = t === 1 ? '已收' : (paid[String(t)] ? '已收' : '未收');
      }
    } else if (p.type === 'monthly') {
      (p.months || []).forEach(function (m) { map[m.month] = monthSummaryText(m); });
    } else {
      (p.monthlyCounts || []).forEach(function (m) { map[m.month] = '上咗 ' + m.count + ' 堂'; });
    }
    return map;
  }

  /* 紀錄分組：按期分第幾期，按月／小組分月份，新至舊；最新一組展開，舊嘅摺疊 */
  function groupedHistoryHtml(type, lessons, clickable, summaries, summaryExtra) {
    var hist = lessons.slice().sort(function (a, b) {
      return a.date === b.date ? ((a.start || '') < (b.start || '') ? -1 : 1)
                              : (a.date < b.date ? -1 : 1);
    });
    if (!hist.length) return '<div class="empty">未有紀錄</div>';
    var groups = [], byKey = {}, counted = 0;
    hist.forEach(function (l) {
      var key, label, meta = '';
      if (type === 'term') {
        if (L.isCounted(l)) counted++;
        var term = Math.max(1, Math.ceil(counted / 4));
        key = 't' + term; label = '第 ' + term + ' 期';
        if (L.isCounted(l)) meta = '第 ' + (((counted - 1) % 4) + 1) + ' 堂';
      } else {
        key = l.date.slice(0, 7); label = key;
      }
      if (!byKey[key]) { byKey[key] = { key: key, label: label, rows: [], counted: 0 }; groups.push(byKey[key]); }
      if (L.isCounted(l)) byKey[key].counted++;
      byKey[key].rows.push({ lesson: l, meta: meta });
    });
    return groups.reverse().map(function (g, gi) {
      var rows = g.rows.reverse().map(function (r) {
        var row = lessonRowHtml(r.lesson, clickable);
        if (r.meta) row = row.replace('</div></div></div>',
          '</div></div><span class="badge grey">' + r.meta + '</span></div>');
        return row;
      }).join('');
      var summary = (summaries && summaries[g.key]) ||
        ('已上 ' + g.counted + ' 堂');
      var extra = summaryExtra ? (summaryExtra[g.key] || '') : '';
      return '<details class="hist-group"' + (gi === 0 ? ' open' : '') + '>' +
        '<summary><span class="hist-label">' + esc(g.label) + '</span>' +
        '<span class="sub">' + esc(summary) + '</span>' + extra + '</summary>' +
        '<div class="hist-rows">' + rows + '</div></details>';
    }).join('');
  }

  function lessonRowHtml(l, clickable) {
    var meta = STATUS[l.status] || l.status;
    if (l.rescheduledFrom) meta += '・原定 ' + fmtDate(l.rescheduledFrom);
    if (l.makeupTagMinutes) meta += '・補時 +' + l.makeupTagMinutes + ' 分鐘';
    if (l.status === 'makeup_pending' && l.makeupMinutes) meta += '・欠補 ' + l.makeupMinutes + ' 分鐘';
    return '<div class="lesson"' + (clickable ? ' data-lesson="' + l.id + '" style="cursor:pointer"' : '') +
      '><div><div class="when">' + fmtLesson(l) + '</div><div class="meta">' + esc(meta) + '</div></div></div>';
  }

  /* ---------- 老師版 ---------- */
  function studentSummary(s) {
    var today = todayStr();
    var next = L.nextLesson(state.lessons, s.id, today);
    var bits = [], badge = '';
    if (s.type === 'term') {
      var ts = L.termState(s, state.lessons, state.settlements, today);
      var dots = '';
      for (var i = 0; i < 4; i++) dots += '<span class="' + (i < ts.inTerm ? 'on' : 'off') + '">●</span>';
      bits.push('第 ' + ts.currentTerm + ' 期 <span class="dots" style="font-size:15px">' + dots + '</span> ' + ts.inTerm + '/4');
      if (ts.feeDue) badge = '<span class="badge due">未收下一期</span>';
    } else if (s.type === 'monthly') {
      var led = L.monthlyLedger(s, state.lessons, state.settlements);
      var cur = led.months.filter(function (m) { return m.month === today.slice(0, 7); })[0];
      bits.push(cur ? ('本月已上 ' + cur.counted + ' 堂') : '本月未排堂');
      if (led.carryBalance) bits.push('撥堂餘額 ' + led.carryBalance + ' 堂');
      var unpaid = led.months.filter(function (m) { return !m.paid && m.dueLessons > 0 && m.month <= today.slice(0, 7); });
      var prep = L.monthlyPrep(s, state.lessons, state.settlements, today);
      if (unpaid.length) badge = '<span class="badge due">未收 ' + unpaid[unpaid.length - 1].dueLessons + ' 堂</span>';
      else if (prep.needsSchedule) badge = '<span class="badge warn">未排下月</span>';
      else if (prep.triggered && prep.next && !prep.next.paid && prep.next.dueLessons > 0)
        badge = '<span class="badge due">下月待收 ' + prep.next.dueLessons + ' 堂</span>';
    } else {
      var counts = L.groupMonthlyCounts(s, state.lessons);
      var last = counts[counts.length - 1];
      bits.push(last ? (last.month + ' 上咗 ' + last.count + ' 堂') : '未有紀錄');
    }
    var makeup = L.makeupBalance(s, state.lessons);
    if (makeup > 0) bits.push('欠補時 ' + makeup + ' 分鐘');
    bits.push(next ? ('下一堂 ' + fmtLesson(next)) : '未約下一堂');
    return { html: bits.join('・'), badge: badge };
  }

  /* ---------- 老師版四分頁 ---------- */
  var TABS = [['students', '學生'], ['calendar', '日曆'],
              ['settlement', '結算'], ['settings', '設定']];
  function tabBarHtml() {
    return '<nav id="tabbar">' + TABS.map(function (t) {
      return '<button data-tab="' + t[0] + '"' +
        (currentTab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>';
    }).join('') + '</nav>';
  }
  function bindTabs() {
    app.querySelectorAll('[data-tab]').forEach(function (el) {
      el.addEventListener('click', function () {
        currentTab = el.dataset.tab; renderTeacher();
      });
    });
  }
  function renderTeacher() {
    document.getElementById('mode-badge').textContent = store.mode === 'demo' ? '示範模式' : '老師版';
    document.body.classList.add('teacher');
    if (!calAnchor) calAnchor = todayStr();
    if (!settleMonth) settleMonth = todayStr().slice(0, 7);
    if (currentTab === 'calendar') renderCalendarTab();
    else if (currentTab === 'settlement') renderSettlementTab();
    else if (currentTab === 'settings') renderSettingsTab();
    else renderStudentsTab();
    bindTabs();
  }

  function renderStudentsTab() {
    var today = todayStr();
    var active = state.students.filter(function (s) { return !s.archived; });
    var archived = state.students.filter(function (s) { return s.archived; });
    // 排序：未約下一堂最上（等跟進約堂），之後跟下一堂日期時間近至遠
    active.sort(function (a, b) {
      var na = L.nextLesson(state.lessons, a.id, today);
      var nb = L.nextLesson(state.lessons, b.id, today);
      if (!na && !nb) return a.name < b.name ? -1 : 1;
      if (!na) return -1;
      if (!nb) return 1;
      var ka = na.date + ' ' + na.start, kb = nb.date + ' ' + nb.start;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    var h = '';

    // 待跟進：待確認（日子已過未 tick）＋未約下一堂
    var pending = state.lessons.filter(function (l) {
      return l.date < today && L.isUpcoming(l) && studentById(l.studentId) && !studentById(l.studentId).archived;
    }).sort(function (a, b) { return (a.date + a.start) < (b.date + b.start) ? -1 : 1; });
    var unscheduled = active.filter(function (s) {
      return !L.nextLesson(state.lessons, s.id, today);
    });
    if (pending.length || unscheduled.length) {
      h += '<h2>待跟進</h2><div class="card alert-card">';
      if (pending.length) {
        h += '<div class="sub" style="font-weight:700">待確認</div>';
        pending.forEach(function (l) {
          h += '<div class="lesson clickable" data-pending="' + l.id + '"><div><div class="when">' +
            esc(studentById(l.studentId).name) + '</div><div class="meta">' + fmtLesson(l) +
            '・' + STATUS[l.status] + '</div></div>' +
            '<button class="small" data-complete="' + l.id + '">已上堂</button></div>';
        });
        h += '<div class="sub">㩒成行可以改狀態（請假／改期／缺席照計）</div>';
      }
      if (unscheduled.length) {
        h += '<div class="sub" style="font-weight:700' + (pending.length ? ';margin-top:10px' : '') + '">未約下一堂</div>';
        unscheduled.forEach(function (s) {
          h += '<div class="lesson clickable" data-student="' + s.id + '"><div><div class="when">' +
            esc(s.name) + '</div><div class="meta">' + TYPE[s.type] + '</div></div>' +
            '<button class="small" data-add-for="' + s.id + '">加堂</button></div>';
        });
      }
      h += '</div>';
    }

    var todayLessons = state.lessons.filter(function (l) {
      return l.date === today && L.isUpcoming(l) && studentById(l.studentId) && !studentById(l.studentId).archived;
    }).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
    h += '<h2>今日課堂</h2><div class="card">';
    if (!todayLessons.length) h += '<div class="empty">今日冇堂</div>';
    todayLessons.forEach(function (l) {
      h += '<div class="lesson"><div><div class="when">' + esc(studentById(l.studentId).name) +
        '</div><div class="meta">' + l.start + '–' + l.end + '</div></div>' +
        '<button class="small" data-complete="' + l.id + '">已上堂</button></div>';
    });
    h += '</div>';

    var alerts = active.map(function (s) { return { s: s, sum: studentSummary(s) }; })
      .filter(function (x) { return x.sum.badge; });
    if (alerts.length) {
      h += '<h2>未收學費</h2>';
      alerts.forEach(function (x) {
        h += '<div class="card alert-card clickable" data-student="' + x.s.id + '"><div class="row">' +
          '<span class="name">' + esc(x.s.name) + '</span>' + x.sum.badge + '</div></div>';
      });
    }

    h += '<h2>學生</h2>';
    active.forEach(function (s) {
      var sum = studentSummary(s);
      h += '<div class="card clickable" data-student="' + s.id + '"><div class="row">' +
        '<span class="name">' + esc(s.name) + '</span>' +
        '<span><span class="badge grey">' + TYPE[s.type] + '</span> ' + sum.badge + '</span></div>' +
        '<div class="sub">' + sum.html + '</div></div>';
    });
    if (!active.length) h += '<div class="card empty">未有學生，㩒下面新增</div>';

    h += '<div class="btnrow"><button id="add-student">＋ 新增學生</button></div>';

    if (archived.length) {
      h += '<h2>已封存</h2>';
      archived.forEach(function (s) {
        h += '<div class="card"><div class="row"><span>' + esc(s.name) + '</span>' +
          '<button class="small secondary" data-restore="' + s.id + '">還原</button></div></div>';
      });
    }
    h += '<div class="footer-note">' + (store.mode === 'demo'
      ? '示範模式：資料只存呢部機，唔好入真學生資料'
      : '已登入：' + esc((store.session() || {}).email || '')) + '</div>';
    app.innerHTML = h + tabBarHtml();

    app.querySelectorAll('[data-student]').forEach(function (el) {
      el.addEventListener('click', function () { openStudentDetail(el.dataset.student); });
    });
    app.querySelectorAll('[data-pending]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        if (e.target.dataset && e.target.dataset.complete) return;
        var l = state.lessons.filter(function (x) { return x.id === el.dataset.pending; })[0];
        if (l) openLessonForm(studentById(l.studentId), l.id);
      });
    });
    app.querySelectorAll('[data-add-for]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        openLessonForm(studentById(el.dataset.addFor), null);
      });
    });
    app.querySelectorAll('[data-complete]').forEach(function (el) {
      el.addEventListener('click', function () {
        var l = state.lessons.filter(function (x) { return x.id === el.dataset.complete; })[0];
        if (l) { l.status = 'completed'; save(); renderTeacher(); }
      });
    });
    app.querySelectorAll('[data-restore]').forEach(function (el) {
      el.addEventListener('click', function () {
        studentById(el.dataset.restore).archived = false; save(); renderTeacher();
      });
    });
    document.getElementById('add-student').addEventListener('click', function () { openStudentForm(null); });
  }

  /* ---------- 日曆分頁 ---------- */
  function calendarLessons() {
    return state.lessons.filter(function (l) {
      var st = studentById(l.studentId);
      return st && !st.archived && l.status !== 'carried';
    });
  }
  function calNavHtml(title) {
    return '<div class="cal-nav"><button class="small secondary" id="cal-prev">‹</button>' +
      '<span class="cal-title">' + esc(title) + '</span>' +
      '<button class="small secondary" id="cal-next">›</button>' +
      '<button class="small secondary" id="cal-today">' +
        (calMode === 'week' ? '回到今週' : '回到今月') + '</button>' +
      '<span class="cal-toggle">' +
      '<button class="small' + (calMode === 'week' ? '' : ' secondary') + '" data-cal-mode="week">週</button>' +
      '<button class="small' + (calMode === 'month' ? '' : ' secondary') + '" data-cal-mode="month">月</button>' +
      '</span></div>';
  }
  function bindCalNav(step) {
    document.getElementById('cal-prev').addEventListener('click', function () { step(-1); renderTeacher(); });
    document.getElementById('cal-next').addEventListener('click', function () { step(1); renderTeacher(); });
    document.getElementById('cal-today').addEventListener('click', function () {
      calAnchor = todayStr(); renderTeacher();
    });
    app.querySelectorAll('[data-cal-mode]').forEach(function (el) {
      el.addEventListener('click', function () { calMode = el.dataset.calMode; renderTeacher(); });
    });
  }
  function renderCalendarTab() {
    if (calMode === 'month') renderCalendarMonth();
    else renderCalendarWeek();
  }
  function renderCalendarWeek() {
    var mon = mondayOf(calAnchor), today = todayStr();
    var days = [];
    for (var i = 0; i < 7; i++) days.push(shiftDate(mon, i));
    var lessons = calendarLessons().filter(function (l) { return days.indexOf(l.date) >= 0; });
    var startHour = 8, endHour = 22;
    lessons.forEach(function (l) {
      startHour = Math.min(startHour, Math.floor(mins(l.start) / 60));
      endHour = Math.max(endHour, Math.ceil(mins(l.end) / 60));
    });
    var HOUR_PX = 48, height = (endHour - startHour) * HOUR_PX;
    var h = calNavHtml(fmtDate(days[0]) + ' – ' + fmtDate(days[6]));
    h += '<div class="cal-scroll"><div class="cal-week">';
    h += '<div class="cal-head cal-gutter"></div>' + days.map(function (d) {
      var dt = parseDate(d);
      return '<div class="cal-head' + (d === today ? ' today' : '') + '">週' + WEEK[dt.getDay()] +
        '<br>' + (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) + '</div>';
    }).join('');
    h += '<div class="cal-times" style="height:' + height + 'px">';
    for (var hr = startHour; hr < endHour; hr++) {
      h += '<div class="cal-time" style="top:' + ((hr - startHour) * HOUR_PX) + 'px">' +
        String(hr).padStart(2, '0') + ':00</div>';
    }
    h += '</div>';
    days.forEach(function (d) {
      h += '<div class="cal-day' + (d === today ? ' today' : '') + '" data-cal-day="' + d +
        '" style="height:' + height + 'px">';
      var dayLessons = lessons.filter(function (l) { return l.date === d; })
        .sort(function (a, b) { return a.start < b.start ? -1 : 1; });
      // 簡單分 lane：撞時間嘅堂並排
      var lanes = [];
      dayLessons.forEach(function (l) {
        var lane = 0;
        while (lanes[lane] && lanes[lane] > mins(l.start)) lane++;
        lanes[lane] = mins(l.end);
        l._lane = lane;
      });
      var laneCount = Math.max(1, lanes.length);
      dayLessons.forEach(function (l) {
        var top = (mins(l.start) - startHour * 60) / 60 * HOUR_PX;
        var hgt = Math.max(22, (mins(l.end) - mins(l.start)) / 60 * HOUR_PX - 2);
        var mark = l.status === 'counted_absence' ? ' 缺席照計'
          : l.status === 'makeup_pending' ? ' 待補時' : '';
        h += '<div class="cal-lesson st-' + l.status + '" data-cal-lesson="' + l.id + '"' +
          ' style="top:' + top + 'px;height:' + hgt + 'px;left:calc(' +
          (l._lane * 100 / laneCount) + '% + 1px);width:calc(' + (100 / laneCount) + '% - 2px)">' +
          '<b>' + esc(studentById(l.studentId).name) + '</b>' +
          '<span>' + l.start + '–' + l.end + mark + '</span></div>';
        delete l._lane;
      });
      h += '</div>';
    });
    h += '</div></div>';
    h += '<div class="footer-note">㩒一堂編輯；㩒空白時間直接加堂</div>';
    app.innerHTML = h + tabBarHtml();
    bindCalNav(function (dir) { calAnchor = shiftDate(calAnchor, dir * 7); });
    app.querySelectorAll('[data-cal-lesson]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var l = state.lessons.filter(function (x) { return x.id === el.dataset.calLesson; })[0];
        if (l) openLessonForm(studentById(l.studentId), l.id);
      });
    });
    app.querySelectorAll('[data-cal-day]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        var rect = el.getBoundingClientRect();
        var minute = startHour * 60 + (e.clientY - rect.top) / HOUR_PX * 60;
        minute = Math.max(0, Math.min(23 * 60 + 45, Math.round(minute / 15) * 15));
        var start = String(Math.floor(minute / 60)).padStart(2, '0') + ':' +
          String(minute % 60).padStart(2, '0');
        var first = state.students.filter(function (x) { return !x.archived; })[0];
        if (!first) { alert('未有學生，請先去學生分頁新增'); return; }
        openLessonForm(first, null, { date: el.dataset.calDay, start: start, studentPicker: true });
      });
    });
  }
  function renderCalendarMonth() {
    var ym = calAnchor.slice(0, 7), today = todayStr();
    var first = ym + '-01';
    var daysInMonth = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
    var offset = (parseDate(first).getDay() + 6) % 7; // 星期一做第一欄
    var byDay = {};
    calendarLessons().forEach(function (l) {
      if (l.date.slice(0, 7) !== ym) return;
      (byDay[l.date] = byDay[l.date] || []).push(l);
    });
    var h = calNavHtml(ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月');
    h += '<div class="cal-month">';
    ['一', '二', '三', '四', '五', '六', '日'].forEach(function (w) {
      h += '<div class="cal-head">週' + w + '</div>';
    });
    for (var i = 0; i < offset; i++) h += '<div class="cal-cell blank"></div>';
    for (var day = 1; day <= daysInMonth; day++) {
      var ds = ym + '-' + String(day).padStart(2, '0');
      var ls = (byDay[ds] || []).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
      h += '<div class="cal-cell' + (ds === today ? ' today' : '') + '" data-cal-month-day="' + ds + '">' +
        '<div class="cal-cell-day">' + day + '</div>' +
        ls.slice(0, 2).map(function (l) {
          return '<div class="cal-cell-name st-' + l.status + '">' +
            esc(studentById(l.studentId).name) + '</div>';
        }).join('') +
        (ls.length > 2 ? '<div class="cal-cell-more">+' + (ls.length - 2) + '</div>' : '') +
        '</div>';
    }
    h += '</div><div class="footer-note">㩒日子睇嗰個星期</div>';
    app.innerHTML = h + tabBarHtml();
    bindCalNav(function (dir) { calAnchor = shiftMonth(ym, dir) + '-01'; });
    app.querySelectorAll('[data-cal-month-day]').forEach(function (el) {
      el.addEventListener('click', function () {
        calAnchor = el.dataset.calMonthDay; calMode = 'week'; renderTeacher();
      });
    });
  }

  /* ---------- 結算分頁 ---------- */
  function renderSettlementTab() {
    var sum = L.monthlySummary(state.students, state.lessons, state.settlements, settleMonth);
    var h = '<div class="cal-nav"><button class="small secondary" id="settle-prev">‹</button>' +
      '<span class="cal-title">' + settleMonth.slice(0, 4) + '年' + (+settleMonth.slice(5, 7)) + '月結算</span>' +
      '<button class="small secondary" id="settle-next">›</button>' +
      '<button class="small secondary" id="settle-today">今個月</button></div>';
    h += '<div class="card"><div class="row"><span>已上 ' + sum.totals.count + ' 堂</span>' +
      '<span>已上堂金額 <b>' + fmtMoney(sum.totals.taughtAmount) + '</b></span></div>' +
      '<div class="row" style="margin-top:6px"><span>實收（按收款日期）</span>' +
      '<span><b>' + fmtMoney(sum.totals.receivedAmount) + '</b></span></div></div>';
    if (!sum.rows.length) h += '<div class="card empty">呢個月冇上堂／收款紀錄</div>';
    sum.rows.forEach(function (r) {
      h += '<div class="card"><div class="row"><span class="name">' + esc(r.name) + '</span>' +
        '<span><span class="badge grey">' + TYPE[r.type] + '</span>' +
        (r.archived ? ' <span class="badge grey">已封存</span>' : '') + '</span></div>' +
        '<div class="sub">已上 ' + r.count + ' 堂' +
        (r.taughtAmount == null
          ? (r.count ? '・未填學費，金額未計入 total' : '')
          : '・已上堂金額 ' + fmtMoney(r.taughtAmount)) +
        '・實收 ' + fmtMoney(r.receivedAmount) +
        (r.unpricedReceipt ? '（有收款未填學費／金額，未計入）' : '') + '</div></div>';
    });
    h += '<div class="footer-note">已上堂金額按上堂月份計；實收按收款日期計，金額係收款當刻快照，之後改學費唔影響。</div>';
    app.innerHTML = h + tabBarHtml();
    document.getElementById('settle-prev').addEventListener('click', function () {
      settleMonth = shiftMonth(settleMonth, -1); renderTeacher();
    });
    document.getElementById('settle-next').addEventListener('click', function () {
      settleMonth = shiftMonth(settleMonth, 1); renderTeacher();
    });
    document.getElementById('settle-today').addEventListener('click', function () {
      settleMonth = todayStr().slice(0, 7); renderTeacher();
    });
  }

  /* ---------- 學生詳情（老師） ---------- */
  function openStudentDetail(id) {
    var s = studentById(id), today = todayStr();
    var sum = studentSummary(s);
    var h = '<h3>' + esc(s.name) + ' <span class="badge grey">' + TYPE[s.type] + '</span> ' + sum.badge + '</h3>' +
      '<div class="sub">' + sum.html + '</div>';
    if (s.feePerLesson != null) h += '<div class="sub">每堂學費（只老師睇）：' + fmtMoney(s.feePerLesson) + '</div>';
    if (s.feeRemarks) h += '<div class="sub">學費備註（只老師睇）：' + esc(s.feeRemarks) + '</div>';
    if (s.type === 'monthly') {
      var prepD = L.monthlyPrep(s, state.lessons, state.settlements, today);
      if (prepD.needsSchedule)
        h += '<div class="sub" style="margin-top:8px"><span class="badge warn">未排下月</span> 今個月就嚟上完，記得排 ' +
          prepD.nextMonth + ' 嘅堂，排好學生版會自動出下月學費提示。</div>';
    }
    h += '<div class="btnrow"><button id="add-lesson">＋ 加課堂</button>' +
      '<button class="secondary" id="copy-link">複製學生連結</button></div>';
    var curMonth = today.slice(0, 7);
    var curNote = (state.notes || []).filter(function (n) {
      return n.studentId === s.id && n.month === curMonth;
    })[0];
    h += '<h2>本月備註（' + monthLabel(curMonth) + '）</h2>' +
      '<textarea id="month-note" rows="3" placeholder="今個月有咩特別事項？學生版都睇到">' +
      esc(curNote ? curNote.note : '') + '</textarea>' +
      '<div class="btnrow"><button class="secondary" id="save-note">儲存備註</button></div>' +
      pastNotesHtml(s.id, curMonth);

    // 收費操作
    if (s.type === 'term') {
      var ts = L.termState(s, state.lessons, state.settlements, today);
      if (ts.feeDue) h += '<div class="btnrow"><button id="pay-term">標記第 ' + ts.duePeriod + ' 期已收</button></div>';
    }

    if (s.type === 'group') {
      var unsettled = L.groupUnsettled(s, state.lessons, state.settlements, null);
      h += '<h2>小組結算</h2><div class="sub">未結算 ' + unsettled.count + ' 堂' +
        (unsettled.amount == null ? '（未填每堂學費）' : '・約 ' + fmtMoney(unsettled.amount)) +
        (unsettled.lastPeriodTo ? '（由 ' + fmtDate(L.addDays(unsettled.lastPeriodTo, 1)) + ' 起計）' : '') +
        '</div><div class="btnrow"><button id="group-settle">結算</button></div>';
      var pastGroup = L.groupSettlements(s, state.settlements).slice().reverse();
      pastGroup.forEach(function (x) {
        h += '<div class="lesson"><div><div class="when">' + fmtDate(x.paidDate || x.period) +
          ' 收 ' + fmtMoney(x.amount) + '</div><div class="meta">涵蓋 ' +
          (x.periodFrom ? fmtDate(x.periodFrom) : '—') + ' – ' +
          (x.periodTo ? fmtDate(x.periodTo) : '—') + '・' + (x.dueLessons || 0) + ' 堂</div></div>' +
          '<button class="small secondary" data-del-group-settle="' + x.id + '">刪除</button></div>';
      });
    }

    var mine = L.lessonsOf(state.lessons, s.id);
    var upcoming = mine.filter(L.isUpcoming);
    var history = mine.filter(function (l) { return !L.isUpcoming(l); });
    h += '<h2>已預約</h2>';
    h += upcoming.length ? upcoming.map(function (l) { return lessonRowHtml(l, true); }).join('') : '<div class="empty">未約下一堂</div>';
    h += '<h2>紀錄</h2>';
    var summaries = {}, summaryExtra = {};
    if (s.type === 'term') {
      var paidT = {};
      state.settlements.forEach(function (x) {
        if (x.studentId === s.id && x.kind === 'term' && x.paid) paidT[x.period] = 1;
      });
      var tsAll = L.termState(s, state.lessons, state.settlements, today);
      for (var t = 1; t <= tsAll.currentTerm; t++) {
        summaries['t' + t] = t === 1 ? '已收' : (paidT[String(t)] ? '已收' : '未收');
      }
    } else if (s.type === 'monthly') {
      L.monthlyLedger(s, state.lessons, state.settlements).months.forEach(function (m) {
        var amount = s.feePerLesson ? '・$' + (m.dueLessons * s.feePerLesson) : '';
        summaries[m.month] = monthSummaryText(m) + amount;
        summaryExtra[m.month] = m.paid
          ? ' <button class="small secondary" data-unsettle="' + m.month + '">解除結算</button>'
          : ' <button class="small" data-settle="' + m.month + '">標記已收</button>';
      });
    } else {
      L.groupMonthlyCounts(s, state.lessons).forEach(function (m) {
        summaries[m.month] = '上咗 ' + m.count + ' 堂';
      });
    }
    var histLessons = s.type === 'term' ? history : mine;
    h += groupedHistoryHtml(s.type, histLessons, true, summaries, summaryExtra);

    var link = s.token
      ? location.origin + location.pathname + '?s=' + encodeURIComponent(s.token) : null;
    h += '<div class="btnrow"><button class="secondary" id="edit-student">編輯學生</button>' +
      '<button class="secondary" id="regen-link">重新產生連結</button></div>' +
      '<div class="btnrow"><button class="secondary" id="toggle-link">' + (s.linkEnabled ? '停用連結' : '啟用連結') + '</button>' +
      '<button class="danger" id="archive-student">封存學生</button></div>' +
      '<div class="btnrow"><button class="secondary" id="close-detail">關閉</button></div>';

    var el = openLayer(h);
    el.querySelectorAll('[data-lesson]').forEach(function (row) {
      row.addEventListener('click', function () { openLessonForm(s, row.dataset.lesson, { fromDetail: true }); });
    });
    el.querySelector('#close-detail').addEventListener('click', closeLayer);
    el.querySelector('#add-lesson').addEventListener('click', function () { openLessonForm(s, null, { fromDetail: true }); });
    el.querySelector('#save-note').addEventListener('click', function () {
      var txt = el.querySelector('#month-note').value.trim();
      state.notes = state.notes || [];
      var existing = state.notes.filter(function (n) {
        return n.studentId === s.id && n.month === curMonth;
      })[0];
      if (existing) {
        if (txt) existing.note = txt;
        else state.notes = state.notes.filter(function (n) { return n.id !== existing.id; });
      } else if (txt) {
        state.notes.push({ id: store.uid('n'), studentId: s.id, month: curMonth, note: txt });
      }
      save(); alert('備註已儲存，學生版會自動更新');
    });
    el.querySelector('#edit-student').addEventListener('click', function () { openStudentForm(s); });
    el.querySelector('#copy-link').addEventListener('click', function () {
      if (!link) {
        alert('呢部機冇儲存呢位學生嘅連結（連結明文只存喺產生嗰部機）。' +
          '㩒下面「重新產生連結」整條新嘅，舊連結會即刻失效，記得俾返新連結學生。');
        return;
      }
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { alert('已複製學生連結'); });
      else prompt('複製學生連結', link);
    });
    el.querySelector('#regen-link').addEventListener('click', function () {
      if (!confirm('重新產生連結？舊連結即刻失效。')) return;
      s.token = store.mode === 'supabase' ? store.generateToken()
        : 'demo-' + Math.random().toString(36).slice(2, 12);
      s.linkEnabled = true;
      save(); closeLayer(); renderTeacher();
      if (store.mode === 'supabase') {
        alert('新連結已產生，舊連結即刻失效。㩒返入學生詳情「複製學生連結」俾學生。');
      }
    });
    el.querySelector('#toggle-link').addEventListener('click', function () {
      s.linkEnabled = !s.linkEnabled; save(); closeLayer(); renderTeacher();
    });
    el.querySelector('#archive-student').addEventListener('click', function () {
      if (!confirm('封存呢個學生？紀錄保留，可以還原。')) return;
      s.archived = true; save(); closeLayer(); renderTeacher();
    });
    var payBtn = el.querySelector('#pay-term');
    if (payBtn) payBtn.addEventListener('click', function () {
      var ts2 = L.termState(s, state.lessons, state.settlements, todayStr());
      state.settlements.push({ id: store.uid('p'), studentId: s.id, kind: 'term',
        period: String(ts2.duePeriod), dueLessons: 4,
        amount: s.feePerLesson == null ? null : 4 * s.feePerLesson,
        paid: true, paidDate: todayStr(), locked: true });
      save(); closeLayer(); renderTeacher();
    });
    el.querySelectorAll('[data-settle]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation();
        var led2 = L.monthlyLedger(s, state.lessons, state.settlements);
        var m = led2.months.filter(function (x) { return x.month === btn.dataset.settle; })[0];
        state.settlements = state.settlements.filter(function (x) {
          return !(x.studentId === s.id && x.kind === 'month' && x.period === m.month);
        });
        state.settlements.push({ id: store.uid('p'), studentId: s.id, kind: 'month', period: m.month,
          dueLessons: m.dueLessons, carryApplied: m.carryApplied,
          amount: s.feePerLesson == null ? null : m.dueLessons * s.feePerLesson,
          paid: true, paidDate: todayStr(), locked: true });
        save(); closeLayer(); renderTeacher();
      });
    });
    var groupSettleBtn = el.querySelector('#group-settle');
    if (groupSettleBtn) groupSettleBtn.addEventListener('click', function () { openGroupSettleForm(s); });
    el.querySelectorAll('[data-del-group-settle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!confirm('刪除呢次小組結算紀錄？嗰批堂會變返未結算。')) return;
        state.settlements = state.settlements.filter(function (x) {
          return x.id !== btn.dataset.delGroupSettle;
        });
        save(); closeLayer(); renderTeacher();
      });
    });
    el.querySelectorAll('[data-unsettle]').forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation();
        if (!confirm('解除 ' + btn.dataset.unsettle + ' 結算？需交堂數會重新計算。')) return;
        state.settlements = state.settlements.filter(function (x) {
          return !(x.studentId === s.id && x.kind === 'month' && x.period === btn.dataset.unsettle);
        });
        save(); closeLayer(); renderTeacher();
      });
    });
  }

  /* ---------- 小組結算表格 ---------- */
  function openGroupSettleForm(s) {
    var h = '<h3>小組結算 — ' + esc(s.name) + '</h3>' +
      '<label>涵蓋至</label><input id="g-to" type="date" value="' + todayStr() + '">' +
      '<div class="sub" id="g-count"></div>' +
      '<label>金額 $（可以改）</label><input id="g-amount" type="number" min="0" step="any">' +
      '<label>收款日期</label><input id="g-paid" type="date" value="' + todayStr() + '">' +
      '<div class="btnrow"><button id="g-save">儲存結算</button>' +
      '<button class="secondary" id="g-cancel">取消</button></div>';
    var el = openLayer(h);
    function refresh() {
      var to = el.querySelector('#g-to').value || todayStr();
      var u = L.groupUnsettled(s, state.lessons, state.settlements, to);
      el.querySelector('#g-count').textContent =
        '未結算 ' + u.count + ' 堂' + (u.periodFrom ? '（由 ' + fmtDate(u.periodFrom) + ' 起計）' : '');
      el.querySelector('#g-amount').value = u.amount == null ? '' : u.amount;
      return u;
    }
    refresh();
    el.querySelector('#g-to').addEventListener('change', refresh);
    el.querySelector('#g-cancel').addEventListener('click', closeLayer);
    el.querySelector('#g-save').addEventListener('click', function () {
      var to = el.querySelector('#g-to').value;
      var paidDate = el.querySelector('#g-paid').value;
      var amtRaw = el.querySelector('#g-amount').value;
      if (!to || !paidDate) { alert('請入齊日期'); return; }
      var u = L.groupUnsettled(s, state.lessons, state.settlements, to);
      state.settlements.push({
        id: store.uid('p'), studentId: s.id, kind: 'group', period: paidDate,
        dueLessons: u.count, carryApplied: 0,
        amount: amtRaw === '' ? null : +amtRaw,
        periodFrom: u.periodFrom, periodTo: to,
        paid: true, paidDate: paidDate, locked: true
      });
      save(); closeLayer(); closeLayer(); renderTeacher();
    });
  }

  /* ---------- 表格 ---------- */
  function openStudentForm(s) {
    var isNew = !s;
    s = s || { name: '', type: 'term', defaultDuration: 45, defaultStart: '', feePerLesson: '', feeRemarks: '',
               initialMakeupMinutes: 0, initialCarry: 0 };
    var h = '<h3>' + (isNew ? '新增學生' : '編輯學生') + '</h3>' +
      '<label>顯示名</label><input id="f-name" value="' + esc(s.name) + '">' +
      '<label>結算方式</label><select id="f-type">' +
      ['term', 'monthly', 'group'].map(function (t) {
        return '<option value="' + t + '"' + (s.type === t ? ' selected' : '') + '>' +
          ({ term: '按期（4 堂一期）', monthly: '按月預收', group: '小組（只記堂）' })[t] + '</option>';
      }).join('') + '</select>' +
      '<div class="grid2"><div><label>每堂預設分鐘</label><input id="f-dur" type="number" min="5" step="5" value="' + s.defaultDuration + '"></div>' +
      '<div><label>預設上課時間（小組加堂自動用，冇就留空）</label><input id="f-start" type="time" value="' + (s.defaultStart || '') + '"></div></div>' +
      '<div class="grid2">' +
      '<div><label>每堂學費 $（只老師睇）</label><input id="f-fee" type="number" min="0" value="' + (s.feePerLesson == null ? '' : s.feePerLesson) + '"></div></div>' +
      '<label>學費備註（只老師睇）</label><textarea id="f-remarks" rows="2">' + esc(s.feeRemarks) + '</textarea>' +
      '<div class="grid2"><div><label>現有欠補分鐘</label><input id="f-makeup" type="number" min="0" step="5" value="' + (s.initialMakeupMinutes || 0) + '"></div>' +
      '<div><label>現有撥堂餘額（堂）</label><input id="f-carry" type="number" min="0" value="' + (s.initialCarry || 0) + '"></div></div>' +
      '<div class="sub">現有學生由而家嗰期／嗰個月開始入：已上嘅堂之後喺學生頁逐堂補登。</div>' +
      '<div class="btnrow"><button id="f-save">儲存</button><button class="secondary" id="f-cancel">取消</button></div>';
    var el = openLayer(h);
    el.querySelector('#f-cancel').addEventListener('click', closeLayer);
    el.querySelector('#f-save').addEventListener('click', function () {
      var name = el.querySelector('#f-name').value.trim();
      if (!name) { alert('請入顯示名'); return; }
      var fee = el.querySelector('#f-fee').value;
      var data = {
        name: name, type: el.querySelector('#f-type').value,
        defaultDuration: +el.querySelector('#f-dur').value || 45,
        defaultStart: el.querySelector('#f-start').value || null,
        feePerLesson: fee === '' ? null : +fee,
        feeRemarks: el.querySelector('#f-remarks').value,
        initialMakeupMinutes: +el.querySelector('#f-makeup').value || 0,
        initialCarry: +el.querySelector('#f-carry').value || 0
      };
      if (isNew) {
        data.id = store.uid('s');
        data.token = store.mode === 'supabase' ? store.generateToken()
          : 'demo-' + Math.random().toString(36).slice(2, 12);
        data.linkEnabled = true; data.archived = false;
        state.students.push(data);
      } else Object.assign(s, data);
      save(); closeLayer(); renderTeacher();
    });
  }

  function openLessonForm(s, lessonId, opts) {
    opts = opts || {};
    var l = lessonId ? state.lessons.filter(function (x) { return x.id === lessonId; })[0] : null;
    var isNew = !l;
    var start0 = opts.start || s.defaultStart || '16:00';
    l = l || { date: opts.date || todayStr(), start: start0,
               end: addMinutes(start0, s.defaultDuration || 45),
               status: 'scheduled', makeupMinutes: s.defaultDuration || 45, makeupTagMinutes: 0, rescheduledFrom: '' };
    function statusOptionsHtml() {
      return Object.keys(STATUS).filter(function (k) {
        return k !== 'carried' || s.type === 'monthly';
      }).map(function (k) {
        return '<option value="' + k + '"' + (l.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>';
      }).join('');
    }
    var picker = opts.studentPicker
      ? '<label>學生</label><select id="l-student">' +
        state.students.filter(function (x) { return !x.archived; }).map(function (x) {
          return '<option value="' + x.id + '"' + (x.id === s.id ? ' selected' : '') + '>' +
            esc(x.name) + '（' + TYPE[x.type] + '）</option>';
        }).join('') + '</select>'
      : '';
    var h = '<h3>' + (isNew ? '加課堂' : '編輯課堂') +
      (opts.studentPicker ? '' : ' — ' + esc(s.name)) + '</h3>' + picker +
      '<label>日期</label><input id="l-date" type="date" value="' + l.date + '">' +
      '<div class="grid2"><div><label>開始</label><input id="l-start" type="time" value="' + l.start + '"></div>' +
      '<div><label>完結</label><input id="l-end" type="time" value="' + l.end + '"></div></div>' +
      '<label>狀態</label><select id="l-status">' + statusOptionsHtml() + '</select>' +
      '<div class="grid2"><div><label>待補時：欠補分鐘</label><input id="l-makeup" type="number" min="0" step="5" value="' + (l.makeupMinutes || 0) + '"></div>' +
      '<div><label>本堂補時 +分鐘</label><input id="l-tag" type="number" min="0" step="5" value="' + (l.makeupTagMinutes || 0) + '"></div></div>' +
      '<label>改期原定日期（冇改期留空）</label><input id="l-from" type="date" value="' + (l.rescheduledFrom || '') + '">' +
      '<div class="btnrow"><button id="l-save">儲存</button><button class="secondary" id="l-cancel">取消</button></div>' +
      '<div class="btnrow"><a class="btn secondary" id="l-gcal" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">加入 Google Calendar</a></div>' +
      (isNew ? '' : '<div class="btnrow"><button class="danger" id="l-delete">刪除呢堂</button></div>');
    var el = openLayer(h);
    function recalcEnd() {
      var tag = +el.querySelector('#l-tag').value || 0;
      el.querySelector('#l-end').value = addMinutes(el.querySelector('#l-start').value, (s.defaultDuration || 45) + tag);
    }
    var studentSel = el.querySelector('#l-student');
    if (studentSel) studentSel.addEventListener('change', function () {
      s = studentById(studentSel.value) || s;
      var keep = el.querySelector('#l-status').value;
      el.querySelector('#l-status').innerHTML = statusOptionsHtml();
      el.querySelector('#l-status').value =
        (keep === 'carried' && s.type !== 'monthly') ? 'scheduled' : keep;
      el.querySelector('#l-makeup').value = s.defaultDuration || 45;
      if (!opts.start && s.defaultStart) el.querySelector('#l-start').value = s.defaultStart;
      recalcEnd();
    });
    el.querySelector('#l-start').addEventListener('change', recalcEnd);
    el.querySelector('#l-tag').addEventListener('change', recalcEnd);
    function updateGcal() {
      el.querySelector('#l-gcal').href = L.googleCalendarUrl(s.name, {
        date: el.querySelector('#l-date').value, start: el.querySelector('#l-start').value,
        end: el.querySelector('#l-end').value,
        makeupTagMinutes: +el.querySelector('#l-tag').value || 0,
        rescheduledFrom: el.querySelector('#l-from').value || null
      });
    }
    ['#l-date', '#l-start', '#l-end', '#l-tag', '#l-from'].forEach(function (sel) {
      el.querySelector(sel).addEventListener('change', updateGcal);
    });
    if (studentSel) studentSel.addEventListener('change', updateGcal);
    updateGcal();
    el.querySelector('#l-cancel').addEventListener('click', closeLayer);
    el.querySelector('#l-save').addEventListener('click', function () {
      var data = {
        studentId: s.id, date: el.querySelector('#l-date').value,
        start: el.querySelector('#l-start').value, end: el.querySelector('#l-end').value,
        status: el.querySelector('#l-status').value,
        makeupMinutes: +el.querySelector('#l-makeup').value || 0,
        makeupTagMinutes: +el.querySelector('#l-tag').value || 0,
        rescheduledFrom: el.querySelector('#l-from').value || null
      };
      if (!data.date || !data.start || !data.end) { alert('請入齊日期同時間'); return; }
      if (isNew) { data.id = store.uid('l'); state.lessons.push(data); }
      else Object.assign(l, data);
      save(); closeLayer(); if (opts.fromDetail) closeLayer(); renderTeacher();
      if (isNew && (data.status === 'scheduled' || data.status === 'rescheduled')) {
        var pel = openLayer('<h3>已加課堂</h3><div class="sub">' + esc(s.name) + '・' +
          data.date + ' ' + data.start + '–' + data.end + '</div>' +
          '<div class="btnrow"><a class="btn" target="_blank" rel="noopener" style="text-align:center;text-decoration:none" href="' +
          L.googleCalendarUrl(s.name, data) + '">加入 Google Calendar</a>' +
          '<button class="secondary" id="gcal-skip">唔使</button></div>');
        pel.querySelector('#gcal-skip').addEventListener('click', closeLayer);
      }
    });
    var del = el.querySelector('#l-delete');
    if (del) del.addEventListener('click', function () {
      if (!confirm('刪除呢堂？')) return;
      state.lessons = state.lessons.filter(function (x) { return x.id !== l.id; });
      save(); closeLayer(); if (opts.fromDetail) closeLayer(); renderTeacher();
    });
  }

  /* ---------- 設定／備份 ---------- */
  function download(name, text, mime) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function renderSettingsTab() {
    var h = '<h2>設定／備份</h2><div class="card">' +
      '<label>PayMe 連結（學生交費時顯示）</label>' +
      '<input id="set-pay" value="' + esc(state.settings.paymentLink || '') + '">' +
      '<label>FPS 識別碼（學生交費時顯示，附複製掣）</label>' +
      '<input id="set-fps" value="' + esc(state.settings.fpsId || '') + '">' +
      '<div class="btnrow"><button id="set-save">儲存設定</button></div>' +
      (store.mode === 'demo'
        ? '<h2>示範學生連結</h2>' +
          state.students.filter(function (s) { return !s.archived; }).map(function (s) {
            return '<div class="lesson"><span>' + esc(s.name) + '</span>' +
              '<a class="btn small student-preview" style="padding:6px 10px;font-size:13px" href="#s=' + encodeURIComponent(s.token) + '">開學生版</a></div>';
          }).join('')
        : '<div class="sub">學生連結喺每位學生詳情頁複製。</div>') +
      '<h2>備份</h2><div class="btnrow">' +
      '<button class="secondary" id="exp-json">匯出 JSON</button>' +
      '<button class="secondary" id="exp-csv">匯出 CSV</button></div>' +
      (store.mode === 'demo'
        ? '<div class="btnrow"><button class="danger" id="reset-demo">重設示範資料</button></div>'
        : '<div class="btnrow"><button class="danger" id="logout">登出老師帳戶</button></div>') +
      '</div>';
    app.innerHTML = h + tabBarHtml();
    var el = app;
    el.querySelectorAll('.student-preview').forEach(function (a) {
      a.addEventListener('click', function () {
        layerStack.length = 0; layersEl.innerHTML = '';
      });
    });
    el.querySelector('#set-save').addEventListener('click', function () {
      var pay = el.querySelector('#set-pay').value.trim();
      if (pay && !/^https?:\/\//.test(pay)) pay = 'https://' + pay;
      state.settings.paymentLink = pay;
      state.settings.fpsId = el.querySelector('#set-fps').value.trim();
      save(); alert('已儲存');
    });
    el.querySelector('#exp-json').addEventListener('click', function () {
      var backup = JSON.parse(JSON.stringify(state));
      if (store.mode === 'supabase') {
        backup.students.forEach(function (x) { delete x.token; }); // 備份唔好帶連結明文
      }
      download('attendance-backup.json', JSON.stringify(backup, null, 2), 'application/json');
    });
    el.querySelector('#exp-csv').addEventListener('click', function () {
      var rows = [['學生', '類型', '日期', '開始', '完結', '狀態', '補時分鐘', '欠補分鐘']];
      state.lessons.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (l) {
        var s = studentById(l.studentId);
        rows.push([s ? s.name : '', s ? TYPE[s.type] : '', l.date, l.start, l.end,
          STATUS[l.status] || l.status, l.makeupTagMinutes || 0, l.makeupMinutes || 0]);
      });
      download('attendance.csv', '﻿' + rows.map(function (r) {
        return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(',');
      }).join('\n'), 'text/csv');
    });
    var resetBtn = el.querySelector('#reset-demo');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      if (!confirm('重設示範資料？你改過嘅嘢會冇晒。')) return;
      state = store.reset(); currentTab = 'students'; renderTeacher();
    });
    var logoutBtn = el.querySelector('#logout');
    if (logoutBtn) logoutBtn.addEventListener('click', function () {
      if (!confirm('登出老師帳戶？')) return;
      store.logout().then(function () {
        layerStack.length = 0; layersEl.innerHTML = ''; currentTab = 'students';
        state = { students: [], lessons: [], settlements: [], settings: { paymentLink: '' } };
        renderLogin();
      });
    });
  }

  /* ---------- 老師登入（Supabase 模式） ---------- */
  function renderLogin(msg) {
    document.body.classList.remove('teacher');
    document.getElementById('mode-badge').textContent = '老師登入';
    app.innerHTML = '<div class="card"><div class="name">老師登入</div>' +
      '<div class="sub">登入後先睇到學生資料。</div>' +
      '<label>電郵</label><input id="login-email" type="email" autocomplete="username">' +
      '<label>密碼</label><input id="login-password" type="password" autocomplete="current-password">' +
      (msg ? '<div class="sub" style="color:#ff3b30">' + esc(msg) + '</div>' : '') +
      '<div class="btnrow"><button id="login-btn">登入</button></div></div>';
    function go() {
      var email = document.getElementById('login-email').value.trim();
      var pw = document.getElementById('login-password').value;
      if (!email || !pw) { renderLogin('請入齊電郵同密碼'); return; }
      var btn = document.getElementById('login-btn');
      btn.disabled = true; btn.textContent = '登入緊…';
      store.login(email, pw).then(function () { return store.loadTeacher(); })
        .then(function (st) { state = st; renderTeacher(); })
        .catch(function (e) {
          renderLogin('登入失敗：' + (e && e.message ? e.message : e));
        });
    }
    document.getElementById('login-btn').addEventListener('click', go);
    document.getElementById('login-password').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') go();
    });
  }

  function renderLoading(text) {
    app.innerHTML = '<div class="card empty">' + esc(text || '載入緊…') + '</div>';
  }

  /* ---------- 學生版（Supabase）：自動更新 ---------- */
  var studentTimer = null, studentToken = null, lastStudentJson = '';
  function refreshStudent() {
    if (!studentToken) return;
    store.fetchStudent(studentToken).then(function (p) {
      if (!p) {
        app.innerHTML = '<div class="card empty">連結無效或者已停用，請聯絡老師。</div>';
        document.getElementById('mode-badge').textContent = '學生版';
        return;
      }
      var json = JSON.stringify(p);
      if (json === lastStudentJson) return; // 冇變唔重畫，保留摺疊狀態
      lastStudentJson = json;
      state = store._map.stateFromStudentPayload(p, studentToken);
      renderStudent(state.students[0]);
    }).catch(function () {
      if (!lastStudentJson) {
        app.innerHTML = '<div class="card empty">暫時載入唔到，請檢查網絡後重新整理。</div>';
      }
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && studentToken) refreshStudent();
  });

  /* ---------- 入口 ---------- */
  function route() {
    var token = new URLSearchParams(location.search).get('s') ||
      (location.hash.match(/s=([^&]+)/) || [])[1];
    if (token) token = decodeURIComponent(token);
    if (store.mode === 'supabase') {
      if (token) {
        studentToken = token;
        renderLoading('載入緊…');
        refreshStudent();
        if (studentTimer) clearInterval(studentTimer);
        studentTimer = setInterval(refreshStudent, 30000);
      } else {
        studentToken = null;
        if (!store.session()) { renderLogin(); return; }
        renderLoading('載入緊…');
        store.loadTeacher().then(function (st) { state = st; renderTeacher(); })
          .catch(function (e) {
            if (e && e.code === 'NO_SESSION') renderLogin('登入已過期，請重新登入');
            else renderLogin('載入失敗：' + (e && e.message ? e.message : e));
          });
      }
      return;
    }
    // demo 模式
    if (!state.students.length) state = store.load();
    if (token) {
      var stu = state.students.filter(function (s) {
        return s.token === token && s.linkEnabled && !s.archived;
      })[0];
      if (stu) renderStudent(stu);
      else app.innerHTML = '<div class="card empty">連結無效或者已停用，請聯絡老師。</div>';
    } else renderTeacher();
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (e) {
    if (store.mode === 'supabase' && store.hasPending && store.hasPending()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  route();
})();
