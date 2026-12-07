import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THRESHOLDS } from '../../tavr/js/core/thresholds.js';

test('T-MODEL-10 默认阈值包含 02 §5 全部 17 个键且数值正确', () => {
  assert.deepEqual({ ...DEFAULT_THRESHOLDS }, {
    'hr.urgentLow': 40,
    'hr.low': 50,
    'hr.high': 100,
    'hr.veryHigh': 120,
    'bp.sysHigh': 140,
    'bp.diaHigh': 90,
    'bp.sysVeryHigh': 180,
    'bp.diaVeryHigh': 110,
    'bp.sysLow': 90,
    'bp.consecutiveDays': 3,
    'wt.gain3d': 1.5,
    'wt.gain7d': 2.5,
    'wt.loss3d': 2.0,
    'temp.notice': 37.3,
    'temp.contact': 38.0,
    'temp.urgent': 39.0,
    'temp.low': 35.5,
  });
});

test('T-MODEL-10 默认阈值对象不可修改', () => {
  assert.throws(() => {
    'use strict';
    DEFAULT_THRESHOLDS['hr.low'] = 1;
  });
});
