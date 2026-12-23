/* 純計數邏輯：browser 同 node 共用，唔掂 DOM / localStorage */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COUNTED = { completed: 1, counted_absence: 1, makeup_pending: 1 };
  var UPCOMING = { scheduled: 1, rescheduled: 1 };

  function byDateTime(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.start || '') < (b.start || '') ? -1 : 1;
  }
  function lessonsOf(lessons, studentId) {
    return lessons.filter(function (l) { return l.studentId === studentId; }).sort(byDateTime);
  }
  function isCounted(l) { return !!COUNTED[l.status]; }
  function isUpcoming(l) { return !!UPCOMING[l.status]; }
  function monthKey(dateStr) { return dateStr.slice(0, 7); } // YYYY-MM

  function nextLesson(lessons, studentId, todayStr) {
    var up = lessonsOf(lessons, studentId).filter(function (l) {
      return isUpcoming(l) && (!todayStr || l.date >= todayStr);
    });
    return up.length ? up[0] : null;
  }

  /* ---------- 按期：4 堂一期 ---------- */
  // payments: [{studentId, kind:'term', period:'2', paid:bool, paidDate}]
  // period = 第幾期嘅學費。約定：入學時第 1 期視為已交（initialTermPaid），
  // 之後每期喺上一期第 4 堂收。duePeriod = 而家要收嗰期。
  function termState(student, lessons, payments, todayStr) {
    var mine = lessonsOf(lessons, student.id);
    var counted = mine.filter(isCounted);
    var total = counted.length;
    var currentTerm = Math.floor(total / 4) + 1;
    var inTerm = total % 4; // 本期已計堂數 0..3
    var next = nextLesson(lessons, student.id, todayStr);
    // 下一堂係本期第 4 堂 → 要收下一期
    var upcomingFourth = !!(next && inTerm === 3);
    // 已過咗第 4 堂、本期已開始但未交 → 未收照行
    var duePeriod = null;
    if (upcomingFourth) duePeriod = currentTerm + 1;
    else if (currentTerm > 1) duePeriod = currentTerm; // 本期學費應該喺上期第4堂已收
    var paidPeriods = {};
    (payments || []).forEach(function (p) {
      if (p.studentId === student.id && p.kind === 'term' && p.paid) paidPeriods[p.period] = p;
    });
    var feeDue = !!(duePeriod && !paidPeriods[String(duePeriod)]);
    return {
      currentTerm: currentTerm,
      inTerm: inTerm,
      totalCounted: total,
      nextLesson: next,
      upcomingFourth: upcomingFourth,
      duePeriod: feeDue ? duePeriod : null,
      feeDue: feeDue,
      dueLessons: feeDue ? 4 : 0
    };
  }

  /* ---------- 補時餘額 ---------- */
  function makeupBalance(student, lessons) {
    var bal = student.initialMakeupMinutes || 0;
    lessonsOf(lessons, student.id).forEach(function (l) {
      if (l.status === 'makeup_pending') bal += (l.makeupMinutes || 0);
      if (isCounted(l) && l.makeupTagMinutes) bal -= l.makeupTagMinutes;
    });
    return bal;
  }

  /* ---------- 按月：預收 + 撥堂餘額 ---------- */
  // settlements: [{studentId, kind:'month', period:'2026-12', dueLessons, carryApplied, paid, paidDate, locked}]
  // 逐個月推算：planned = 嗰個月排咗嘅堂（已上/照計/待補時/已預約，唔計撥走咗嘅）
  // carryIn = 上個月撥入；arrearsIn = 上個月超出預繳、要補交嘅堂
  function monthlyLedger(student, lessons, settlements) {
    var mine = lessonsOf(lessons, student.id);
    var months = {};
    mine.forEach(function (l) { months[monthKey(l.date)] = 1; });
    (settlements || []).forEach(function (s) {
      if (s.studentId === student.id && s.kind === 'month') months[s.period] = 1;
    });
    var keys = Object.keys(months).sort();
    var carry = student.initialCarry || 0;
    var arrears = 0;
    var out = [];
    keys.forEach(function (key) {
      var inMonth = mine.filter(function (l) { return monthKey(l.date) === key; });
      var planned = inMonth.filter(function (l) { return l.status !== 'carried'; }).length;
      var counted = inMonth.filter(isCounted).length;
      var carriedOut = inMonth.filter(function (l) { return l.status === 'carried'; }).length;
      var upcoming = inMonth.filter(isUpcoming).length;
      var makeupPending = inMonth.reduce(function (a, l) {
        return a + (l.status === 'makeup_pending' ? (l.makeupMinutes || 0) : 0); }, 0);
      var makeupTagged = inMonth.reduce(function (a, l) {
        return a + (isCounted(l) ? (l.makeupTagMinutes || 0) : 0); }, 0);
      var st = (settlements || []).filter(function (s) {
        return s.studentId === student.id && s.kind === 'month' && s.period === key;
      })[0] || null;
      var carryIn = carry, arrearsIn = arrears;
      var due, carryApplied;
      if (st) { due = st.dueLessons; carryApplied = st.carryApplied || 0; }
      else {
        carryApplied = Math.min(planned, carryIn);
        due = Math.max(planned - carryApplied, 0) + arrearsIn;
      }
      // 結算後先加嘅堂：超出（已交堂數 + 已用撥堂）嘅部分變補交，撥去下個月
      var covered = due - arrearsIn + carryApplied; // 本月堂數入面已俾錢覆蓋嘅
      var extra = st && st.paid ? Math.max(planned - covered, 0) : 0;
      var carryOut = carryIn - carryApplied + carriedOut;
      out.push({
        month: key, planned: planned, scheduledTotal: planned + carriedOut,
        counted: counted, carriedOut: carriedOut, upcoming: upcoming,
        makeupPending: makeupPending, makeupTagged: makeupTagged,
        carryIn: carryIn, arrearsIn: arrearsIn, carryApplied: carryApplied,
        dueLessons: due, extraUnpaid: extra, carryOut: carryOut,
        settlement: st, paid: !!(st && st.paid), locked: !!(st && st.locked)
      });
      carry = carryOut;
      arrears = extra;
    });
    return { months: out, carryBalance: carry, arrears: arrears };
  }

  function monthlyDue(planned, carryIn, arrearsIn) {
    var carryApplied = Math.min(planned, carryIn || 0);
    return {
      carryApplied: carryApplied,
      dueLessons: Math.max(planned - carryApplied, 0) + (arrearsIn || 0)
    };
  }


  /* ---------- 按月：月尾準備下個月 ----------
     今個月上完尾二嗰堂（只剩 <=1 堂未上）就觸發：
     老師要排下月 schedule，學生版出下月學費提示。 */
  function nextMonthKey(key) {
    var y = +key.slice(0, 4), m = +key.slice(5, 7) + 1;
    if (m > 12) { m = 1; y++; }
    return y + '-' + (m < 10 ? '0' : '') + m;
  }
  function monthlyPrep(student, lessons, settlements, todayStr) {
    var led = monthlyLedger(student, lessons, settlements);
    var curKey = monthKey(todayStr), nextKey = nextMonthKey(curKey);
    var cur = led.months.filter(function (m) { return m.month === curKey; })[0] || null;
    var nxt = led.months.filter(function (m) { return m.month === nextKey; })[0] || null;
    var triggered = !!(cur && cur.counted > 0 && cur.upcoming <= 1);
    return {
      triggered: triggered, current: cur, next: nxt, nextMonth: nextKey,
      needsSchedule: triggered && !(nxt && nxt.planned > 0)
    };
  }

  /* ---------- 小組：按月堂數 ---------- */
  function groupMonthlyCounts(student, lessons) {
    var counts = {};
    lessonsOf(lessons, student.id).forEach(function (l) {
      if (!isCounted(l)) return;
      var k = monthKey(l.date);
      counts[k] = (counts[k] || 0) + 1;
    });
    return Object.keys(counts).sort().map(function (k) { return { month: k, count: counts[k] }; });
  }

  /* ---------- 老師版結算（金額只喺老師版，唔入學生 payload） ---------- */
  // 實收金額：有快照 amount 就用快照（改學費唔影響歷史）；
  // 舊紀錄冇快照先用而家學費推算；冇學費又冇快照就計唔到（null）。
  function settlementAmount(settlement, student) {
    if (settlement.amount != null) return +settlement.amount;
    if (student && student.feePerLesson != null) {
      return (settlement.dueLessons || 0) * student.feePerLesson;
    }
    return null;
  }

  // 每月結算：逐個學生已上堂數／已上堂金額（按上堂月份）同實收（按收款日期月份）。
  // 有活動先列（包括已封存）；未填學費嘅已上金額係 null，唔入 total。
  function monthlySummary(students, lessons, settlements, month) {
    var rows = [];
    (students || []).forEach(function (s) {
      var count = (lessons || []).filter(function (l) {
        return l.studentId === s.id && isCounted(l) && monthKey(l.date) === month;
      }).length;
      var received = 0, receivedCount = 0, unpricedReceipt = false;
      (settlements || []).forEach(function (x) {
        if (x.studentId !== s.id || !x.paid || !x.paidDate ||
            monthKey(x.paidDate) !== month) return;
        receivedCount++;
        var amt = settlementAmount(x, s);
        if (amt == null) unpricedReceipt = true;
        else received += amt;
      });
      if (!count && !receivedCount) return;
      rows.push({
        studentId: s.id, name: s.name, type: s.type, archived: !!s.archived,
        count: count, feePerLesson: s.feePerLesson == null ? null : s.feePerLesson,
        taughtAmount: s.feePerLesson == null ? null : count * s.feePerLesson,
        receivedAmount: received, receivedCount: receivedCount,
        unpricedReceipt: unpricedReceipt
      });
    });
    rows.sort(function (a, b) {
      var av = a.taughtAmount == null ? -1 : a.taughtAmount;
      var bv = b.taughtAmount == null ? -1 : b.taughtAmount;
      if (bv !== av) return bv - av;
      return a.name < b.name ? -1 : 1;
    });
    var totals = { count: 0, taughtAmount: 0, receivedAmount: 0 };
    rows.forEach(function (r) {
      totals.count += r.count;
      if (r.taughtAmount != null) totals.taughtAmount += r.taughtAmount;
      totals.receivedAmount += r.receivedAmount;
    });
    return { month: month, rows: rows, totals: totals };
  }

  function addDays(dateStr, days) {
    var p = dateStr.split('-');
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
    return dt.toISOString().slice(0, 10);
  }

  function groupSettlements(student, settlements) {
    return (settlements || []).filter(function (x) {
      return x.studentId === student.id && x.kind === 'group';
    }).sort(function (a, b) {
      var ka = a.periodTo || a.paidDate || '', kb = b.periodTo || b.paidDate || '';
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }

  // 小組未結算：上次結算 periodTo 之後（同 upToDate 或之前）已計嘅堂。
  function groupUnsettled(student, lessons, settlements, upToDate) {
    var past = groupSettlements(student, settlements);
    var last = past.length ? past[past.length - 1] : null;
    var lastPeriodTo = last ? (last.periodTo || last.paidDate || null) : null;
    var mine = lessonsOf(lessons, student.id).filter(function (l) {
      return isCounted(l) &&
        (!lastPeriodTo || l.date > lastPeriodTo) &&
        (!upToDate || l.date <= upToDate);
    });
    return {
      count: mine.length,
      amount: student.feePerLesson == null ? null : mine.length * student.feePerLesson,
      lastPeriodTo: lastPeriodTo,
      periodFrom: lastPeriodTo ? addDays(lastPeriodTo, 1)
        : (mine.length ? mine[0].date : null),
      lessons: mine
    };
  }

  /* ---------- 學生版 payload：只出公開欄位 ---------- */
  function publicLesson(l) {
    return {
      date: l.date, start: l.start, end: l.end, status: l.status,
      makeupMinutes: l.makeupMinutes || 0,
      makeupTagMinutes: l.makeupTagMinutes || 0,
      rescheduledFrom: l.rescheduledFrom || null
    };
  }
  function studentPayload(student, lessons, payments, settings, todayStr) {
    var mine = lessonsOf(lessons, student.id);
    var next = nextLesson(lessons, student.id, todayStr);
    var payload = {
      name: student.name,
      type: student.type,
      nextLesson: next ? publicLesson(next) : null,
      makeupMinutes: makeupBalance(student, lessons),
      history: mine.filter(function (l) { return !isUpcoming(l); }).map(publicLesson),
      upcoming: mine.filter(isUpcoming).map(publicLesson),
      feeDue: false, dueLessons: 0, paymentLink: null, fpsId: null
    };
    if (student.type === 'term') {
      var ts = termState(student, lessons, payments, todayStr);
      payload.currentTerm = ts.currentTerm;
      payload.inTerm = ts.inTerm;
      payload.termPayments = (payments || []).filter(function (x) {
        return x.studentId === student.id && x.kind === 'term';
      }).map(function (x) { return { period: x.period, paid: !!x.paid }; });
      payload.feeDue = ts.feeDue;
      payload.dueLessons = ts.dueLessons;
    } else if (student.type === 'monthly') {
      var led = monthlyLedger(student, lessons, payments);
      payload.months = led.months.map(function (m) {
        return { month: m.month, planned: m.planned, scheduledTotal: m.scheduledTotal,
                 counted: m.counted, carriedOut: m.carriedOut, upcoming: m.upcoming,
                 carryApplied: m.carryApplied, dueLessons: m.dueLessons, paid: m.paid,
                 makeupPending: m.makeupPending, makeupTagged: m.makeupTagged };
      });
      payload.carryBalance = led.carryBalance;
      var unpaid = led.months.filter(function (m) { return !m.paid && m.dueLessons > 0; });
      // 今個月（或之前）未交優先；冇嘅話，月尾觸發後出下月學費提示
      var cur = unpaid.filter(function (m) { return !todayStr || m.month <= monthKey(todayStr); });
      var target = cur.length ? cur[cur.length - 1] : null;
      if (!target && todayStr) {
        var prep = monthlyPrep(student, lessons, payments, todayStr);
        if (prep.triggered && prep.next && !prep.next.paid && prep.next.dueLessons > 0) {
          target = prep.next; payload.dueIsNextMonth = true;
        }
      }
      if (target) { payload.feeDue = true; payload.dueLessons = target.dueLessons; payload.dueMonth = target.month; }
    } else if (student.type === 'group') {
      payload.monthlyCounts = groupMonthlyCounts(student, lessons);
    }
    if (payload.feeDue && settings) {
      if (settings.paymentLink) payload.paymentLink = settings.paymentLink;
      if (settings.fpsId) payload.fpsId = settings.fpsId;
    }
    return payload;
  }


  /* ---------- Google Calendar 預填連結（單向，唔使授權） ---------- */
  function googleCalendarUrl(studentName, lesson) {
    function stamp(date, time) {
      return date.replace(/-/g, '') + 'T' + (time || '00:00').replace(':', '') + '00';
    }
    var details = [];
    if (lesson.makeupTagMinutes) details.push('含補時 ' + lesson.makeupTagMinutes + ' 分鐘');
    if (lesson.rescheduledFrom) details.push('改期（原定 ' + lesson.rescheduledFrom + '）');
    var q = 'action=TEMPLATE' +
      '&text=' + encodeURIComponent('結他堂：' + studentName) +
      '&dates=' + stamp(lesson.date, lesson.start) + '/' + stamp(lesson.date, lesson.end) +
      '&ctz=' + encodeURIComponent('Asia/Hong_Kong') +
      (details.length ? '&details=' + encodeURIComponent(details.join('\n')) : '');
    return 'https://calendar.google.com/calendar/render?' + q;
  }

  return {
    googleCalendarUrl: googleCalendarUrl,
    isCounted: isCounted, isUpcoming: isUpcoming, monthKey: monthKey,
    lessonsOf: lessonsOf, nextLesson: nextLesson, termState: termState,
    makeupBalance: makeupBalance, monthlyLedger: monthlyLedger, monthlyDue: monthlyDue,
    groupMonthlyCounts: groupMonthlyCounts, studentPayload: studentPayload,
    monthlyPrep: monthlyPrep, nextMonthKey: nextMonthKey,
    settlementAmount: settlementAmount, monthlySummary: monthlySummary,
    groupSettlements: groupSettlements, groupUnsettled: groupUnsettled,
    addDays: addDays
  };
});
