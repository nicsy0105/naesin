/**
 * 내신 클리닉 — 서버 (Google Apps Script)
 * ─────────────────────────────────────────────
 * 이 파일 전체를 구글 시트의 [확장 프로그램 → Apps Script]에 붙여 넣으세요.
 * 이 파일에는 비밀번호나 학생 정보가 없습니다. 모두 구글 시트에만 저장됩니다.
 *
 * 서버 파일을 고칠 때마다 아래 버전 번호를 올립니다.
 */
const SERVER_VERSION = '1.9.0';

const CONFIG = {
  TZ: 'Asia/Seoul',
  MAX_FAILS: 5,            // 비밀번호를 이만큼 틀리면 잠금
  LOCK_MINUTES: 15,        // 잠금 시간(분)
  SESSION_SECONDS: 21600,  // 로그인 유지 시간(6시간, 구글 최대치)
  DEFAULT_PASSWORD: '0000',
  HASH_ROUNDS: 200,
  MIN_STUDENT_PW: 4,
  MIN_TEACHER_PW: 6,
  DEFAULT_CHOICES: 5
};

/* ───────────── 시트 구조 ───────────── */

const SHEET_DEFS = {
  students: {
    name: '학생',
    headers: ['학생ID', '이름', '학교', '학년', '상태', '비밀번호해시', '솔트', '실패횟수', '잠금해제시각', '비밀번호변경일'],
    extra: ['학부모비밀번호해시', '학부모솔트', '학부모실패횟수', '학부모잠금해제시각', '학부모초기'], // v1.5.0
    system: ['학생ID', '비밀번호해시', '솔트', '실패횟수', '잠금해제시각', '비밀번호변경일', '학부모비밀번호해시', '학부모솔트', '학부모실패횟수', '학부모잠금해제시각', '학부모초기'],
    text: ['학생ID', '이름', '학교', '학년', '상태', '비밀번호해시', '솔트', '잠금해제시각', '학부모비밀번호해시', '학부모솔트', '학부모잠금해제시각', '학부모초기'],
    notes: {
      '학생ID': '자동으로 채워져요. 직접 고치지 마세요.',
      '이름': '학생 이름. 같은 학교에 이름이 같은 학생이 있으면 김민준A, 김민준B처럼 구분해 주세요.',
      '학교': '학생이 로그인할 때 고르는 학교 이름이에요.',
      '상태': '비워 두면 재원. "퇴원"이라고 쓰면 로그인할 수 없어요.',
      '비밀번호해시': '직접 쓰지 마세요. 비어 있으면 초기 비밀번호 0000이에요. 0000으로 되돌리려면 메뉴 [내신 관리 → 선택한 학생 비밀번호 0000으로 되돌리기].',
      '실패횟수': '로그인 실패 기록이에요. 메뉴 [내신 관리 → 선택한 학생 잠금 풀기]로 지울 수 있어요.',
      '학부모비밀번호해시': '직접 쓰지 마세요. 메뉴 [내신 관리 → 선택한 학생 학부모 초기 비밀번호 만들기]로 만들어요. 비어 있으면 학부모가 들어올 수 없어요.',
      '학부모초기': 'Y면 학부모가 아직 초기 비밀번호를 안 바꾼 상태예요.'
    }
  },
  sets: {
    name: '세트',
    headers: ['세트ID', '세트이름', '학교', '선지수', '사용', '메모'],
    extra: ['주차', '결과공개', '종류', '학년', '서답형배점', '시험기간'], // 주차: v1.1.0, 결과공개: v1.2.0, 종류·학년: v1.4.0, 서답형배점: v1.6.0, 시험기간: v1.9.0. 칸이 없어도 동작
    text: ['세트ID', '세트이름', '학교', '사용', '종류', '학년', '서답형배점', '시험기간'],
    notes: {
      '세트ID': '세트마다 겹치지 않게 정하는 이름. 예: 1107-가나고-1. 문항 탭에도 똑같이 써요.',
      '세트이름': '학생 화면에 보이는 이름이에요.',
      '학교': '이 학교 학생에게만 보여요. 비우면 모든 학생에게 보여요.',
      '선지수': '비우면 5지선다예요.',
      '사용': 'Y라고 쓰면 학생 화면에 보여요. 지우면 안 보여요.',
      '주차': '몇 주차 세트인지 숫자로 써요. 예: 1. 비우면 누적 리포트(주차별 점수)에서 빠져요.',
      '종류': '비우면 내신. 학교별 기출 모의평가는 "모의평가"라고 써요. 학생 목록과 누적 리포트에서 따로 보여요.',
      '학년': '비우면 그 학교 전체. 숫자(예: 1)를 쓰면 학생 탭 학년이 같은 학생에게만 보여요.',
      '결과공개': 'Y면 학생이 제출 뒤 점수와 틀린 문항을 봐요. 비우면 학생에게는 자기가 칠한 답만 보여요(선생님 화면에는 항상 점수가 보여요). 나중에 Y로 바꾸면 그때부터 공개돼요.',
      '시험기간': '비워 두면 지금 시험기간(설정 탭 지금시험기간)의 세트예요. 시험이 끝나면 메뉴 [내신 관리 → 새 시험기간 시작하기]가 끝난 기간 이름(예: 2026-2기말)을 채워요. 누적 리포트·성적 추이·학부모 화면이 시험기간별로 나뉘어 보여요.',
      '서답형배점': '서답형이 있는 세트만 써요. 서답형 문항별 만점을 쉼표로 (예: 4,4,4,4,4 → 서답형 20점, 객관식은 80점으로 환산). 서답형 점수는 [서답형] 탭에 적어요. 이 칸을 쓴 세트는 학생에게 점수를 보여 주지 않아요.'
    }
  },
  items: {
    name: '문항',
    headers: ['세트ID', '번호', '정답', '배점', '단원', '세부항목', '메모'],
    text: ['세트ID', '정답', '단원', '세부항목'],
    notes: {
      '세트ID': '세트 탭의 세트ID와 똑같이 써요.',
      '번호': '문항 번호(숫자)예요.',
      '정답': '정답 번호. 여러 개면 2,4처럼 쉼표로 써요. 고른 선지가 정답과 똑같아야 맞음이에요.',
      '배점': '비우면 1점. 학생에게는 100점 만점으로 바꿔서 보여요.',
      '단원': '단원별 분석용 태그. 예: 고전시가',
      '세부항목': '단원 안의 세부 항목. 예: 표현상 특징'
    }
  },
  submissions: {
    name: '제출',
    headers: ['제출ID', '제출시각', '날짜', '학생ID', '이름', '학교', '세트ID', '세트이름', '답안', '맞은수', '문항수', '점수', '틀린문항', '비운문항'],
    text: ['제출ID', '날짜', '학생ID', '이름', '학교', '세트ID', '세트이름', '답안', '틀린문항', '비운문항'],
    notes: {
      '제출ID': '자동으로 기록돼요. 학생에게 그 세트를 다시 풀게 하려면 그 학생의 행을 지우세요.',
      '답안': '번호:고른 선지. 예) 3:24 는 3번에 ②④를 골랐다는 뜻, 5:- 는 비움.',
      '점수': '100점 만점으로 바꾼 점수예요.',
      '틀린문항': '비운 문항도 틀린 문항에 들어가요.'
    }
  },
  essays: { // v1.6.0
    name: '서답형',
    headers: ['세트ID', '학생ID', '이름', '학교'],
    extra: ['객관식', '서답형1', '서답형2', '서답형3', '서답형4', '서답형5', '서답형합계', '합계', '메모'],
    system: ['세트ID', '학생ID', '이름', '학교', '객관식', '서답형합계', '합계'],
    text: ['세트ID', '학생ID', '이름', '학교'],
    notes: {
      '세트ID': '세트 탭에서 세트 행을 고르고 메뉴 [내신 관리 → 선택한 세트 서답형 입력표 만들기]를 누르면 제출한 학생 줄이 생겨요.',
      '객관식': '앱이 채점한 객관식 점수예요(100 - 서답형 만점 기준). 직접 고치지 마세요.',
      '서답형1': '서답형 문항별 점수를 적어요. 0점은 0, 아직 채점 안 했으면 비워 두세요. 그 세트의 서답형 칸을 모두 채워야 합계가 앱에 나와요.',
      '서답형합계': '자동 계산이에요.',
      '합계': '객관식 + 서답형. 자동 계산이에요. 서답형 칸이 다 차야 나와요.'
    }
  },
  homework: {
    name: '숙제검사',
    headers: ['날짜', '학생ID', '이름', '숙제', '상태', '메모'],
    text: ['날짜', '학생ID', '이름', '숙제', '상태'],
    notes: { '날짜': '다음 단계에서 쓸 탭이에요. 지금은 비워 두셔도 돼요.' }
  },
  settings: {
    name: '설정',
    headers: ['항목', '값', '설명'],
    system: ['값'],
    text: ['항목', '값', '설명'],
    notes: {}
  }
};

const TEACHER_KEYS = {
  hash: '선생님비밀번호해시',
  salt: '선생님솔트',
  fails: '선생님실패횟수',
  lockUntil: '선생님잠금해제시각'
};

/* ───────────── 웹 요청 받기 ───────────── */

function doGet() {
  return json_({ ok: true, app: '내신 클리닉', version: SERVER_VERSION });
}

function doPost(e) {
  return json_(route_(function () {
    const body = e && e.postData && e.postData.contents;
    const req = JSON.parse(body || '{}');
    return handle_(req);
  }));
}

const ACTIONS = {
  ping: function () { return {}; },
  schools: apiSchools_,
  studentLogin: apiStudentLogin_,
  changePassword: apiChangePassword_,
  studentHome: apiStudentHome_,
  getSet: apiGetSet_,
  submit: apiSubmit_,
  myResult: apiMyResult_,
  teacherLogin: apiTeacherLogin_,
  teacherToday: apiTeacherToday_,
  myTrend: apiMyTrend_,          // v1.1.0
  teacherTrend: apiTeacherTrend_, // v1.1.0
  teacherEval: apiTeacherEval_,  // v1.3.0
  teacherRecentSets: apiTeacherRecentSets_, // v1.7.0
  teacherEvalSets: apiTeacherEvalSets_,     // v1.7.0
  parentLogin: apiParentLogin_,  // v1.5.0
  parentChangePassword: apiParentChangePassword_, // v1.5.0
  parentReport: apiParentReport_ // v1.5.0
};

function handle_(req) {
  const fn = ACTIONS[req && req.action];
  if (!fn) throw userErr_('알 수 없는 요청이에요.');
  return fn(req);
}

function route_(fn) {
  try {
    const res = fn() || {};
    res.ok = true;
    res.version = SERVER_VERSION;
    return res;
  } catch (err) {
    if (err && err.isUser) {
      return { ok: false, error: err.message, code: err.code, version: SERVER_VERSION };
    }
    console.error(err && err.stack ? err.stack : err);
    return { ok: false, error: '서버에서 문제가 생겼어요. 잠시 뒤 다시 해 주세요.', code: 'SERVER', version: SERVER_VERSION };
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userErr_(msg, code) {
  const e = new Error(msg);
  e.isUser = true;
  e.code = code || 'USER';
  return e;
}

function authErr_() {
  return userErr_('로그인이 끝났어요. 다시 로그인해 주세요.', 'AUTH');
}

/* ───────────── 학생 API ───────────── */

function apiSchools_() {
  const t = readTable_('students');
  const seen = {};
  const list = [];
  t.rows.forEach(function (r) {
    if (!isActive_(r) || !norm_(r['이름'])) return;
    const s = String(r['학교'] == null ? '' : r['학교']).trim();
    if (s && !seen[s]) { seen[s] = true; list.push(s); }
  });
  list.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
  return { schools: list };
}

function apiStudentLogin_(req) {
  const school = norm_(req.school);
  const name = norm_(req.name);
  const pw = String(req.password == null ? '' : req.password);
  if (!school || !name || !pw) throw userErr_('학교, 이름, 비밀번호를 모두 입력해 주세요.');

  return withLock_(function () {
    const t = readTable_('students');
    ensureStudentIds_(t);
    const matches = t.rows.filter(function (r) {
      return isActive_(r) && norm_(r['학교']) === school && norm_(r['이름']) === name;
    });
    if (matches.length === 0) throw userErr_('학교와 이름을 다시 확인해 주세요. 계속 안 되면 선생님께 말씀해 주세요.', 'NOT_FOUND');
    if (matches.length > 1) throw userErr_('같은 학교에 이름이 같은 학생이 있어요. 선생님께 말씀해 주세요.', 'DUPLICATE');
    const rec = matches[0];
    const res = attemptLogin_(studentAcc_(t, rec), pw, true);
    const token = newSession_({ role: 'student', sid: String(rec['학생ID']), mustChange: res.mustChange });
    return { token: token, name: String(rec['이름']).trim(), school: String(rec['학교']).trim(), mustChange: res.mustChange };
  });
}

function apiChangePassword_(req) {
  const s = getSession_(req.token, 'student');
  const np = String(req.newPassword == null ? '' : req.newPassword);
  checkNewStudentPassword_(np);
  return withLock_(function () {
    const t = readTable_('students');
    const rec = findStudent_(t, s.sid);
    attemptLogin_(studentAcc_(t, rec), String(req.currentPassword == null ? '' : req.currentPassword), true);
    const salt = newSalt_();
    t.set(rec, '솔트', salt);
    t.set(rec, '비밀번호해시', hashPassword_(np, salt));
    t.set(rec, '비밀번호변경일', now_());
    s.mustChange = false;
    saveSession_(s);
    return {};
  });
}

function checkNewStudentPassword_(np) {
  if (/\s/.test(np)) throw userErr_('비밀번호에 띄어쓰기는 쓸 수 없어요.');
  if (np.length < CONFIG.MIN_STUDENT_PW) throw userErr_('비밀번호는 ' + CONFIG.MIN_STUDENT_PW + '자 이상으로 정해 주세요.');
  if (np.length > 30) throw userErr_('비밀번호가 너무 길어요. 30자 이하로 정해 주세요.');
  if (np === CONFIG.DEFAULT_PASSWORD) throw userErr_('0000은 쓸 수 없어요. 다른 비밀번호로 정해 주세요.');
}

function apiStudentHome_(req) {
  const s = getSession_(req.token, 'student');
  requireChanged_(s);
  const st = findStudent_(readTable_('students'), s.sid);
  const items = loadItems_();
  const done = {};
  readTable_('submissions').rows.forEach(function (r) {
    if (String(r['학생ID']) === s.sid) done[norm_(r['세트ID'])] = r;
  });
  const sets = visibleSets_(st, items).map(function (set) {
    const d = done[set.id];
    return {
      setId: set.id,
      title: set.title,
      count: items[set.id].length,
      done: !!d,
      revealed: set.reveal,
      kind: set.kind,
      score: d && set.reveal ? Number(d['점수']) : null
    };
  });
  // 아직 안 푼 세트를 먼저, 그다음 푼 세트
  sets.sort(function (a, b) { return (a.done ? 1 : 0) - (b.done ? 1 : 0); });
  return { name: String(st['이름']).trim(), school: String(st['학교']).trim(), sets: sets };
}

function apiGetSet_(req) {
  const s = getSession_(req.token, 'student');
  requireChanged_(s);
  const st = findStudent_(readTable_('students'), s.sid);
  const items = loadItems_();
  const set = findVisibleSet_(st, items, req.setId);
  const already = readTable_('submissions').rows.some(function (r) {
    return String(r['학생ID']) === s.sid && norm_(r['세트ID']) === set.id;
  });
  if (already) throw userErr_('이미 제출한 세트예요.', 'ALREADY');
  // 정답은 절대 보내지 않습니다. 번호와 선지 수만 보냅니다.
  return {
    setId: set.id,
    title: set.title,
    choices: set.choices,
    numbers: items[set.id].map(function (it) { return it.no; })
  };
}

function apiSubmit_(req) {
  const s = getSession_(req.token, 'student');
  requireChanged_(s);
  if (!req.answers || typeof req.answers !== 'object' || Array.isArray(req.answers)) {
    throw userErr_('답안이 비어 있어요. 다시 해 주세요.');
  }
  return withLock_(function () {
    const st = findStudent_(readTable_('students'), s.sid);
    const items = loadItems_();
    const set = findVisibleSet_(st, items, req.setId);
    const subs = readTable_('submissions');
    const already = subs.rows.some(function (r) {
      return String(r['학생ID']) === s.sid && norm_(r['세트ID']) === set.id;
    });
    if (already) throw userErr_('이미 제출한 세트예요.', 'ALREADY');

    const its = items[set.id];
    const answers = cleanAnswers_(its, req.answers, set.choices);
    const result = grade_(its, answers);
    const now = now_();
    subs.append({
      '제출ID': 'T' + Utilities.formatDate(now, CONFIG.TZ, 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4),
      '제출시각': now,
      '날짜': Utilities.formatDate(now, CONFIG.TZ, 'yyyy-MM-dd'),
      '학생ID': s.sid,
      '이름': String(st['이름']).trim(),
      '학교': String(st['학교']).trim(),
      '세트ID': set.id,
      '세트이름': set.title,
      '답안': encodeAnswers_(its, answers),
      '맞은수': result.correct,
      '문항수': result.count,
      '점수': result.score,
      '틀린문항': result.wrong.join(', '),
      '비운문항': result.blank.join(', ')
    });
    if (!set.reveal) return { title: set.title, revealed: false, myAnswers: its.map(function (it) { return { no: it.no, choices: answers[it.no] }; }) };
    return { result: result, title: set.title, revealed: true };
  });
}

function apiMyResult_(req) {
  const s = getSession_(req.token, 'student');
  requireChanged_(s);
  const id = norm_(req.setId);
  const row = readTable_('submissions').rows.filter(function (r) {
    return String(r['학생ID']) === s.sid && norm_(r['세트ID']) === id;
  })[0];
  if (!row) throw userErr_('제출 기록이 없어요.', 'NOT_FOUND');
  const set = setsById_()[id];
  if (!set || !set.reveal) {
    return { title: set ? set.title : String(row['세트이름'] || id), revealed: false, myAnswers: decodeAnswers_(row['답안']) };
  }
  return {
    revealed: true,
    title: String(row['세트이름'] || id),
    result: {
      score: Number(row['점수']),
      correct: Number(row['맞은수']),
      count: Number(row['문항수']),
      wrong: parseNumList_(row['틀린문항']),
      blank: parseNumList_(row['비운문항'])
    }
  };
}

/* ───────────── 선생님 API ───────────── */

function apiTeacherLogin_(req) {
  const pw = String(req.password == null ? '' : req.password);
  if (!pw) throw userErr_('비밀번호를 입력해 주세요.');
  return withLock_(function () {
    const acc = teacherAcc_();
    if (!acc.get('hash')) {
      throw userErr_('선생님 비밀번호가 아직 없어요. 구글 시트 메뉴 [내신 관리 → 선생님 비밀번호 정하기]에서 먼저 정해 주세요.', 'NO_TEACHER_PW');
    }
    attemptLogin_(acc, pw, false);
    return { token: newSession_({ role: 'teacher' }) };
  });
}

function essaySummary_(rows, set) {
  const avg = function (arr) { return arr.length ? round1_(arr.reduce(function (a, b) { return a + b; }, 0) / arr.length) : null; };
  const done = rows.filter(function (x) { return x.essay.done; });
  const totals = done.map(function (x) { return x.essay.total; });
  return {
    max: set.essay.max,
    mcqMax: round1_(100 - set.essay.max),
    count: set.essay.points.length,
    graded: done.length,
    bad: rows.filter(function (x) { return x.essay.bad.length; }).map(function (x) { return x.name; }),
    mcqAvg: avg(rows.map(function (x) { return x.essay.mcq; })),
    totalAvg: avg(totals),
    totalMax: totals.length ? Math.max.apply(null, totals) : null,
    totalMin: totals.length ? Math.min.apply(null, totals) : null
  };
}

function apiTeacherToday_(req) {
  getSession_(req.token, 'teacher');
  const today = todayKey_();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.date || '')) ? String(req.date) : today;

  const sets = loadSets_();
  const setById = {};
  sets.forEach(function (x) { setById[x.id] = x; });
  const items = loadItems_();
  const students = readTable_('students').rows.filter(function (r) { return isActive_(r) && norm_(r['이름']); });
  const subs = readTable_('submissions').rows;
  const essays = loadEssays_(); // v1.6.0

  const everDone = {}; // 세트ID → {학생ID: true}
  subs.forEach(function (r) {
    const id = norm_(r['세트ID']);
    (everDone[id] = everDone[id] || {})[String(r['학생ID'])] = true;
  });

  const groups = {};
  const order = [];
  subs.forEach(function (r) {
    if (submissionDate_(r) !== date) return;
    const id = norm_(r['세트ID']);
    if (!groups[id]) { groups[id] = []; order.push(id); }
    groups[id].push(r);
  });

  const out = order.map(function (id) {
    const set = setById[id];
    const its = items[id] || [];
    const rows = groups[id].map(function (r) {
      return {
        name: String(r['이름']).trim(),
        school: String(r['학교']).trim(),
        score: Number(r['점수']),
        correct: Number(r['맞은수']),
        count: Number(r['문항수']),
        wrong: parseNumList_(r['틀린문항']),
        blank: parseNumList_(r['비운문항']),
        time: Utilities.formatDate(submittedAt_(r), CONFIG.TZ, 'HH:mm'),
        essay: essayBrief_(essayInfo_(r, set, items, essays)) // v1.6.0: 서답형 세트만
      };
    });
    if (isEssaySet_(set)) { // 합계가 나온 학생 먼저(합계 순), 그다음 객관식 순
      rows.sort(function (a, b) {
        return (b.essay.done ? 1 : 0) - (a.essay.done ? 1 : 0) || (b.essay.done ? b.essay.total - a.essay.total : 0) ||
          b.essay.mcq - a.essay.mcq || a.name.localeCompare(b.name, 'ko');
      });
    } else rows.sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name, 'ko'); });
    const scores = rows.map(function (x) { return x.score; });
    const n = rows.length;
    const itemRates = its.map(function (it) {
      const wrongCount = rows.filter(function (x) { return x.wrong.indexOf(it.no) >= 0; }).length;
      return {
        no: it.no,
        rate: n ? Math.round((n - wrongCount) / n * 100) : null,
        answer: it.key.join(','),
        unit: it.unit,
        detail: it.detail
      };
    });
    let missing = null;
    if (set && set.school) {
      const done = everDone[id] || {};
      missing = students.filter(function (st) {
        return norm_(st['학교']) === norm_(set.school) && !done[String(st['학생ID'])];
      }).map(function (st) { return String(st['이름']).trim(); });
      missing.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
    }
    return {
      setId: id,
      title: set ? set.title : String(groups[id][0]['세트이름'] || id),
      school: set ? set.school : '',
      reveal: set ? set.reveal : false,
      kind: set ? set.kind : KIND_NAESIN,
      submitted: n,
      avg: n ? round1_(scores.reduce(function (a, b) { return a + b; }, 0) / n) : null,
      max: n ? Math.max.apply(null, scores) : null,
      min: n ? Math.min.apply(null, scores) : null,
      itemRates: itemRates,
      rows: rows,
      missing: missing,
      essay: isEssaySet_(set) ? essaySummary_(rows, set) : null // v1.6.0
    };
  });

  const warnings = [];
  sets.forEach(function (set) {
    if (!set.on) return;
    const p = setProblem_(set, items[set.id]);
    if (p) warnings.push({ setId: set.id, title: set.title, problem: p });
  });

  return { date: date, today: today, sets: out, warnings: warnings };
}

/* ───────────── 학부모 화면 (v1.5.0에 추가) ─────────────
 * 로그인: 학교 + 자녀 이름 + 학부모 비밀번호. 초기 비밀번호는 선생님이 메뉴로 만드는 6자리 번호(해시만 저장).
 * 학부모는 자기 아이 것만. 다른 학생은 반 평균(집계)으로만. 결과 비공개 세트도 학부모에게는 보임.
 */
const PARENT_MIN_AVG_N = 3; // 반 평균은 이 인원 이상 냈을 때만 학부모에게 보여 줌
const PARENT_COLS = { hash: '학부모비밀번호해시', salt: '학부모솔트', fails: '학부모실패횟수', lockUntil: '학부모잠금해제시각' };

function requireParentCols_(t) {
  const missing = Object.keys(PARENT_COLS).map(function (k) { return PARENT_COLS[k]; }).concat(['학부모초기'])
    .filter(function (h) { return !t.has(h); });
  if (missing.length) throw userErr_('학부모 기능을 쓰려면 시트 메뉴 [내신 관리 → ① 시트 탭 만들기]를 한 번 다시 실행해 주세요.', 'SETUP');
}

function parentAcc_(t, rec) {
  return {
    get: function (f) { return rec[PARENT_COLS[f]]; },
    set: function (f, v) { t.set(rec, PARENT_COLS[f], v); }
  };
}

function apiParentLogin_(req) {
  const school = norm_(req.school);
  const name = norm_(req.name);
  const pw = String(req.password == null ? '' : req.password);
  if (!school || !name || !pw) throw userErr_('학교, 자녀 이름, 비밀번호를 모두 입력해 주세요.');
  return withLock_(function () {
    const t = readTable_('students');
    requireParentCols_(t);
    ensureStudentIds_(t);
    const matches = t.rows.filter(function (r) {
      return isActive_(r) && norm_(r['학교']) === school && norm_(r['이름']) === name;
    });
    if (matches.length === 0) throw userErr_('학교와 자녀 이름을 다시 확인해 주세요. 계속 안 되면 선생님께 문의해 주세요.', 'NOT_FOUND');
    if (matches.length > 1) throw userErr_('같은 학교에 이름이 같은 학생이 있어요. 선생님께 문의해 주세요.', 'DUPLICATE');
    const rec = matches[0];
    if (!String(rec['학부모비밀번호해시'] || '')) {
      throw userErr_('아직 학부모 비밀번호가 없어요. 선생님께 초기 비밀번호를 받아 주세요.', 'NO_PARENT_PW');
    }
    attemptLogin_(parentAcc_(t, rec), pw, false);
    const mustChange = isYes_(rec['학부모초기']);
    const token = newSession_({ role: 'parent', sid: String(rec['학생ID']), mustChange: mustChange });
    return { token: token, name: String(rec['이름']).trim(), school: String(rec['학교']).trim(), mustChange: mustChange };
  });
}

function apiParentChangePassword_(req) {
  const s = getSession_(req.token, 'parent');
  const np = String(req.newPassword == null ? '' : req.newPassword);
  if (/\s/.test(np)) throw userErr_('비밀번호에 띄어쓰기는 쓸 수 없어요.');
  if (np.length < 6) throw userErr_('학부모 비밀번호는 6자 이상으로 정해 주세요.');
  if (np.length > 30) throw userErr_('비밀번호가 너무 길어요. 30자 이하로 정해 주세요.');
  const cur = String(req.currentPassword == null ? '' : req.currentPassword);
  if (np === cur) throw userErr_('지금 비밀번호와 다른 비밀번호로 정해 주세요.');
  return withLock_(function () {
    const t = readTable_('students');
    requireParentCols_(t);
    const rec = findStudent_(t, s.sid);
    attemptLogin_(parentAcc_(t, rec), cur, false);
    const salt = newSalt_();
    t.set(rec, '학부모솔트', salt);
    t.set(rec, '학부모비밀번호해시', hashPassword_(np, salt));
    t.set(rec, '학부모초기', '');
    s.mustChange = false;
    saveSession_(s);
    return {};
  });
}

function apiParentReport_(req) {
  const s = getSession_(req.token, 'parent');
  if (s.mustChange) throw userErr_('처음 로그인했어요. 먼저 비밀번호를 바꿔 주세요.', 'MUST_CHANGE');
  const st = findStudent_(readTable_('students'), s.sid);
  const school = norm_(st['학교']);
  const setList = loadSets_();
  const setById = {};
  setList.forEach(function (x) { setById[x.id] = x; });
  const items = loadItems_();
  const kindOf = function (r) { const set = setById[norm_(r['세트ID'])]; return set ? set.kind : KIND_NAESIN; };
  const subsSchool = readTable_('submissions').rows.filter(function (r) { return norm_(r['학교']) === school; });
  // v1.9.0: 고른 시험기간만 (반 평균도 그 기간 안에서)
  const ps = periodScope_(req.period, setList, subsSchool.filter(function (r) { return String(r['학생ID']) === s.sid; }));
  const subsAll = ps ? subsSchool.filter(ps.match) : subsSchool;
  const mineAll = subsAll.filter(function (r) { return String(r['학생ID']) === s.sid; });
  // v1.6.0: 서답형 세트는 합계로, 채점 전이면 추세·반 평균에서 뺌 (다른 세트는 그대로)
  const essays = loadEssays_();
  const subs = applyEssay_(subsAll, setById, items, essays).rows;
  const mine = subs.filter(function (r) { return String(r['학생ID']) === s.sid; });

  // 반 평균(집계): 같은 학교 학생들의 세트별 점수 평균
  const setScores = {};
  subs.forEach(function (r) { const id = norm_(r['세트ID']); (setScores[id] = setScores[id] || []).push(Number(r['점수'])); });
  // 2명뿐이면 평균과 내 점수로 다른 아이 점수를 알 수 있으니, 3명 이상일 때만 평균을 줌
  const avgOf = function (arr) { return arr && arr.length >= PARENT_MIN_AVG_N ? round1_(arr.reduce(function (a, b) { return a + b; }, 0) / arr.length) : null; };

  const recent = mineAll.slice().sort(function (a, b) { return submittedAt_(b) - submittedAt_(a); }).slice(0, 10).map(function (r) {
    const id = norm_(r['세트ID']);
    const set = setById[id];
    const info = essayInfo_(r, set, items, essays);
    return {
      date: submissionDate_(r),
      title: set ? set.title : String(r['세트이름'] || id),
      kind: kindOf(r),
      score: info ? info.total : Number(r['점수']),
      essay: info ? { mcq: info.mcq, mcqMax: info.mcqMax, essay: info.essay, essayMax: info.essayMax, done: info.done } : null,
      correct: Number(r['맞은수']),
      count: Number(r['문항수']),
      wrong: parseNumList_(r['틀린문항']),
      blank: parseNumList_(r['비운문항']),
      classAvg: avgOf(setScores[id]),
      classN: (setScores[id] || []).length >= PARENT_MIN_AVG_N ? (setScores[id] || []).length : null
    };
  });

  // 주차(내신)·회차(모의평가) 추세 + 반 평균
  const trendOf = function (kind, suffix) {
    const rowsMine = mine.filter(function (r) { return kindOf(r) === kind; });
    const me = buildStats_(rowsMine, setById, items, suffix);
    const bySid = {};
    subs.forEach(function (r) { if (kindOf(r) === kind) (bySid[String(r['학생ID'])] = bySid[String(r['학생ID'])] || []).push(r); });
    const weekScores = {};
    Object.keys(bySid).forEach(function (sid) {
      buildStats_(bySid[sid], setById, items, suffix).weeks.forEach(function (w) { (weekScores[w.week] = weekScores[w.week] || []).push(w.score); });
    });
    return {
      weeks: me.weeks.map(function (w) {
        return { week: w.week, label: w.label, score: w.score, classAvg: avgOf(weekScores[w.week]), sets: w.sets.map(function (x) { return { title: x.title, score: x.score }; }) };
      }),
      avg: me.avg
    };
  };

  const all = buildStats_(mineAll, setById, items); // 세부항목은 객관식 문항으로 (채점 전 서답형 세트도 포함)
  return {
    name: String(st['이름']).trim(),
    school: String(st['학교']).trim(),
    submitted: mineAll.length,
    recent: recent,
    naesin: trendOf(KIND_NAESIN, '주차'),
    mock: trendOf(KIND_MOCK, '회'),
    weak: weakTags_(all.tags),
    tags: all.tags,
    periods: ps ? ps.periods : [], // v1.9.0
    period: ps ? ps.selected : ''
  };
}

function setParentCodes_(rowNumbers) {
  return withLock_(function () {
    const t = readTable_('students');
    requireParentCols_(t);
    const out = [];
    t.rows.forEach(function (r) {
      if (rowNumbers.indexOf(r._row) < 0 || !norm_(r['이름'])) return;
      const code = String(100000 + Math.floor(Math.random() * 900000));
      const salt = newSalt_();
      t.set(r, '학부모솔트', salt);
      t.set(r, '학부모비밀번호해시', hashPassword_(code, salt));
      t.set(r, '학부모실패횟수', '');
      t.set(r, '학부모잠금해제시각', '');
      t.set(r, '학부모초기', 'Y');
      out.push({ name: String(r['이름']).trim(), school: String(r['학교']).trim(), code: code });
    });
    return out;
  });
}

function unlockParentRows_(rowNumbers) {
  withLock_(function () {
    const t = readTable_('students');
    requireParentCols_(t);
    t.rows.forEach(function (r) {
      if (rowNumbers.indexOf(r._row) < 0) return;
      t.set(r, '학부모실패횟수', '');
      t.set(r, '학부모잠금해제시각', '');
    });
  });
}

/* ───────────── 학부모 문자용 평가 점수 (v1.3.0에 추가) ─────────────
 * 맥가이7 출석입력 화면의 '평가 채우기' 버튼이 씀. 선생님만.
 * 그날 낸 제출을 학생별로 묶어: 총 맞은 수 / 문항 수, 단원별 맞은 수 / 문항 수.
 */
function apiTeacherEval_(req) {
  getSession_(req.token, 'teacher');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.date || '')) ? String(req.date) : todayKey_();
  const out = evalStudents_(function (r) { return submissionDate_(r) === date; });
  return { date: date, students: out };
}

/* ───────────── 평가 채우기: 테스트를 골라서 (v1.7.0에 추가) ─────────────
 * 시험 친 날과 다른 날(다음 주)의 출석입력 기록에도 채울 수 있게, 날짜 대신 세트로 고름.
 */
function apiTeacherRecentSets_(req) {
  getSession_(req.token, 'teacher');
  const setById = setsById_();
  const by = {};
  readTable_('submissions').rows.forEach(function (r) {
    const id = norm_(r['세트ID']);
    if (!id) return;
    const d = submissionDate_(r);
    if (!by[id]) {
      const set = setById[id];
      by[id] = { setId: id, title: set ? set.title : String(r['세트이름'] || id), school: set ? set.school : String(r['학교']).trim(),
        kind: set ? set.kind : KIND_NAESIN, week: set ? set.week : null, n: 0, firstDate: d, lastDate: d, dates: {} };
    }
    const x = by[id];
    x.n++;
    x.dates[d] = (x.dates[d] || 0) + 1;
    if (d < x.firstDate) x.firstDate = d;
    if (d > x.lastDate) x.lastDate = d;
  });
  const sets = Object.keys(by).map(function (id) {
    const x = by[id];
    x.dates = Object.keys(x.dates).sort().map(function (d) { return { date: d, n: x.dates[d] }; });
    return x;
  });
  sets.sort(function (a, b) { return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : a.title.localeCompare(b.title, 'ko'); });
  return { sets: sets };
}

function apiTeacherEvalSets_(req) {
  getSession_(req.token, 'teacher');
  const ids = (Array.isArray(req.setIds) ? req.setIds : []).map(norm_).filter(function (x) { return x; });
  if (!ids.length) throw userErr_('채울 테스트를 하나 이상 골라 주세요.', 'BAD_REQUEST');
  return { setIds: ids, students: evalStudents_(function (r) { return ids.indexOf(norm_(r['세트ID'])) >= 0; }) };
}

/** 제출 줄을 골라 학생별 총·단원별 맞은 수, 서답형 합계, 학부모 비밀번호 여부로 묶음 (teacherEval·teacherEvalSets 공용) */
function evalStudents_(pick) {
  const setById = setsById_();
  const items = loadItems_();
  const by = {};
  const order = [];
  let essays = null;
  readTable_('submissions').rows.forEach(function (r) {
    if (!pick(r)) return;
    const sid = String(r['학생ID']);
    if (!by[sid]) {
      by[sid] = { name: String(r['이름']).trim(), school: String(r['학교']).trim(), correct: 0, count: 0, sets: [], units: {}, unitOrder: [], essays: [] };
      order.push(sid);
    }
    const st = by[sid];
    const id = norm_(r['세트ID']);
    st.correct += Number(r['맞은수']) || 0;
    st.count += Number(r['문항수']) || 0;
    st.sets.push(setById[id] ? setById[id].title : String(r['세트이름'] || id));
    const info = essayInfo_(r, setById[id], items, essays || (essays = loadEssays_())); // v1.6.0
    if (info) st.essays.push({ title: setById[id].title, mcq: info.mcq, mcqMax: info.mcqMax, essay: info.essay, essayMax: info.essayMax, total: info.total, done: info.done });
    const wrong = parseNumList_(r['틀린문항']);
    const answered = answeredNumbers_(r['답안']);
    (items[id] || []).forEach(function (it) {
      if (answered && answered.indexOf(it.no) < 0) return;
      if (!it.unit) return;
      if (!st.units[it.unit]) { st.units[it.unit] = { unit: it.unit, correct: 0, total: 0 }; st.unitOrder.push(it.unit); }
      st.units[it.unit].total++;
      if (wrong.indexOf(it.no) < 0) st.units[it.unit].correct++;
    });
  });
  // v1.5.0: 학부모 비밀번호를 만들어 둔 학생인지 (평가 채우기가 리포트 링크 줄을 넣을지 정할 때 씀)
  const stTable = readTable_('students');
  const hasParent = {};
  if (stTable.has('학부모비밀번호해시')) {
    stTable.rows.forEach(function (r) { if (norm_(r['학부모비밀번호해시'])) hasParent[String(r['학생ID'])] = true; });
  }
  return order.map(function (sid) {
    const st = by[sid];
    return { name: st.name, school: st.school, correct: st.correct, count: st.count, sets: st.sets, units: st.unitOrder.map(function (u) { return st.units[u]; }), parent: !!hasParent[sid], essays: st.essays };
  });
}

/* ───────────── 누적 리포트 (v1.1.0에 추가) ─────────────
 * 주차: 세트 탭의 '주차' 칸. 비어 있으면 주차별 점수에서 빠짐(세부항목 집계에는 들어감).
 * 주차 점수: 그 주차 세트 점수(100점 환산)의 평균.
 * 약한 세부항목: 2문항 이상 풀었고 정답률 80% 미만인 것 중 낮은 순 3개.
 */

function apiMyTrend_(req) {
  const s = getSession_(req.token, 'student');
  requireChanged_(s);
  findStudent_(readTable_('students'), s.sid);
  const setList = loadSets_();
  const setById = {};
  setList.forEach(function (x) { setById[x.id] = x; });
  const items = loadItems_();
  const mineAll = readTable_('submissions').rows.filter(function (r) { return String(r['학생ID']) === s.sid; });
  // v1.2.0: 결과를 공개한 세트만 학생 추이에 넣음
  const revealed = function (r) { const set = setById[norm_(r['세트ID'])]; return set && set.reveal; };
  // v1.9.0: 고른 시험기간만 (지금 시험기간을 안 정했으면 전부)
  const ps = periodScope_(req.period, setList, mineAll.filter(revealed));
  const mine = ps ? mineAll.filter(ps.match) : mineAll;
  const rows = mine.filter(revealed);
  // v1.4.0: 주차별 점수는 내신만, 모의평가는 회차별로 따로. 세부항목은 함께 집계.
  const isMock = function (r) { const set = setById[norm_(r['세트ID'])]; return set && set.kind === KIND_MOCK; };
  const st = buildStats_(rows.filter(function (r) { return !isMock(r); }), setById, items);
  const mk = buildStats_(rows.filter(isMock), setById, items, '회');
  const all = buildStats_(rows, setById, items);
  st.tags = all.tags;
  return {
    mock: {
      weeks: mk.weeks.map(function (w) {
        return { week: w.week, label: w.label, score: w.score, sets: w.sets.map(function (x) { return { title: x.title, score: x.score }; }) };
      }),
      avg: mk.avg,
      submitted: rows.filter(isMock).length
    },
    hidden: mine.length - rows.length,
    weeks: st.weeks.map(function (w) {
      return { week: w.week, label: w.label, score: w.score, sets: w.sets.map(function (x) { return { title: x.title, score: x.score }; }) };
    }),
    avg: st.avg,
    weak: weakTags_(st.tags),
    tags: st.tags,
    submitted: rows.length,
    unweeked: st.unweeked,
    periods: ps ? ps.periods : [], // v1.9.0
    period: ps ? ps.selected : ''
  };
}

function apiTeacherTrend_(req) {
  getSession_(req.token, 'teacher');
  const setList = loadSets_();
  const setById = {};
  setList.forEach(function (x) { setById[x.id] = x; });
  const allSubs = readTable_('submissions').rows;
  // v1.9.0: 고른 시험기간의 제출만. 지금 기간은 재원생, 지난 기간은 그 기간에 낸 학생(퇴원생 포함)
  const ps = periodScope_(req.period, setList, allSubs);
  const subsP = ps ? allSubs.filter(ps.match) : allSubs;
  const past = !!(ps && !ps.isCurrent);
  const took = {};
  if (past) subsP.forEach(function (r) { took[String(r['학생ID'])] = true; });
  const students = readTable_('students').rows.filter(function (r) {
    if (!norm_(r['이름'])) return false;
    return past ? !!took[String(r['학생ID'])] : isActive_(r);
  });
  const schools = [];
  students.forEach(function (r) {
    const sc = String(r['학교'] == null ? '' : r['학교']).trim();
    if (sc && schools.indexOf(sc) < 0) schools.push(sc);
  });
  schools.sort(function (a, b) { return a.localeCompare(b, 'ko'); });
  const school = schools.indexOf(String(req.school || '')) >= 0 ? String(req.school) : (schools[0] || '');

  const items = loadItems_();
  const kind = req.kind === KIND_MOCK ? KIND_MOCK : KIND_NAESIN; // v1.4.0
  const suffix = kind === KIND_MOCK ? '회' : '주차';
  const kindOf = function (r) { const set = setById[norm_(r['세트ID'])]; return set ? set.kind : KIND_NAESIN; };
  const bySid = {};
  subsP.forEach(function (r) {
    if (kindOf(r) !== kind) return;
    const sid = String(r['학생ID']);
    (bySid[sid] = bySid[sid] || []).push(r);
  });

  const unweeked = {};
  const essays = loadEssays_(); // v1.6.0
  const pendingEssay = {};
  const list = students.filter(function (r) { return norm_(r['학교']) === norm_(school); }).map(function (r) {
    const rows = bySid[String(r['학생ID'])] || [];
    rows.forEach(function (x) {
      const set = setById[norm_(x['세트ID'])];
      if (!set || set.week == null) unweeked[norm_(x['세트ID'])] = set ? set.title : String(x['세트이름'] || x['세트ID']);
    });
    // v1.6.0: 서답형 세트는 합계로, 채점 전이면 주차(회차) 점수에서 뺌. 세부항목은 객관식 문항 그대로
    const ess = applyEssay_(rows, setById, items, essays);
    Object.keys(ess.pending).forEach(function (id) { pendingEssay[id] = (pendingEssay[id] || 0) + ess.pending[id]; });
    const st = buildStats_(ess.rows, setById, items, suffix);
    const stTags = ess.rows.length === rows.length ? st : buildStats_(rows, setById, items, suffix);
    const weeks = {};
    st.weeks.forEach(function (w) { weeks[w.week] = { score: w.score, sets: w.sets.map(function (x) { return { title: x.title, score: x.score }; }) }; });
    return {
      name: String(r['이름']).trim(),
      grade: String(r['학년'] == null ? '' : r['학년']).trim(),
      left: !isActive_(r), // v1.9.0: 지난 기간 보기에서 퇴원생 표시
      weeks: weeks,
      avg: st.avg,
      weak: weakTags_(stTags.tags),
      tags: stTags.tags,
      submitted: rows.length,
      weekDetail: weekDetail_(rows, setById, items, essays) // v1.8.0
    };
  });
  list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });

  const weekNums = [];
  list.forEach(function (x) { Object.keys(x.weeks).forEach(function (k) { if (weekNums.indexOf(Number(k)) < 0) weekNums.push(Number(k)); }); });
  weekNums.sort(function (a, b) { return a - b; });
  const weeks = weekNums.map(function (w) {
    const scores = list.filter(function (x) { return x.weeks[w]; }).map(function (x) { return x.weeks[w].score; });
    return { week: w, label: w + suffix, n: scores.length, avg: scores.length ? round1_(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length) : null };
  });

  return {
    kinds: [KIND_NAESIN, KIND_MOCK],
    kind: kind,
    schools: schools,
    school: school,
    weeks: weeks,
    students: list,
    unweekedSets: Object.keys(unweeked).map(function (id) { return { setId: id, title: unweeked[id] }; }),
    pendingEssay: Object.keys(pendingEssay).map(function (id) { return { setId: id, title: setById[id] ? setById[id].title : id, n: pendingEssay[id] }; }), // v1.6.0
    periods: ps ? ps.periods : [], // v1.9.0
    period: ps ? ps.selected : '',
    pastPeriod: past
  };
}

/* ───────────── 시험기간 (v1.9.0에 추가) ─────────────
 * 설정 탭 '지금시험기간'에 지금 시험기간 이름(예: 2027-1중간)을 둠.
 * 세트 탭 '시험기간' 칸이 빈 세트 = 지금 시험기간. 그래서 평소에는 이 칸을 안 써도 됨.
 * 시험이 끝나면 메뉴 [새 시험기간 시작하기]: 빈 칸에 끝난 기간 이름을 채우고, 지난 세트의 사용 칸을 비우고,
 * (고르면) 재원생 학년을 1 올리고(3학년은 그대로), 지금시험기간을 새 이름으로 바꿈.
 * 누적 리포트·학생 성적 추이·학부모 리포트는 처음에 지금 시험기간만 보여 주고, 지난 기간은 골라서 봄.
 * 지금시험기간이 비어 있으면 예전과 똑같이 전부 보여 줌(거르지 않음).
 */
const PERIOD_KEY = '지금시험기간';
const PERIOD_NOTE = '지금 시험기간 이름이에요. 메뉴 [내신 관리 → 새 시험기간 시작하기]로 바꿔요. 세트 탭 시험기간 칸이 빈 세트는 이 기간이에요.';
const PERIOD_MAX_LEN = 30;

function currentPeriod_() {
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_DEFS.settings.name)) return '';
  const r = readTable_('settings').rows.filter(function (x) { return norm_(x['항목']) === PERIOD_KEY; })[0];
  return r ? String(r['값'] == null ? '' : r['값']).trim() : '';
}

function setSetting_(key, value, note) {
  const t = readTable_('settings');
  const r = t.rows.filter(function (x) { return norm_(x['항목']) === key; })[0];
  if (r) t.set(r, '값', value);
  else t.append({ '항목': key, '값': value, '설명': note || '' });
}

/**
 * 시험기간 고르기. 지금시험기간이 없으면 null(거르지 않음).
 * periods: 이 사람 기록이 있는 지난 기간(세트 탭에 처음 나온 순서) + 지금 기간(맨 뒤, 기록이 없어도)
 * selected: 고른 기간(모르는 이름이면 지금 기간). 이름은 띄어쓰기를 무시하고 비교.
 */
function periodScope_(reqPeriod, setList, rows) {
  const cur = currentPeriod_();
  if (!cur) return null;
  const curKey = norm_(cur);
  const byId = {};
  setList.forEach(function (x) { byId[x.id] = x; });
  const keyOf = function (set) { return set ? norm_(set.period || cur) : ''; };
  const has = {};
  rows.forEach(function (r) { const k = keyOf(byId[norm_(r['세트ID'])]); if (k) has[k] = true; });
  const names = {};
  const order = [];
  setList.forEach(function (x) {
    const k = keyOf(x);
    if (k && k !== curKey && has[k] && !(k in names)) { names[k] = x.period; order.push(k); }
  });
  order.push(curKey);
  names[curKey] = cur;
  const want = norm_(reqPeriod);
  const sel = order.indexOf(want) >= 0 ? want : curKey;
  return {
    current: cur,
    selected: names[sel],
    isCurrent: sel === curKey,
    periods: order.map(function (k) { return { name: names[k], current: k === curKey }; }),
    match: function (r) { return keyOf(byId[norm_(r['세트ID'])]) === sel; }
  };
}

/**
 * 새 시험기간 시작. dryRun이면 바꾸지 않고 무엇이 바뀔지만 돌려줌(메뉴 확인 창용).
 * 새 기간 이름을 미리 적어 둔 세트는 건드리지 않음.
 */
function newPeriod_(oldName, newName, raiseGrade, dryRun) {
  oldName = String(oldName == null ? '' : oldName).trim();
  newName = String(newName == null ? '' : newName).trim();
  if (!oldName) throw userErr_('끝나는 시험기간 이름을 적어 주세요. 예: 2026-2기말');
  if (!newName) throw userErr_('새 시험기간 이름을 적어 주세요. 예: 2027-1중간');
  if (oldName.length > PERIOD_MAX_LEN || newName.length > PERIOD_MAX_LEN) throw userErr_('시험기간 이름은 ' + PERIOD_MAX_LEN + '자 안으로 적어 주세요.');
  if (norm_(oldName) === norm_(newName)) throw userErr_('끝나는 기간과 새 기간 이름이 같아요. 다르게 적어 주세요.');
  const run = function () {
    const sets = readTable_('sets');
    if (!sets.has('시험기간')) throw userErr_('[세트] 탭에 [시험기간] 칸이 없어요. 시트 메뉴 [내신 관리 → ① 시트 탭 만들기]를 먼저 한 번 눌러 주세요.', 'SETUP');
    const res = { oldName: oldName, newName: newName, stamped: [], turnedOff: [], raiseGrade: !!raiseGrade, raised: 0, kept: [], noGrade: [] };
    sets.rows.forEach(function (r) {
      if (!norm_(r['세트ID'])) return;
      const p = String(r['시험기간'] == null ? '' : r['시험기간']).trim();
      if (p && norm_(p) === norm_(newName)) return;
      const title = String(r['세트이름'] == null || r['세트이름'] === '' ? r['세트ID'] : r['세트이름']).trim();
      if (!p) { res.stamped.push(title); if (!dryRun) sets.set(r, '시험기간', oldName); }
      if (isYes_(r['사용'])) { res.turnedOff.push(title); if (!dryRun) sets.set(r, '사용', ''); }
    });
    if (raiseGrade) {
      const st = readTable_('students');
      st.rows.forEach(function (r) {
        if (!norm_(r['이름']) || !isActive_(r)) return;
        const name = String(r['이름']).trim();
        const g = String(r['학년'] == null ? '' : r['학년']).trim();
        const m = g.match(/\d+/);
        if (!m) { res.noGrade.push(name); return; }
        if (Number(m[0]) >= 3) { res.kept.push(name); return; }
        res.raised++;
        if (!dryRun) st.set(r, '학년', g.replace(/\d+/, String(Number(m[0]) + 1)));
      });
    }
    if (!dryRun) setSetting_(PERIOD_KEY, newName, PERIOD_NOTE);
    return res;
  };
  return dryRun ? run() : withLock_(run);
}

function newPeriodText_(x, done) {
  const list = function (arr) { return arr.length > 6 ? arr.slice(0, 6).join(', ') + ' 외 ' + (arr.length - 6) + '개' : arr.join(', '); };
  const lines = [];
  lines.push('· 시험기간 칸이 빈 세트 ' + x.stamped.length + '개' + (done ? '에 "' + x.oldName + '"을(를) 적었어요' : '에 "' + x.oldName + '"을(를) 적어요') + (x.stamped.length ? ' (' + list(x.stamped) + ')' : ''));
  lines.push('· 학생 화면 목록에서 ' + (done ? '내린' : '내릴') + ' 세트 ' + x.turnedOff.length + '개 (사용 칸 Y 지움)');
  if (x.raiseGrade) {
    lines.push('· 재원생 ' + x.raised + '명 학년 +1' + (done ? ' 했어요' : ''));
    if (x.kept.length) lines.push('  (3학년 이상이라 그대로: ' + x.kept.join(', ') + ')');
    if (x.noGrade.length) lines.push('  (학년 칸이 비어 그대로: ' + x.noGrade.join(', ') + ')');
  } else {
    lines.push('· 학년은 그대로');
  }
  lines.push('· 지금 시험기간: ' + x.newName);
  return lines.join('\n');
}

/* ───────────── 서답형 합산 (v1.6.0에 추가) ─────────────
 * 세트 탭 '서답형배점'에 서답형 문항별 만점을 쉼표로 적음 (예: 4,4,4,4,4 → 서답형 20점).
 * 비어 있으면 지금처럼 객관식만(아무것도 바뀌지 않음).
 * 채우면: 객관식 = 맞힌 배점 / 배점 합계 × (100 - 서답형 만점), 서답형 = [서답형] 탭에 선생님이 적은 점수.
 * 합계는 그 세트의 서답형 칸을 모두 채웠을 때만 나옴. 그 전에는 '채점 전'으로 보고 추세·반 평균에서 뺌.
 * 서답형이 있는 세트는 학생에게 점수를 보여 주지 않음(결과공개 칸과 상관없이).
 */
const ESSAY_COL = '서답형'; // 서답형 탭의 문항 칸 이름: 서답형1, 서답형2, …

function parseEssayPoints_(v) {
  const raw = String(v == null ? '' : v).trim();
  if (!raw) return null;
  const parts = raw.split(/[,\/·\s]+/).filter(function (x) { return x; });
  const points = parts.map(Number);
  const bad = '서답형배점은 4,4,4,4,4처럼 문항별 만점을 쉼표로 나눠 적어 주세요 (합계는 100보다 작게)';
  if (!points.length || points.length > 20 || points.some(function (p) { return !(p > 0); })) return { error: bad };
  const max = round1_(points.reduce(function (a, b) { return a + b; }, 0));
  if (!(max < 100)) return { error: bad };
  return { points: points, max: max };
}

function isEssaySet_(set) { return !!(set && set.essay && !set.essay.error); }

/** [서답형] 탭 → { '세트ID|학생ID': 행 }. 탭이 없으면 빈 것 */
function loadEssays_() {
  if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_DEFS.essays.name)) return {};
  const t = readTable_('essays');
  let bySchoolName = null;
  const out = {};
  t.rows.forEach(function (r) {
    const id = norm_(r['세트ID']);
    if (!id) return;
    let sid = String(r['학생ID'] == null ? '' : r['학생ID']).trim();
    if (!sid) { // 학생ID 없이 이름·학교만 적은 줄
      if (!bySchoolName) {
        bySchoolName = {};
        readTable_('students').rows.forEach(function (x) { bySchoolName[norm_(x['학교']) + '|' + norm_(x['이름'])] = String(x['학생ID']); });
      }
      sid = bySchoolName[norm_(r['학교']) + '|' + norm_(r['이름'])] || '';
    }
    if (sid) out[id + '|' + sid] = r;
  });
  return out;
}

/** 제출 한 줄의 객관식·서답형·합계. 서답형이 없는 세트면 null */
function essayInfo_(r, set, items, essays) {
  if (!isEssaySet_(set)) return null;
  const e = set.essay;
  const mcqMax = round1_(100 - e.max);
  const wrong = parseNumList_(r['틀린문항']);
  const answered = answeredNumbers_(r['답안']);
  let got = 0, tot = 0;
  (items[set.id] || []).forEach(function (it) {
    if (answered && answered.indexOf(it.no) < 0) return;
    tot += it.points;
    if (wrong.indexOf(it.no) < 0) got += it.points;
  });
  const mcq = tot > 0 ? round1_(got / tot * mcqMax) : round1_(Number(r['점수']) * mcqMax / 100);
  const rec = essays[set.id + '|' + String(r['학생ID'])];
  const scores = [];
  const bad = [];
  let sum = 0, filled = 0;
  e.points.forEach(function (p, i) {
    const v = rec ? rec[ESSAY_COL + (i + 1)] : '';
    if (v === '' || v == null || String(v).trim() === '') { scores.push(null); return; }
    const n = Number(v);
    if (isNaN(n) || n < 0 || n > p + 1e-9) { scores.push(null); bad.push(i + 1); return; }
    scores.push(n); sum += n; filled++;
  });
  const done = filled === e.points.length;
  const essay = done ? round1_(sum) : null;
  return {
    mcq: mcq, mcqMax: mcqMax, essay: essay, essayMax: e.max,
    total: done ? round1_(mcq + essay) : null,
    done: done, scores: scores, points: e.points, bad: bad
  };
}

/** 추세·평균용: 서답형 세트는 합계로 바꾸고, 채점 전이면 뺌. 다른 세트는 그대로 */
function applyEssay_(rows, setById, items, essays) {
  const out = [];
  const pending = {};
  rows.forEach(function (r) {
    const set = setById[norm_(r['세트ID'])];
    const info = essayInfo_(r, set, items, essays);
    if (!info) { out.push(r); return; }
    if (!info.done) { pending[set.id] = (pending[set.id] || 0) + 1; return; }
    const c = {};
    Object.keys(r).forEach(function (k) { c[k] = r[k]; });
    c['점수'] = info.total;
    out.push(c);
  });
  return { rows: out, pending: pending };
}

function essayBrief_(info) {
  return info ? { mcq: info.mcq, mcqMax: info.mcqMax, essay: info.essay, essayMax: info.essayMax, total: info.total, done: info.done, bad: info.bad } : null;
}

/** 메뉴: 고른 세트의 제출 학생 줄을 [서답형] 탭에 만듦. 이미 있는 줄은 객관식 점수만 새로 씀 */
function makeEssayRows_(setRowNumbers) {
  return withLock_(function () {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss.getSheetByName(SHEET_DEFS.essays.name)) setupSheet_(ss, 'essays');
    const setRows = readTable_('sets').rows.filter(function (r) { return setRowNumbers.indexOf(r._row) >= 0 && norm_(r['세트ID']); });
    const setById = setsById_();
    const items = loadItems_();
    const subs = readTable_('submissions').rows;
    return setRows.map(function (sr) {
      const set = setById[norm_(sr['세트ID'])];
      if (!set.essay) return { title: set.title, error: '세트 탭의 서답형배점 칸이 비어 있어요 (예: 4,4,4,4,4)' };
      if (set.essay.error) return { title: set.title, error: set.essay.error };
      const n = set.essay.points.length;
      ensureEssayCols_(n);
      let t = readTable_('essays');
      const have = {};
      t.rows.forEach(function (x) { if (norm_(x['세트ID']) === set.id && String(x['학생ID'])) have[String(x['학생ID'])] = x; });
      let added = 0, kept = 0;
      subs.filter(function (x) { return norm_(x['세트ID']) === set.id; }).forEach(function (x) {
        const sid = String(x['학생ID']);
        const info = essayInfo_(x, set, items, {});
        if (have[sid]) { t.set(have[sid], '객관식', info.mcq); kept++; return; }
        t.append({ '세트ID': String(sr['세트ID']).trim(), '학생ID': sid, '이름': String(x['이름']).trim(), '학교': String(x['학교']).trim(), '객관식': info.mcq });
        added++;
      });
      writeEssayFormulas_(set.id, n);
      return { title: set.title, added: added, kept: kept, count: n, max: set.essay.max, mcqMax: round1_(100 - set.essay.max) };
    });
  });
}

function ensureEssayCols_(n) {
  const sh = sheet_('essays');
  const lastCol = sh.getLastColumn();
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h == null ? '' : h).trim(); });
  let next = headers.length;
  for (let k = 1; k <= n; k++) {
    if (headers.indexOf(ESSAY_COL + k) < 0) { next++; sh.getRange(1, next).setValue(ESSAY_COL + k).setFontWeight('bold').setBackground('#f1f3f5'); }
  }
  ['객관식', '서답형합계', '합계'].forEach(function (h) {
    if (headers.indexOf(h) < 0) { next++; sh.getRange(1, next).setValue(h).setFontWeight('bold').setBackground('#e9ecef').setFontColor('#868e96'); }
  });
}

function colLetter_(c) {
  let s = '';
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return s;
}

function writeEssayFormulas_(setId, n) {
  const t = readTable_('essays');
  const sh = t.sheet;
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h == null ? '' : h).trim(); });
  const c = function (h) { return headers.indexOf(h) + 1; };
  t.rows.forEach(function (r) {
    if (norm_(r['세트ID']) !== setId) return;
    const cells = [];
    for (let k = 1; k <= n; k++) cells.push(colLetter_(c(ESSAY_COL + k)) + r._row);
    const list = cells.join(',');
    sh.getRange(r._row, c('서답형합계')).setFormula('=IF(COUNT(' + list + ')=0,"",ROUND(SUM(' + list + '),1))');
    sh.getRange(r._row, c('합계')).setFormula('=IF(COUNT(' + list + ')<' + n + ',"",ROUND(' + colLetter_(c('객관식')) + r._row + '+SUM(' + list + '),1))');
  });
}

function setsById_() {
  const m = {};
  loadSets_().forEach(function (x) { m[x.id] = x; });
  return m;
}

/** 한 학생의 제출 기록 → 주차별 점수 + 세부항목 정답률 */
function buildStats_(rows, setById, items, suffix) {
  const byWeek = {};
  const tags = {};
  let unweeked = 0;
  rows.forEach(function (r) {
    const id = norm_(r['세트ID']);
    const set = setById[id];
    const wrong = parseNumList_(r['틀린문항']);
    const answered = answeredNumbers_(r['답안']);
    (items[id] || []).forEach(function (it) {
      if (answered && answered.indexOf(it.no) < 0) return; // 제출 뒤에 추가된 문항은 빼기
      const key = tagKey_(it);
      if (!key) return;
      const t = tags[key] = tags[key] || { tag: key, unit: it.unit, detail: it.detail, correct: 0, total: 0 };
      t.total++;
      if (wrong.indexOf(it.no) < 0) t.correct++;
    });
    if (!set || set.week == null) { unweeked++; return; }
    const w = byWeek[set.week] = byWeek[set.week] || { week: set.week, sets: [] };
    w.sets.push({ setId: id, title: set.title, score: Number(r['점수']) });
  });
  const weeks = Object.keys(byWeek).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
    const w = byWeek[k];
    w.label = k + (suffix || '주차');
    w.score = round1_(w.sets.reduce(function (a, x) { return a + x.score; }, 0) / w.sets.length);
    return w;
  });
  const tagList = Object.keys(tags).map(function (k) {
    const t = tags[k];
    t.rate = Math.round(t.correct / t.total * 100);
    return t;
  }).sort(function (a, b) { return a.rate - b.rate || b.total - a.total || a.tag.localeCompare(b.tag, 'ko'); });
  return {
    weeks: weeks,
    tags: tagList,
    avg: weeks.length ? round1_(weeks.reduce(function (a, w) { return a + w.score; }, 0) / weeks.length) : null,
    unweeked: unweeked
  };
}

/** v1.8.0: 주차(회차)별 자세히 — 세트마다 점수·틀린 문항·비운 문항, 그 주의 세부항목 정답률.
 *  서답형 세트는 합계(채점 전이면 score null, pending true). 주차가 없는 세트는 빠짐 */
function weekDetail_(rows, setById, items, essays) {
  const byWeek = {};
  rows.forEach(function (r) {
    const id = norm_(r['세트ID']);
    const set = setById[id];
    if (!set || set.week == null) return;
    (byWeek[set.week] = byWeek[set.week] || []).push(r);
  });
  const out = {};
  Object.keys(byWeek).forEach(function (k) {
    const wr = byWeek[k];
    out[k] = {
      sets: wr.slice().sort(function (a, b) { return submittedAt_(a) - submittedAt_(b); }).map(function (r) {
        const set = setById[norm_(r['세트ID'])];
        const info = essayInfo_(r, set, items, essays);
        return {
          title: set.title,
          score: info ? info.total : Number(r['점수']),
          pending: !!(info && !info.done),
          correct: Number(r['맞은수']) || 0,
          count: Number(r['문항수']) || 0,
          wrong: parseNumList_(r['틀린문항']),
          blank: parseNumList_(r['비운문항'])
        };
      }),
      tags: buildStats_(wr, setById, items).tags
    };
  });
  return out;
}

function weakTags_(tags) {
  return tags.filter(function (t) { return t.total >= 2 && t.rate < 80; }).slice(0, 3);
}

function tagKey_(it) {
  if (it.unit && it.detail) return it.unit + ' > ' + it.detail;
  return it.detail || it.unit || '';
}

/** 답안 칸 "1:3 2:24 3:-" → [1,2,3]. 읽을 수 없으면 null */
function answeredNumbers_(v) {
  const nums = [];
  String(v == null ? '' : v).split(/\s+/).forEach(function (p) {
    const m = p.match(/^(\d+):/);
    if (m) nums.push(Number(m[1]));
  });
  return nums.length ? nums : null;
}

/* v1.4.0: 세트 종류·학년 */
const KIND_NAESIN = '내신';
const KIND_MOCK = '모의평가';
function parseKind_(v) { return /모의/.test(String(v == null ? '' : v)) ? KIND_MOCK : KIND_NAESIN; }
/** 학년 칸: 1 / "1" / "고1" / "중1" → "1", 비었으면 "" */
function gradeKey_(v) {
  const m = String(v == null ? '' : v).match(/\d+/);
  return m ? String(Number(m[0])) : '';
}

/** 주차 칸: 1 / "1" / "1주차" → 1, 비었으면 null */
function parseWeek_(v) {
  const m = String(v == null ? '' : v).match(/\d+/);
  return m ? Number(m[0]) : null;
}

/* ───────────── 채점 ───────────── */

/**
 * 채점 규칙 (선생님이 정한 것)
 *  - 고른 선지가 정답과 '완전히 같을 때만' 맞음 (부분 점수 없음)
 *  - 비운 문항은 틀림
 *  - 점수는 배점 합계를 100점 만점으로 환산, 소수 첫째 자리까지
 */
function grade_(items, answers) {
  let total = 0, got = 0, correct = 0;
  const wrong = [], blank = [];
  items.forEach(function (it) {
    const ans = answers[it.no] || [];
    total += it.points;
    if (ans.length === 0) { blank.push(it.no); wrong.push(it.no); return; }
    if (sameList_(ans, it.key)) { got += it.points; correct++; }
    else wrong.push(it.no);
  });
  return {
    score: total > 0 ? round1_(got / total * 100) : 0,
    correct: correct,
    count: items.length,
    wrong: wrong,
    blank: blank
  };
}

function cleanAnswers_(items, raw, choices) {
  const out = {};
  items.forEach(function (it) {
    const v = raw[String(it.no)];
    const arr = Array.isArray(v) ? v : [];
    out[it.no] = uniqSorted_(arr.map(Number).filter(function (n) {
      return n % 1 === 0 && n >= 1 && n <= choices;
    }));
  });
  return out;
}

function encodeAnswers_(items, answers) {
  return items.map(function (it) {
    const a = answers[it.no] || [];
    return it.no + ':' + (a.length ? a.join('') : '-');
  }).join(' ');
}

/** 답안 칸 "1:3 2:24 3:-" → [{no:1,choices:[3]}, {no:2,choices:[2,4]}, {no:3,choices:[]}] (v1.2.0) */
function decodeAnswers_(v) {
  const out = [];
  String(v == null ? '' : v).split(/\s+/).forEach(function (p) {
    const m = p.match(/^(\d+):([0-9]*|-)$/);
    if (m) out.push({ no: Number(m[1]), choices: m[2] === '-' ? [] : m[2].split('').map(Number) });
  });
  return out;
}

/** 정답 칸 읽기: "2,4" / "2, 4" / 24 / "②④" 모두 [2,4] */
function parseChoices_(v) {
  if (v === '' || v == null) return [];
  const s = String(v).replace(/[①-⑨]/g, function (c) {
    return String(c.charCodeAt(0) - 0x2460 + 1);
  });
  const nums = [];
  s.split(/[^0-9]+/).filter(Boolean).forEach(function (p) {
    if (p.length > 1) p.split('').forEach(function (d) { nums.push(Number(d)); });
    else nums.push(Number(p));
  });
  return uniqSorted_(nums);
}

/** "3, 12, 15" → [3,12,15] */
function parseNumList_(v) {
  if (v === '' || v == null) return [];
  return String(v).split(/[^0-9]+/).filter(Boolean).map(Number);
}

function sameList_(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function uniqSorted_(arr) {
  const seen = {};
  const out = [];
  arr.forEach(function (n) { if (!seen[n]) { seen[n] = true; out.push(n); } });
  return out.sort(function (a, b) { return a - b; });
}

function round1_(x) { return Math.round(x * 10) / 10; }

/* ───────────── 세트·문항 읽기 ───────────── */

function loadSets_() {
  return readTable_('sets').rows.filter(function (r) { return norm_(r['세트ID']); }).map(function (r) {
    const id = norm_(r['세트ID']);
    let choices = Number(r['선지수']);
    if (!choices || choices % 1 !== 0) choices = CONFIG.DEFAULT_CHOICES;
    choices = Math.max(2, Math.min(9, choices));
    const essay = parseEssayPoints_(r['서답형배점']);
    return {
      id: id,
      title: String(r['세트이름'] == null ? '' : r['세트이름']).trim() || id,
      school: String(r['학교'] == null ? '' : r['학교']).trim(),
      choices: choices,
      on: isYes_(r['사용']),
      week: parseWeek_(r['주차']),
      reveal: isYes_(r['결과공개']) && !essay, // v1.2.0 (v1.6.0: 서답형이 있는 세트는 학생에게 비공개)
      kind: parseKind_(r['종류']),    // v1.4.0
      grade: gradeKey_(r['학년']),    // v1.4.0
      essay: essay,                   // v1.6.0: null이면 객관식만
      period: String(r['시험기간'] == null ? '' : r['시험기간']).trim() // v1.9.0: 비었으면 지금 시험기간
    };
  });
}

function loadItems_() {
  const bySet = {};
  readTable_('items').rows.forEach(function (r) {
    const id = norm_(r['세트ID']);
    if (!id) return;
    const p = r['배점'];
    (bySet[id] = bySet[id] || []).push({
      no: Number(r['번호']),
      key: parseChoices_(r['정답']),
      points: (p === '' || p == null) ? 1 : Number(p),
      unit: String(r['단원'] == null ? '' : r['단원']).trim(),
      detail: String(r['세부항목'] == null ? '' : r['세부항목']).trim()
    });
  });
  Object.keys(bySet).forEach(function (id) {
    bySet[id].sort(function (a, b) { return a.no - b.no; });
  });
  return bySet;
}

/** 세트에 문제가 있으면 이유를, 없으면 '' */
function setProblem_(set, items) {
  if (!items || !items.length) return '문항 탭에 이 세트의 문항이 없어요';
  const seen = {};
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!(it.no > 0) || it.no % 1 !== 0) return '번호 칸이 비었거나 숫자가 아닌 문항이 있어요';
    if (seen[it.no]) return it.no + '번 문항이 두 번 있어요';
    seen[it.no] = true;
    if (!it.key.length) return it.no + '번 정답이 비어 있어요';
    for (let k = 0; k < it.key.length; k++) {
      if (it.key[k] < 1 || it.key[k] > set.choices) return it.no + '번 정답이 선지 수(' + set.choices + ')를 벗어나요';
    }
    if (!(it.points >= 0)) return it.no + '번 배점이 숫자가 아니에요';
    total += it.points;
  }
  if (!(total > 0)) return '배점 합계가 0이에요';
  if (set.essay && set.essay.error) return set.essay.error; // v1.6.0
  return '';
}

function visibleSets_(st, items) {
  const school = norm_(st['학교']);
  const grade = gradeKey_(st['학년']);
  return loadSets_().filter(function (set) {
    return set.on && (!set.school || norm_(set.school) === school) &&
      (!set.grade || set.grade === grade) && // v1.4.0: 학년 칸이 있으면 그 학년만
      !setProblem_(set, items[set.id]);
  }).reverse(); // 시트 아래쪽(최근에 넣은 것)부터
}

function findVisibleSet_(st, items, setId) {
  const id = norm_(setId);
  const set = visibleSets_(st, items).filter(function (x) { return x.id === id; })[0];
  if (!set) throw userErr_('이 세트는 지금 풀 수 없어요. 선생님께 말씀해 주세요.', 'NO_SET');
  return set;
}

/* ───────────── 학생·로그인 ───────────── */

function isActive_(r) { return norm_(r['상태']) !== '퇴원'; }

function isYes_(v) {
  if (v === true) return true;
  return ['Y', 'O', '예', '네', '사용', 'TRUE', '1'].indexOf(String(v == null ? '' : v).trim().toUpperCase()) >= 0;
}

function findStudent_(t, sid) {
  const rec = t.rows.filter(function (r) { return String(r['학생ID']) === String(sid) && isActive_(r); })[0];
  if (!rec) throw authErr_();
  return rec;
}

function ensureStudentIds_(t) {
  let max = 0;
  t.rows.forEach(function (r) {
    const m = String(r['학생ID'] == null ? '' : r['학생ID']).match(/^S(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  t.rows.forEach(function (r) {
    if (!norm_(r['학생ID']) && norm_(r['이름'])) {
      max++;
      t.set(r, '학생ID', 'S' + ('000' + max).slice(-4));
    }
  });
}

function requireChanged_(s) {
  if (s.mustChange) throw userErr_('처음 로그인했어요. 먼저 비밀번호를 바꿔 주세요.', 'MUST_CHANGE');
}

function studentAcc_(t, rec) {
  const map = { hash: '비밀번호해시', salt: '솔트', fails: '실패횟수', lockUntil: '잠금해제시각' };
  return {
    get: function (f) { return rec[map[f]]; },
    set: function (f, v) { t.set(rec, map[f], v); }
  };
}

function teacherAcc_() {
  const t = readTable_('settings');
  const byKey = {};
  t.rows.forEach(function (r) { byKey[norm_(r['항목'])] = r; });
  return {
    get: function (f) { const r = byKey[TEACHER_KEYS[f]]; return r ? r['값'] : ''; },
    set: function (f, v) {
      const key = TEACHER_KEYS[f];
      if (byKey[key]) t.set(byKey[key], '값', v);
      else { t.append({ '항목': key, '값': v }); byKey[key] = { '값': v, _row: t.sheet.getLastRow() }; }
    }
  };
}

/**
 * 비밀번호 확인 + 잠금 처리. 학생·선생님 공통.
 * allowDefault: 해시가 비어 있으면 0000을 받아 줄지
 */
function attemptLogin_(acc, pw, allowDefault) {
  const now = now_().getTime();
  const lockUntil = toMillis_(acc.get('lockUntil'));
  if (lockUntil && lockUntil > now) {
    const mins = Math.ceil((lockUntil - now) / 60000);
    throw userErr_('비밀번호를 여러 번 틀려서 잠겼어요. ' + mins + '분 뒤에 다시 해 주세요.', 'LOCKED');
  }
  const hash = String(acc.get('hash') == null ? '' : acc.get('hash'));
  const ok = hash ? hashPassword_(pw, acc.get('salt')) === hash
                  : (allowDefault && pw === CONFIG.DEFAULT_PASSWORD);
  if (!ok) {
    const fails = (Number(acc.get('fails')) || 0) + 1;
    if (fails >= CONFIG.MAX_FAILS) {
      acc.set('fails', 0);
      acc.set('lockUntil', new Date(now + CONFIG.LOCK_MINUTES * 60000).toISOString());
      throw userErr_('비밀번호를 ' + CONFIG.MAX_FAILS + '번 틀려서 ' + CONFIG.LOCK_MINUTES + '분 동안 잠겼어요.', 'LOCKED');
    }
    acc.set('fails', fails);
    throw userErr_('비밀번호가 틀렸어요. (' + (CONFIG.MAX_FAILS - fails) + '번 더 틀리면 잠겨요)', 'BADPW');
  }
  if (Number(acc.get('fails')) || acc.get('lockUntil')) {
    acc.set('fails', 0);
    acc.set('lockUntil', '');
  }
  return { mustChange: !hash };
}

function hashPassword_(pw, salt) {
  let v = String(salt) + '|' + String(pw);
  for (let i = 0; i < CONFIG.HASH_ROUNDS; i++) {
    v = toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v, Utilities.Charset.UTF_8));
  }
  return v;
}

function toHex_(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    const h = (bytes[i] & 0xff).toString(16);
    s += h.length === 1 ? '0' + h : h;
  }
  return s;
}

function newSalt_() { return Utilities.getUuid().replace(/-/g, ''); }

/* ───────────── 로그인 유지(세션) ───────────── */

function newSession_(data) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('sess:' + token, JSON.stringify(data), CONFIG.SESSION_SECONDS);
  return token;
}

function getSession_(token, role) {
  if (!token) throw authErr_();
  const raw = CacheService.getScriptCache().get('sess:' + String(token));
  if (!raw) throw authErr_();
  const s = JSON.parse(raw);
  if (role && s.role !== role) throw authErr_();
  s.token = String(token);
  return s;
}

function saveSession_(s) {
  const copy = {};
  Object.keys(s).forEach(function (k) { if (k !== 'token') copy[k] = s[k]; });
  CacheService.getScriptCache().put('sess:' + s.token, JSON.stringify(copy), CONFIG.SESSION_SECONDS);
}

/* ───────────── 시트 읽고 쓰기 ───────────── */

function sheet_(key) {
  const def = SHEET_DEFS[key];
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(def.name);
  if (!sh) throw userErr_('구글 시트에 [' + def.name + '] 탭이 없어요. 시트 메뉴 [내신 관리 → 시트 탭 만들기]를 먼저 실행해 주세요.', 'SETUP');
  return sh;
}

function readTable_(key) {
  const def = SHEET_DEFS[key];
  const sh = sheet_(key);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  const values = lastRow > 0 && lastCol > 0 ? sh.getRange(1, 1, lastRow, lastCol).getValues() : [[]];
  const headers = values[0].map(function (h) { return String(h == null ? '' : h).trim(); });
  const col = {};
  headers.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
  def.headers.forEach(function (h) {
    if (!(h in col)) throw userErr_('[' + def.name + '] 탭에 [' + h + '] 칸이 없어요. 시트 메뉴 [내신 관리 → 시트 탭 만들기]를 다시 실행해 주세요.', 'SETUP');
  });
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every(function (v) { return v === '' || v == null; })) continue;
    const obj = { _row: r + 1 };
    headers.forEach(function (h, i) { if (h && !(h in obj)) obj[h] = row[i]; });
    rows.push(obj);
  }
  if (key === 'submissions') repairSubmissionRows_(rows); // v1.6.1
  // v1.6.1: 글자 칸(def.text)은 쓰기 전에 '글자' 형식으로. appendRow는 이 형식을 무시하고
  // "1, 2, 9" 같은 글자를 날짜로 바꿔 버려서, setValues로 바꿈
  const isText = function (h) { return !!(def.text && def.text.indexOf(h) >= 0); };
  return {
    sheet: sh,
    rows: rows,
    has: function (header) { return header in col; },
    set: function (rowObj, header, value) {
      if (!(header in col)) throw userErr_('[' + def.name + '] 탭에 [' + header + '] 칸이 없어요. 시트 메뉴 [내신 관리 → 시트 탭 만들기]를 다시 실행해 주세요.', 'SETUP');
      const cell = sh.getRange(rowObj._row, col[header] + 1);
      if (isText(header)) cell.setNumberFormat('@');
      cell.setValue(value);
      rowObj[header] = value;
    },
    append: function (obj) {
      const vals = headers.map(function (h) { return (h && h in obj) ? obj[h] : ''; });
      const row = sh.getLastRow() + 1;
      if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
      headers.forEach(function (h, i) { if (h && isText(h)) sh.getRange(row, i + 1).setNumberFormat('@'); });
      sh.getRange(row, 1, 1, vals.length).setValues([vals]);
    }
  };
}

function isDate_(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

/** v1.6.1: 틀린문항·비운문항 칸이 시트에서 날짜로 바뀌어 있으면(예: "1, 2, 9" → 2001-02-09) 답안과 정답으로 다시 계산 */
function repairSubmissionRows_(rows) {
  let items = null;
  rows.forEach(function (r) {
    if (!isDate_(r['틀린문항']) && !isDate_(r['비운문항'])) return;
    if (!items) items = loadItems_();
    const its = items[norm_(r['세트ID'])];
    const decoded = decodeAnswers_(r['답안']);
    if (!its || !decoded.length) return;
    const answers = {};
    decoded.forEach(function (a) { answers[a.no] = a.choices; });
    const g = grade_(its, answers);
    r['틀린문항'] = g.wrong.join(', ');
    r['비운문항'] = g.blank.join(', ');
  });
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw userErr_('지금 제출하는 사람이 많아요. 잠시 뒤 다시 눌러 주세요.', 'BUSY');
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/* ───────────── 날짜·기타 ───────────── */

function now_() { return new Date(); }

function todayKey_() { return Utilities.formatDate(now_(), CONFIG.TZ, 'yyyy-MM-dd'); }

function toMillis_(v) {
  if (v === '' || v == null) return 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (/^\d{10,}$/.test(String(v).trim())) return Number(String(v).trim());
  const t = Date.parse(String(v));
  return isNaN(t) ? 0 : t;
}

function submittedAt_(r) {
  const v = r['제출시각'];
  if (v instanceof Date) return v;
  const t = toMillis_(v);
  return t ? new Date(t) : new Date(0);
}

function submissionDate_(r) {
  const v = r['제출시각'];
  if (v instanceof Date || (v && !isNaN(Date.parse(String(v))))) {
    return Utilities.formatDate(submittedAt_(r), CONFIG.TZ, 'yyyy-MM-dd');
  }
  const d = r['날짜'];
  if (d instanceof Date) return Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd');
  return String(d == null ? '' : d).trim();
}

function norm_(v) { return String(v == null ? '' : v).replace(/\s+/g, ''); }

/* ───────────── 시트 메뉴 (선생님만 씀) ───────────── */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('내신 관리')
    .addItem('① 시트 탭 만들기 (처음 한 번)', 'menuSetup')
    .addItem('② 선생님 비밀번호 정하기', 'menuSetTeacherPassword')
    .addSeparator()
    .addItem('선택한 학생 비밀번호 0000으로 되돌리기', 'menuResetStudentPassword')
    .addItem('선택한 학생 잠금 풀기', 'menuUnlockStudent')
    .addSeparator()
    .addItem('선택한 학생 학부모 초기 비밀번호 만들기', 'menuParentCodes')
    .addItem('선택한 학생 학부모 잠금 풀기', 'menuUnlockParent')
    .addSeparator()
    .addItem('선택한 세트 서답형 입력표 만들기', 'menuEssaySheet')
    .addSeparator()
    .addItem('새 시험기간 시작하기 (시험이 끝났을 때)', 'menuNewPeriod')
    .addSeparator()
    .addItem('서버 버전 보기', 'menuVersion')
    .addToUi();
}

function menuSetup() {
  setupSheets_();
  SpreadsheetApp.getUi().alert('탭을 만들었어요: 학생, 세트, 문항, 제출, 서답형, 숙제검사, 설정\n(이미 있던 탭과 자료는 그대로예요)\n\n처음이면 다음: 메뉴 [내신 관리 → ② 선생님 비밀번호 정하기]');
}

function menuSetTeacherPassword() {
  const ui = SpreadsheetApp.getUi();
  const a = ui.prompt('선생님 비밀번호 정하기', CONFIG.MIN_TEACHER_PW + '자 이상으로 입력해 주세요. (입력한 글자가 화면에 보이니 주변을 확인하세요)', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  const b = ui.prompt('한 번 더 입력', '같은 비밀번호를 한 번 더 입력해 주세요.', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  if (a.getResponseText() !== b.getResponseText()) { ui.alert('두 번 입력한 비밀번호가 달라요. 다시 해 주세요.'); return; }
  try {
    setTeacherPassword_(a.getResponseText());
    ui.alert('선생님 비밀번호를 저장했어요. (시트에는 알아볼 수 없는 해시로만 저장돼요)');
  } catch (e) {
    ui.alert(e.message);
  }
}

function menuResetStudentPassword() {
  const ui = SpreadsheetApp.getUi();
  const rows = selectedStudentRows_();
  if (!rows) return;
  const ok = ui.alert('비밀번호 되돌리기', rows.names.join(', ') + '\n\n이 학생들의 비밀번호를 0000으로 되돌릴까요? (다음 로그인 때 새 비밀번호를 정하게 돼요)', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  resetStudentRows_(rows.rows);
  ui.alert('되돌렸어요.');
}

function menuUnlockStudent() {
  const ui = SpreadsheetApp.getUi();
  const rows = selectedStudentRows_();
  if (!rows) return;
  unlockStudentRows_(rows.rows);
  ui.alert('잠금을 풀었어요: ' + rows.names.join(', '));
}

function menuParentCodes() {
  const ui = SpreadsheetApp.getUi();
  const rows = selectedStudentRows_();
  if (!rows) return;
  const ok = ui.alert('학부모 초기 비밀번호 만들기', rows.names.join(', ') + '\n\n이 학생들의 학부모 초기 비밀번호(6자리)를 새로 만들까요? 예전 학부모 비밀번호는 더 이상 쓸 수 없게 돼요.', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  const list = setParentCodes_(rows.rows);
  const html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:14px;line-height:1.8">' +
    '<p><b>이 창을 닫으면 번호를 다시 볼 수 없어요.</b> 복사해서 학부모님께 문자로 보내 주세요.<br>시트에는 알아볼 수 없는 해시로만 저장돼요.</p>' +
    '<textarea style="width:100%;height:260px;font-size:14px" onclick="this.select()">' +
    list.map(function (x) { return x.name + ' (' + x.school + ') 학부모 초기 비밀번호: ' + x.code; }).join('\n') +
    '</textarea><p>학부모 화면: 학생 화면 주소 뒤에 parent.html (예: …/naesin/parent.html)<br>처음 로그인하면 새 비밀번호로 바꾸게 돼요.</p></div>'
  ).setWidth(520).setHeight(440);
  ui.showModalDialog(html, '학부모 초기 비밀번호');
}

function menuUnlockParent() {
  const ui = SpreadsheetApp.getUi();
  const rows = selectedStudentRows_();
  if (!rows) return;
  unlockParentRows_(rows.rows);
  ui.alert('학부모 잠금을 풀었어요: ' + rows.names.join(', '));
}

function menuEssaySheet() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEET_DEFS.sets.name) {
    ui.alert('[세트] 탭에서 서답형이 있는 세트의 행을 선택한 다음 다시 눌러 주세요.');
    return;
  }
  const range = sh.getActiveRange();
  const nums = [];
  for (let r = range.getRow(); r < range.getRow() + range.getNumRows(); r++) if (r >= 2) nums.push(r);
  const res = makeEssayRows_(nums);
  if (!res.length) { ui.alert('세트 행을 선택해 주세요.'); return; }
  ui.alert('서답형 입력표', res.map(function (x) {
    if (x.error) return '· ' + x.title + ': ' + x.error;
    return '· ' + x.title + ': 새로 ' + x.added + '명' + (x.kept ? ', 이미 있던 ' + x.kept + '명은 점수 칸 그대로' : '') +
      ' (객관식 ' + x.mcqMax + '점 + 서답형 ' + x.max + '점, 서답형 ' + x.count + '칸)';
  }).join('\n') + '\n\n[서답형] 탭에서 서답형1~ 칸에 점수를 적어 주세요. 0점은 0, 아직 채점 안 했으면 비워 두세요.\n앱에서 OMR을 늦게 낸 학생이 있으면 이 메뉴를 다시 누르면 줄이 더해져요.', ui.ButtonSet.OK);
}

function menuNewPeriod() { // v1.9.0
  const ui = SpreadsheetApp.getUi();
  const title = '새 시험기간 시작하기';
  let oldName = currentPeriod_();
  if (!oldName) {
    const a = ui.prompt(title + ' (1/3)', '지금까지 쓴 세트들의 시험기간 이름을 적어 주세요.\n예: 2026-2기말', ui.ButtonSet.OK_CANCEL);
    if (a.getSelectedButton() !== ui.Button.OK) return;
    oldName = a.getResponseText().trim();
  }
  const b = ui.prompt(title + ' (2/3)', '끝나는 시험기간: ' + oldName + '\n\n새로 시작하는 시험기간 이름을 적어 주세요.\n예: 2027-1중간', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  const newName = b.getResponseText().trim();
  const g = ui.alert(title + ' (3/3)', '재원생 학년을 1씩 올릴까요?\n\n2학기 기말이 끝나고 새 학년이 될 때만 [예]를 눌러 주세요. 3학년은 올리지 않아요.', ui.ButtonSet.YES_NO_CANCEL);
  if (g !== ui.Button.YES && g !== ui.Button.NO) return;
  const raise = g === ui.Button.YES;
  let plan;
  try { plan = newPeriod_(oldName, newName, raise, true); } catch (e) { ui.alert(e.message); return; }
  const ok = ui.alert('이대로 할까요?', newPeriodText_(plan, false) +
    '\n\n지난 기록은 지워지지 않고, 누적 리포트·성적 추이·학부모 화면에서 시험기간을 골라 볼 수 있어요.' +
    (raise ? '\n학년은 되돌리기 번거로우니 한 번 더 확인해 주세요.' : ''), ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  try {
    const res = newPeriod_(oldName, newName, raise, false);
    ui.alert('새 시험기간을 시작했어요', newPeriodText_(res, true) + '\n\n이제 새 세트는 시험기간 칸을 비워 두고 넣으면 돼요.', ui.ButtonSet.OK);
  } catch (e) {
    ui.alert(e.message);
  }
}

function menuVersion() {
  SpreadsheetApp.getUi().alert('서버 버전: ' + SERVER_VERSION);
}

function selectedStudentRows_() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEET_DEFS.students.name) {
    ui.alert('[학생] 탭에서 학생 행을 선택한 다음 다시 눌러 주세요.');
    return null;
  }
  const range = sh.getActiveRange();
  const nums = [];
  for (let r = range.getRow(); r < range.getRow() + range.getNumRows(); r++) if (r >= 2) nums.push(r);
  const t = readTable_('students');
  const recs = t.rows.filter(function (x) { return nums.indexOf(x._row) >= 0; });
  if (!recs.length) { ui.alert('학생 행을 선택해 주세요.'); return null; }
  return { rows: recs.map(function (x) { return x._row; }), names: recs.map(function (x) { return String(x['이름']); }) };
}

/* 메뉴가 쓰는 기능 (테스트도 이 함수들을 씀) */

/** 탭 하나를 만들거나, 빠진 칸만 오른쪽에 더함 (이미 있는 자료는 그대로) */
function setupSheet_(ss, key) {
  const def = SHEET_DEFS[key];
  const sh = ss.getSheetByName(def.name) || ss.insertSheet(def.name);
  const lastCol = sh.getLastColumn();
  const existing = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h == null ? '' : h).trim(); }) : [];
  while (existing.length && !existing[existing.length - 1]) existing.pop();
  const headers = existing.slice();
  def.headers.concat(def.extra || []).forEach(function (h) { if (headers.indexOf(h) < 0) headers.push(h); });
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#f1f3f5');
  sh.setFrozenRows(1);
  const maxRows = Math.max(sh.getMaxRows() - 1, 1);
  headers.forEach(function (h, i) {
    const cell = sh.getRange(1, i + 1);
    if (def.system && def.system.indexOf(h) >= 0) cell.setBackground('#e9ecef').setFontColor('#868e96');
    if (def.notes && def.notes[h]) cell.setNote(def.notes[h]);
    if (def.text && def.text.indexOf(h) >= 0) sh.getRange(2, i + 1, maxRows, 1).setNumberFormat('@');
  });
}

function setupSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEET_DEFS).forEach(function (key) { setupSheet_(ss, key); });
  const st = readTable_('settings');
  const have = {};
  st.rows.forEach(function (r) { have[norm_(r['항목'])] = true; });
  [
    [TEACHER_KEYS.hash, '메뉴 [② 선생님 비밀번호 정하기]로 정해요. 직접 쓰지 마세요.'],
    [TEACHER_KEYS.salt, '자동'],
    [TEACHER_KEYS.fails, '자동'],
    [TEACHER_KEYS.lockUntil, '자동']
  ].forEach(function (pair) {
    if (!have[pair[0]]) st.append({ '항목': pair[0], '값': '', '설명': pair[1] });
  });
  ss.getSheets().forEach(function (sh) {
    const n = sh.getName();
    if ((n === '시트1' || n === 'Sheet1') && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
}

function setTeacherPassword_(pw) {
  pw = String(pw == null ? '' : pw);
  if (/\s/.test(pw)) throw userErr_('비밀번호에 띄어쓰기는 쓸 수 없어요.');
  if (pw.length < CONFIG.MIN_TEACHER_PW) throw userErr_('선생님 비밀번호는 ' + CONFIG.MIN_TEACHER_PW + '자 이상으로 정해 주세요.');
  withLock_(function () {
    const acc = teacherAcc_();
    const salt = newSalt_();
    acc.set('salt', salt);
    acc.set('hash', hashPassword_(pw, salt));
    acc.set('fails', 0);
    acc.set('lockUntil', '');
  });
}

function resetStudentRows_(rowNumbers) {
  withLock_(function () {
    const t = readTable_('students');
    t.rows.forEach(function (r) {
      if (rowNumbers.indexOf(r._row) < 0) return;
      ['비밀번호해시', '솔트', '실패횟수', '잠금해제시각'].forEach(function (h) { t.set(r, h, ''); });
    });
  });
}

function unlockStudentRows_(rowNumbers) {
  withLock_(function () {
    const t = readTable_('students');
    t.rows.forEach(function (r) {
      if (rowNumbers.indexOf(r._row) < 0) return;
      t.set(r, '실패횟수', '');
      t.set(r, '잠금해제시각', '');
    });
  });
}
