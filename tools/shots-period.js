// v1.9.0 화면 확인 + 캡처: 새 시험기간을 시작한 뒤 (가짜 자료만)
// 지난 기간(2026-2기말) = devserver의 가짜 기록, 지금 기간(2027-1중간) = 아래에서 새로 만든 기록
const assert = require('assert');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { start, DEMO_PARENT_PW } = require('./devserver');

const OLD_P = '2026-2기말';
const NEW_P = '2027-1중간';

function setupNewPeriod(g) {
  const at = (iso) => { g.clock.now = Date.parse(iso); };
  at('2026-12-18T17:00:00+09:00');
  g.ctx.newPeriod_(OLD_P, NEW_P, true, false);
  const st = g.sheet('학생');
  const col = (h) => st.data[0].indexOf(h) + 1;
  st.setCell(st.objects().find((x) => x.이름 === '가상학생03')._row, col('상태'), '퇴원');
  st.addRow({ 이름: '가상학생14', 학교: '샘플고A', 학년: '3' }); // 새로 들어온 학생 (가짜)

  const sets = g.sheet('세트');
  const tags = ['시어의 의미', '표현상 특징', '화자의 태도'];
  const keys = {};
  [1, 2].forEach((w) => {
    const id = 'DEMO-N-' + w;
    sets.addRow({ 세트ID: id, 세트이름: `[가짜] ${w}주차 현대시 점검`, 학교: '샘플고A', 사용: 'Y', 주차: w, 결과공개: 'Y' }); // 시험기간 비움 = 지금 기간
    keys[id] = [];
    for (let i = 1; i <= 10; i++) {
      const k = ((i * 3 + w) % 5) + 1;
      keys[id].push(k);
      g.sheet('문항').addRow({ 세트ID: id, 번호: i, 정답: String(k), 단원: '현대시', 세부항목: tags[(i - 1) % 3] });
    }
  });
  const login = (name) => {
    let r = g.call('studentLogin', { school: '샘플고A', name, password: 'demo1234' });
    if (!r.ok) {
      r = g.call('studentLogin', { school: '샘플고A', name, password: '0000' });
      g.call('changePassword', { token: r.token, currentPassword: '0000', newPassword: 'demo1234' });
    }
    return r.token;
  };
  const wrongs = { // 가짜 학생별 틀린 문항 번호
    'DEMO-N-1': { 가상학생01: [3], 가상학생02: [1, 4, 7, 9], 가상학생04: [1, 2, 4, 7, 10], 가상학생05: [4, 7] },
    'DEMO-N-2': { 가상학생01: [], 가상학생02: [4, 7], 가상학생04: [1, 4, 7] }
  };
  [['DEMO-N-1', '2027-01-09T16:00:00+09:00'], ['DEMO-N-2', '2027-01-16T16:00:00+09:00']].forEach(([id, d]) => {
    at(d);
    Object.entries(wrongs[id]).forEach(([name, wr]) => {
      const answers = {};
      keys[id].forEach((k, i) => { answers[i + 1] = [wr.includes(i + 1) ? (k % 5) + 1 : k]; });
      const r = g.call('submit', { token: login(name), setId: id, answers });
      if (!r.ok) throw new Error(name + ' ' + id + ' ' + r.error);
      g.advance(150000);
    });
  });
}

(async () => {
  const { server, url } = await start(8766, { setup: setupNewPeriod });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [];
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  };
  try {
    // 선생님 누적 리포트: 지금 기간
    const tctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1.5, locale: 'ko-KR' });
    const tp = await tctx.newPage(); watch(tp);
    await tp.goto(url + '/report.html');
    await tp.fill('input[type=password]', 'demo-teacher');
    await tp.click('button[type=submit]');
    await tp.waitForSelector('tr.stu');
    const opts = await tp.$$eval('select[aria-label="시험기간"] option', (n) => n.map((x) => [x.value, x.textContent, x.selected]));
    assert.deepStrictEqual(opts, [[OLD_P, OLD_P, false], [NEW_P, NEW_P + ' (지금)', true]]);
    assert.ok(await tp.isVisible('select[aria-label="시험기간"]'));
    assert.ok((await tp.textContent('.sub')).startsWith(NEW_P + ' · 내신 · 샘플고A · 재원생 6명 · 1주차~2주차'), await tp.textContent('.sub'));
    assert.deepStrictEqual(await tp.$$eval('thead th.wk', (n) => n.map((x) => x.textContent)), ['1주차', '2주차']);
    const names = await tp.$$eval('tr.stu td.name', (n) => n.map((x) => x.textContent.replace('▸', '')));
    assert.ok(!names.some((x) => x.startsWith('가상학생03')), '퇴원생은 지금 기간에 없음');
    assert.ok(names.some((x) => x.startsWith('가상학생14')), '새 학생은 보임');
    assert.ok(names.every((x) => x.includes('3학년')), '학년이 올라감');
    await tp.click('tr.stu:has-text("가상학생02")');
    await tp.waitForSelector('tr.detail .chart');
    await tp.screenshot({ path: 'shots/v19-t1-report-now.png', fullPage: true });

    // 지난 기간 고르기
    await tp.selectOption('select[aria-label="시험기간"]', OLD_P);
    await tp.waitForFunction((p) => document.querySelector('.sub').textContent.startsWith(p), OLD_P);
    assert.deepStrictEqual(await tp.$$eval('thead th.wk', (n) => n.map((x) => x.textContent)), ['1주차', '2주차', '3주차', '4주차']);
    assert.ok((await tp.textContent('.note')).includes('지난 시험기간'));
    const oldNames = await tp.$$eval('tr.stu td.name', (n) => n.map((x) => x.textContent.replace('▸', '')));
    assert.ok(oldNames.some((x) => x === '가상학생03퇴원'), JSON.stringify(oldNames));
    assert.ok(oldNames.every((x) => !x.includes('학년')), '지난 기간에는 지금 학년을 안 보여 줌');
    assert.ok(!oldNames.some((x) => x.startsWith('가상학생14')), '그때 없던 학생은 안 보임');
    assert.ok((await tp.textContent('.sub')).includes('응시 학생'));
    await tp.screenshot({ path: 'shots/v19-t2-report-past.png', fullPage: true });

    // 학생: 내 성적 추이
    const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
    const sp = await sctx.newPage(); watch(sp);
    await sp.goto(url + '/index.html');
    await sp.waitForSelector('#school option[value="샘플고A"]', { state: 'attached' });
    await sp.selectOption('#school', '샘플고A');
    await sp.fill('#name', '가상학생02');
    await sp.fill('#pw', 'demo1234');
    await sp.click('button[type=submit]');
    await sp.waitForSelector('.set');
    const homeTitles = await sp.$$eval('.set-title', (n) => n.map((x) => x.textContent));
    assert.deepStrictEqual(homeTitles.sort(), ['[가짜] 1주차 현대시 점검', '[가짜] 2주차 현대시 점검'], '지난 세트는 학생 목록에서 내려감');
    await sp.screenshot({ path: 'shots/v19-s0-home.png', fullPage: true });
    await sp.click('text=내 성적 추이 보기');
    await sp.waitForSelector('.ptabs');
    assert.deepStrictEqual(await sp.$$eval('.ptab', (n) => n.map((x) => [x.textContent, x.classList.contains('on')])), [[OLD_P, false], [NEW_P + '지금', true]]);
    assert.ok(!(await sp.textContent('#app')).includes('고전시가'), '지금 기간에는 지난 기간 세부항목이 없음');
    await sp.screenshot({ path: 'shots/v19-s1-trend-now.png', fullPage: true });
    await sp.click('.ptab:has-text("' + OLD_P + '")');
    await sp.waitForSelector('.ptab.on:has-text("' + OLD_P + '")');
    assert.ok((await sp.textContent('#app')).includes('고전시가'));
    await sp.screenshot({ path: 'shots/v19-s2-trend-past.png', fullPage: true });

    // 학부모 리포트 (가상학생02 학부모, 이미 비밀번호를 바꾼 상태)
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR' });
    const pp = await pctx.newPage(); watch(pp);
    await pp.goto(url + '/parent.html');
    await pp.waitForSelector('#school option[value="샘플고A"]', { state: 'attached' });
    await pp.selectOption('#school', '샘플고A');
    await pp.fill('#name', '가상학생02');
    await pp.fill('#pw', DEMO_PARENT_PW);
    await pp.click('button[type=submit]');
    await pp.waitForSelector('.rec');
    assert.deepStrictEqual(await pp.$$eval('.ptab', (n) => n.map((x) => [x.textContent, x.classList.contains('on')])), [[OLD_P, false], [NEW_P + '지금', true]]);
    const recNow = await pp.$$eval('.rec-title', (n) => n.map((x) => x.textContent));
    assert.deepStrictEqual(recNow, ['[가짜] 2주차 현대시 점검', '[가짜] 1주차 현대시 점검']);
    const ptext = await pp.textContent('main');
    for (const other of ['가상학생01', '가상학생03', '가상학생04', '가상학생05']) assert.ok(!ptext.includes(other), '다른 학생 이름: ' + other);
    await pp.screenshot({ path: 'shots/v19-p1-report-now.png', fullPage: true });
    await pp.click('.ptab:has-text("' + OLD_P + '")');
    await pp.waitForSelector('.ptab.on:has-text("' + OLD_P + '")');
    const recOld = await pp.$$eval('.rec-title', (n) => n.map((x) => x.textContent));
    assert.ok(recOld.every((x) => !x.includes('현대시 점검')) && recOld.length > 0, JSON.stringify(recOld));
    await pp.screenshot({ path: 'shots/v19-p2-report-past.png', fullPage: true });

    assert.deepStrictEqual(errors, []);
    console.log('v1.9.0 화면 테스트 통과');
  } catch (e) {
    console.error(e);
    for (const p of browser.contexts().flatMap((c) => c.pages())) { try { await p.screenshot({ path: 'shots/fail-' + Math.random().toString(36).slice(2, 6) + '.png' }); } catch (x) {} }
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
