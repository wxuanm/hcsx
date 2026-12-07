import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../tavr/js/core/alerts.js';
import { DEFAULT_THRESHOLDS as T } from '../../tavr/js/core/thresholds.js';
import { toLocalIso } from '../../tavr/js/core/dates.js';

// 当前记录默认为 2026-12-07 08:00；历史记录默认 08:00，可通过参数指定日期与时间
const at = (d, h = 8, m = 0) => toLocalIso(new Date(2026, 11, d, h, m));
const blank = { sys: null, dia: null, hr: null, weight: null, temp: null, symptoms: [] };
const rec = (over = {}) => ({ id: 'cur', measuredAt: at(7), period: 'morning', ...blank, ...over });
const past = (d, over = {}, h = 8, m = 0) => ({
  id: `h-${d}-${h}-${m}-${Object.keys(over).join('')}`,
  measuredAt: at(d, h, m),
  ...blank,
  ...over,
});
const run = (over, history = []) => evaluate(rec(over), history);
const ids = (over, history = []) => run(over, history).map((a) => a.ruleId);

test('T-ALERT-01 hr 39 → AR-HR-01 urgent；hr 40 → 不触发 AR-HR-01', () => {
  const a = run({ hr: 39 });
  assert.deepEqual(a.map((x) => x.ruleId), ['AR-HR-01']);
  assert.equal(a[0].level, 'urgent');
  assert.equal(ids({ hr: 40 }).includes('AR-HR-01'), false);
});

test('T-ALERT-02 hr 49 → AR-HR-02；hr 50 → 无心率预警', () => {
  assert.deepEqual(ids({ hr: 49 }), ['AR-HR-02']);
  assert.deepEqual(ids({ hr: 50 }), []);
});

test('T-ALERT-03 hr 38 → 只输出 AR-HR-01（同方向抑制 AR-HR-02）', () => {
  assert.deepEqual(ids({ hr: 38 }), ['AR-HR-01']);
});

test('T-ALERT-04 hr 101 → AR-HR-04；hr 100 → 无；hr 121 → 只有 AR-HR-03', () => {
  assert.deepEqual(ids({ hr: 101 }), ['AR-HR-04']);
  assert.deepEqual(ids({ hr: 100 }), []);
  assert.deepEqual(ids({ hr: 121 }), ['AR-HR-03']);
});

test('T-ALERT-05 自定义阈值 hr.low = 55：hr 54 触发，hr 55 不触发', () => {
  const t = { ...T, 'hr.low': 55 };
  assert.deepEqual(evaluate(rec({ hr: 54 }), [], t).map((a) => a.ruleId), ['AR-HR-02']);
  assert.deepEqual(evaluate(rec({ hr: 55 }), [], t).map((a) => a.ruleId), []);
});

test('T-ALERT-06 血压分级：sys 180 → BP-01；179/80 → BP-03；dia 110 → BP-01；dia 109 → BP-03', () => {
  assert.deepEqual(ids({ sys: 180 }), ['AR-BP-01']);
  assert.deepEqual(ids({ sys: 179, dia: 80 }), ['AR-BP-03']);
  assert.deepEqual(ids({ sys: 100, dia: 110 }), ['AR-BP-01']);
  assert.deepEqual(ids({ sys: 100, dia: 109 }), ['AR-BP-03']);
});

test('T-ALERT-07 sys 89 → AR-BP-02；sys 90 → 无', () => {
  assert.deepEqual(ids({ sys: 89 }), ['AR-BP-02']);
  assert.deepEqual(ids({ sys: 90 }), []);
});

test('T-ALERT-08 只填舒张压 95 → AR-BP-03；只填收缩压 120 时不因舒张压缺失而误判', () => {
  assert.deepEqual(ids({ dia: 95 }), ['AR-BP-03']);
  assert.deepEqual(ids({ sys: 120 }), []);
  assert.deepEqual(ids({ sys: 150 }), ['AR-BP-03']);
});

test('T-ALERT-09 连续 3 个自然日偏高 → AR-BP-04，并抑制 AR-BP-03；只有 2 天 → 无 AR-BP-04', () => {
  const three = [past(5, { sys: 150 }), past(6, { sys: 150 })];
  const r3 = ids({ sys: 150 }, three);
  assert.ok(r3.includes('AR-BP-04'));
  assert.equal(r3.includes('AR-BP-03'), false);

  const two = [past(6, { sys: 150 })];
  const r2 = ids({ sys: 150 }, two);
  assert.equal(r2.includes('AR-BP-04'), false);
  assert.ok(r2.includes('AR-BP-03'));
});

test('T-ALERT-10 中间一天无血压记录，或有记录但正常 → 连续中断，不触发 AR-BP-04', () => {
  const gap = [past(4, { sys: 150 }), past(6, { sys: 150 })];
  assert.equal(ids({ sys: 150 }, gap).includes('AR-BP-04'), false);

  const normalMiddle = [past(4, { sys: 150 }), past(5, { sys: 120 }), past(6, { sys: 150 })];
  assert.equal(ids({ sys: 150 }, normalMiddle).includes('AR-BP-04'), false);
});

test('T-ALERT-11 同一天多条记录，只要一条偏高即算该天偏高', () => {
  const history = [
    past(5, { sys: 120 }, 8, 0),
    past(5, { sys: 150 }, 20, 0),
    past(6, { sys: 150 }),
  ];
  assert.ok(ids({ sys: 150 }, history).includes('AR-BP-04'));
});

test('T-ALERT-12 体重：3 天基准最低 60.0，本次 61.5 → AR-WT-01；61.4 → 无', () => {
  const h = [past(5, { weight: 60.0 })];
  assert.deepEqual(ids({ weight: 61.5 }, h), ['AR-WT-01']);
  assert.deepEqual(ids({ weight: 61.4 }, h), []);
});

test('T-ALERT-13 体重：7 日窗口最低 60.0、3 日窗口最低 61.5，本次 62.5 → 只有 AR-WT-02', () => {
  const h = [past(1, { weight: 60.0 }), past(5, { weight: 61.5 })];
  assert.deepEqual(ids({ weight: 62.5 }, h), ['AR-WT-02']);
});

test('T-ALERT-14 同时满足 AR-WT-01 与 AR-WT-02 → 只输出 AR-WT-01', () => {
  const h = [past(1, { weight: 60.0 }), past(5, { weight: 60.0 })];
  assert.deepEqual(ids({ weight: 62.5 }, h), ['AR-WT-01']);
});

test('T-ALERT-15 窗口边界：D−3 计入、D−4 不计入 3 日规则；同日但时间晚于本次的不计入', () => {
  // D−3 计入 3 日窗口
  assert.deepEqual(ids({ weight: 61.5 }, [past(4, { weight: 60.0 })]), ['AR-WT-01']);
  // D−4 不计入 3 日窗口：若误计入会得到 AR-WT-01（而非 AR-WT-02）
  assert.deepEqual(ids({ weight: 62.5 }, [past(3, { weight: 60.0 })]), ['AR-WT-02']);
  // 同一天但测量时间晚于本次：不计入
  assert.deepEqual(ids({ weight: 61.5 }, [past(7, { weight: 60.0 }, 20, 0)]), []);
});

test('T-ALERT-16 无历史体重 → 不评估体重规则', () => {
  assert.deepEqual(ids({ weight: 70 }, []), []);
});

test('T-ALERT-17 浮点：60.1 → 61.6（增幅 1.5）按 1.5 处理，触发 AR-WT-01', () => {
  assert.deepEqual(ids({ weight: 61.6 }, [past(5, { weight: 60.1 })]), ['AR-WT-01']);
});

test('T-ALERT-18 3 天内下降 2.0 → AR-WT-03；下降 1.9 → 无', () => {
  assert.deepEqual(ids({ weight: 59.5 }, [past(5, { weight: 61.5 })]), ['AR-WT-03']);
  assert.deepEqual(ids({ weight: 59.6 }, [past(5, { weight: 61.5 })]), []);
});

test('T-ALERT-19 体温边界：39.0 → 01；38.9 → 02；38.0 → 02；37.9 → 03；37.3 → 03；37.2 → 无；35.4 → 04；35.5 → 无', () => {
  assert.deepEqual(ids({ temp: 39.0 }), ['AR-TEMP-01']);
  assert.deepEqual(ids({ temp: 38.9 }), ['AR-TEMP-02']);
  assert.deepEqual(ids({ temp: 38.0 }), ['AR-TEMP-02']);
  assert.deepEqual(ids({ temp: 37.9 }), ['AR-TEMP-03']);
  assert.deepEqual(ids({ temp: 37.3 }), ['AR-TEMP-03']);
  assert.deepEqual(ids({ temp: 37.2 }), []);
  assert.deepEqual(ids({ temp: 35.4 }), ['AR-TEMP-04']);
  assert.deepEqual(ids({ temp: 35.5 }), []);
});

test('T-ALERT-20 每个症状代码对应正确规则与级别；other 与 none 不产生预警', () => {
  const expected = {
    syncope: ['AR-SYM-01', 'urgent'],
    chest_pain: ['AR-SYM-02', 'urgent'],
    stroke_signs: ['AR-SYM-03', 'urgent'],
    dyspnea: ['AR-SYM-04', 'contact'],
    dizziness: ['AR-SYM-05', 'contact'],
    palpitation: ['AR-SYM-06', 'contact'],
    puncture_site: ['AR-SYM-07', 'contact'],
    bleeding: ['AR-SYM-08', 'contact'],
    edema: ['AR-SYM-09', 'notice'],
  };
  for (const [code, [rule, level]] of Object.entries(expected)) {
    const a = run({ symptoms: [code] });
    assert.deepEqual(a.map((x) => x.ruleId), [rule], code);
    assert.equal(a[0].level, level, code);
  }
  assert.deepEqual(ids({ symptoms: ['other'] }), []);
  assert.deepEqual(ids({ symptoms: ['none'] }), []);
});

test('T-ALERT-21 排序：urgent > contact > notice；同级按规则编号', () => {
  assert.deepEqual(
    ids({ hr: 38, symptoms: ['dyspnea'], temp: 37.5 }),
    ['AR-HR-01', 'AR-SYM-04', 'AR-TEMP-03'],
  );
  assert.deepEqual(ids({ symptoms: ['dizziness', 'dyspnea'] }), ['AR-SYM-04', 'AR-SYM-05']);
});

test('T-ALERT-22 占位符全部替换，体重数值为 1 位小数', () => {
  const [a] = run({ weight: 61.5 }, [past(5, { weight: 60 })]);
  assert.equal(a.message, '体重 3 天内增加 1.5 kg（≥ 1.5）。可能有液体潴留，建议联系医生。请留意是否有气短、下肢水肿。');
  for (const x of run({ sys: 180, dia: 120, hr: 38, temp: 39.2 })) {
    assert.equal(x.message.includes('{'), false);
    assert.equal(x.message.includes('}'), false);
  }
});

test('T-ALERT-23 所有文案包含"建议"，且不含诊断或临床判定词（覆盖全部规则）', () => {
  const cases = [
    [{ hr: 38 }], [{ hr: 49 }], [{ hr: 121 }], [{ hr: 101 }],
    [{ sys: 180 }], [{ sys: 150 }], [{ sys: 89 }], [{ sys: 145, dia: 92 }],
    [{ sys: 150 }, [past(5, { sys: 150 }), past(6, { sys: 150 })]],
    [{ weight: 61.5 }, [past(5, { weight: 60 })]],
    [{ weight: 62.5 }, [past(1, { weight: 60 }), past(5, { weight: 61.5 })]],
    [{ weight: 59.5 }, [past(5, { weight: 61.5 })]],
    [{ temp: 39 }], [{ temp: 38 }], [{ temp: 37.3 }], [{ temp: 35.4 }],
    ...['syncope', 'chest_pain', 'stroke_signs', 'dyspnea', 'dizziness', 'palpitation', 'puncture_site', 'bleeding', 'edema']
      .map((c) => [{ symptoms: [c] }]),
  ];
  const messages = [];
  const rules = new Set();
  for (const [over, h] of cases) {
    for (const a of run(over, h ?? [])) {
      messages.push(a.message);
      rules.add(a.ruleId);
    }
  }
  const banned = ['诊断为', '确诊', '你患有', '正常', '异常', '目标'];
  for (const m of messages) {
    assert.ok(m.includes('建议'), `缺少"建议"：${m}`);
    for (const word of banned) assert.equal(m.includes(word), false, `含禁用词"${word}"：${m}`);
  }
  // 覆盖性检查：所有规则编号都至少出现一次（共 24 条）
  const all = [
    'AR-HR-01', 'AR-HR-02', 'AR-HR-03', 'AR-HR-04',
    'AR-BP-01', 'AR-BP-02', 'AR-BP-03', 'AR-BP-04',
    'AR-WT-01', 'AR-WT-02', 'AR-WT-03',
    'AR-TEMP-01', 'AR-TEMP-02', 'AR-TEMP-03', 'AR-TEMP-04',
    'AR-SYM-01', 'AR-SYM-02', 'AR-SYM-03', 'AR-SYM-04', 'AR-SYM-05',
    'AR-SYM-06', 'AR-SYM-07', 'AR-SYM-08', 'AR-SYM-09',
  ];
  assert.deepEqual([...rules].sort(), all.sort());
});

test('T-ALERT-24 历史中包含本记录自身时不重复计入', () => {
  const self = { ...past(7, { weight: 60.0 }), id: 'cur' };
  assert.deepEqual(ids({ weight: 61.5 }, [self]), []);
});

test('T-ALERT-25 每条 Alert 字段完整', () => {
  const [a] = run({ hr: 38 });
  for (const key of ['ruleId', 'level', 'metric', 'message', 'value', 'threshold']) {
    assert.ok(key in a, `缺少字段 ${key}`);
  }
  assert.equal(a.value, 38);
  assert.equal(a.threshold, 40);
});

test('T-ALERT-29 AR-HR-03 / AR-HR-04 文案为"心率"，不出现"静息"', () => {
  for (const x of run({ hr: 121 }).concat(run({ hr: 101 }))) {
    assert.ok(x.message.includes('心率'));
    assert.equal(x.message.includes('静息'), false);
  }
});

test('T-ALERT-30 AR-BP-03、AR-BP-04 文案使用"当前设置的参考值"，不出现"目标"', () => {
  const b3 = run({ sys: 150 });
  const b4 = run({ sys: 150 }, [past(5, { sys: 150 }), past(6, { sys: 150 })]);
  for (const x of [...b3, ...b4]) {
    if (x.ruleId === 'AR-BP-03' || x.ruleId === 'AR-BP-04') {
      assert.equal(x.message.includes('目标'), false);
    }
  }
  assert.ok(b3[0].message.includes('当前设置的参考值') || b4[0].message.includes('当前设置的参考值'));
});

test('T-ALERT-31 symptoms 为 ["none"] 或为空 → 不产生症状类预警', () => {
  assert.deepEqual(ids({ symptoms: ['none'] }), []);
  assert.deepEqual(ids({ symptoms: [] }), []);
});

test('T-ALERT-32 AR-SYM-03：有或无 strokeOnsetAt，级别与输出均相同', () => {
  const withOnset = run({ symptoms: ['stroke_signs'], strokeOnsetAt: at(7, 7, 30) });
  const without = run({ symptoms: ['stroke_signs'], strokeOnsetAt: null });
  assert.deepEqual(withOnset, without);
  assert.equal(without[0].level, 'urgent');
});

test('只评估已填字段：空记录不产生任何预警', () => {
  assert.deepEqual(ids({}), []);
});
