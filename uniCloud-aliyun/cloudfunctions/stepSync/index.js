'use strict'
const { getOwnerLabels, mergeDocument, decodeDeviceTime } = require('aim-owner-labels');
const db = uniCloud.database();
const dbCmd = db.command;
const dailyCol = db.collection('step_daily');
const minuteCol = db.collection('step_minute');

const TZ_OFFSET = 8 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
function validDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && t.getUTCFullYear() === y && t.getUTCMonth() + 1 === m && t.getUTCDate() === d;
}
function validTs(ts) {
  return Number.isFinite(Number(ts)) && Number(ts) >= Date.UTC(2000, 0, 1) && Number(ts) <= Date.now() + 86400000;
}
function safeCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error('INVALID_STEPS');
  return Math.floor(n);
}
function isDeviceDaily(row) {
  return /^0x51(?:$|\+)/.test(String(row && row.source || ''));
}

function dateKeyOfTs(ts) {
  const d = new Date(ts + TZ_OFFSET);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function dateKeyToStartTs(dateKey) {
  const [year, month, day] = String(dateKey).split('-').map(Number);
  return Date.UTC(year, month - 1, day, 0, 0, 0, 0) - TZ_OFFSET;
}
function hourOfTs(ts) { return new Date(ts + TZ_OFFSET).getUTCHours(); }
function minuteOfTs(ts) { return new Date(ts + TZ_OFFSET).getUTCMinutes(); }
function todayKey() { return dateKeyOfTs(Date.now()); }
function yesterdayKey() { return dateKeyOfTs(Date.now() - 24 * 3600 * 1000); }

const MINUTE_PRIORITY = {
  '0x18': 2,
  '0x09': 2,
  '0x09_diff': 2,
  '0x52': 3
};

async function upsertMinute(query, doc) {
  let reason = '';
  const result = await mergeDocument(db, { collection: 'step_minute', query,
    merge: old => {
      reason = '';
      if (!old) return doc;
      const oldP = MINUTE_PRIORITY[old.source || ''] || 0;
      const newP = MINUTE_PRIORITY[doc.source || ''] || 0;
      if (newP <= oldP && Number(doc.steps) === 0 && Number(old.steps) > 0) reason = 'zero_protect';
      else if (oldP > newP) reason = 'lower_priority';
      else if (oldP === newP && Number(doc.steps) <= Number(old.steps)) reason = 'same_priority_lower_steps';
      const next = reason ? {} : { ...doc };
      const times = [old.firstStepTs, doc.firstStepTs].map(Number).filter(t => Number.isSafeInteger(t) && t >= doc.ts && t < doc.ts + 60000);
      if (times.length && (Object.keys(next).length || old.firstStepTs !== Math.min(...times))) next.firstStepTs = Math.min(...times);
      return Object.keys(next).length ? next : null;
    }
  });
  return { created: result.kind === 'created', updated: result.kind === 'updated' && !reason,
    skipped: !!reason || result.kind === 'unchanged', id: result.id, reason };
}

async function upsertDaily(query, doc) {
  const result = await mergeDocument(db, { collection: 'step_daily', query,
    merge: old => {
      if (!old) return doc;
      if (isDeviceDaily(old) && !isDeviceDaily(doc)) return null;
      const next = { ...doc };
      if (isDeviceDaily(old) === isDeviceDaily(doc)) {
        for (const key of ['totalSteps', 'totalDistanceKm', 'totalCaloriesKcal', 'exerciseSec', 'exerciseMinutes']) {
          next[key] = Math.max(Number(old[key]) || 0, Number(next[key]) || 0);
        }
        if (!next.goal) next.goal = Number(old.goal) || 0;
      }
      return next;
    }
  });
  return { created: result.kind === 'created', updated: result.kind === 'updated', id: result.id, prev: result.old };
}

async function rollupDailyFromMinutes(userId, firmwareMac, profileId, dateKey) {
  const PAGE = 500;
  let all = [];
  let lastTs = -1;
  while (true) {
    const res = await minuteCol
      .where({ userId, firmwareMac, profileId, dateKey, ts: dbCmd.gt(lastTs) })
      .orderBy('ts', 'asc').limit(PAGE).get();
    const batch = res.data || [];
    if (!batch.length) break;
    all = all.concat(batch);
    lastTs = batch[batch.length - 1].ts;
    if (batch.length < PAGE) break;
  }
  // 旧数据若有重复分钟，汇总时只取优先级最高的记录。
  const minutes = new Map();
  for (const row of all) {
    const old = minutes.get(row.ts);
    const p = MINUTE_PRIORITY[row.source] || 0;
    const oldP = old ? MINUTE_PRIORITY[old.source] || 0 : -1;
    if (!old || p > oldP || (p === oldP && Number(row.steps) > Number(old.steps))) minutes.set(row.ts, row);
  }
  all = Array.from(minutes.values()).sort((a, b) => a.ts - b.ts);
  const activeList = all.filter((x) => (Number(x.steps) || 0) > 0);
  const totalSteps = all.reduce((sum, row) => sum + Math.max(0, Number(row.steps) || 0), 0);
  return {
    totalSteps,
    activeMinutes: activeList.length,
    firstActiveTs: activeList.length ? activeList[0].ts : 0,
    lastActiveTs: activeList.length ? activeList[activeList.length - 1].ts : 0
  };
}

async function refreshDailyActiveFields(userId, firmwareMac, profileId, dateKey) {
  const roll = await rollupDailyFromMinutes(userId, firmwareMac, profileId, dateKey);
  const dq = { userId, firmwareMac, profileId, dateKey };
  const de = await dailyCol.where(dq).limit(1).get();

  if (de.data && de.data.length > 0) {
    await dailyCol.doc(de.data[0]._id).update({
      activeMinutes: roll.activeMinutes,
      firstActiveTs: roll.firstActiveTs,
      lastActiveTs: roll.lastActiveTs,
      updatedAt: Date.now()
    });
  }
  return roll;
}

exports.main = async (event) => {
  const { action, payload } = event || {};
  if (!payload) return { code: 1, msg: 'no payload' };

  const { userId, profileId } = payload;
  const rawMac = String(payload.firmwareMac || '').trim().toUpperCase();
  if (!/^(?:[0-9A-F]{12}|(?:[0-9A-F]{2}:){5}[0-9A-F]{2}|(?:[0-9A-F]{2}-){5}[0-9A-F]{2})$/.test(rawMac)) return { code: 1, msg: 'invalid firmwareMac' };
  const firmwareMac = rawMac.replace(/[:-]/g, '').match(/.{2}/g).join(':');
  if (typeof userId !== 'string' || !userId || typeof profileId !== 'string' || !profileId) return { code: 1, msg: 'missing key' };
  if (userId === 'anonymous') return { code: 1, msg: 'anonymous not allowed' };

  try {
    const labels = await getOwnerLabels(db, {userId, firmwareMac, profileId});
    // 1. 设备历史日总（0x51），优先于分钟汇总
    if (action === 'syncDailyTotalBatch') {
      const { records } = payload;
      if (!Array.isArray(records) || !records.length) return { code: 0, msg: 'empty' };
      for (const r of records) {
        if (!r || !validDateKey(r.dateKey)) return { code: 1, msg: 'invalid daily dateKey' };
        if(r.deviceDateHex&&dateKeyOfTs(decodeDeviceTime(r.deviceDateHex,true))!==r.dateKey)return {code:400,msg:'DEVICE_DATE_MISMATCH: daily dateKey differs from BCD bytes'};
        safeCount(r.steps);
      }
      let inserted = 0, updated = 0;
      const now = Date.now();
      const rollupKeys = new Set();
      const tk = todayKey();

      for (const r of records) {
        const dateKey = r.dateKey;
        if (!dateKey) continue;
        const safeSteps = safeCount(r.steps);
        const query = { userId, firmwareMac, profileId, dateKey };
        const existing = await dailyCol.where(query).limit(1).get();

        let finalSteps = safeSteps;
        let finalDist = Number(r.distanceKm) || 0;
        let finalCal = Number(r.caloriesKcal) || 0;
        let finalSec = Number(r.exerciseSec) || 0;
        let finalMin = Number(r.exerciseMinutes) || 0;
        let finalGoal = Number(r.goal) || 0;

        if (existing.data && existing.data.length > 0) {
          const prev = existing.data[0];
          const prevSteps = Number(prev.totalSteps) || 0;
          if (isDeviceDaily(prev) && prevSteps > safeSteps) {
            finalSteps = prevSteps;
            finalDist = Number(prev.totalDistanceKm) || finalDist;
            finalCal = Number(prev.totalCaloriesKcal) || finalCal;
            finalSec = Number(prev.exerciseSec) || finalSec;
            finalMin = Number(prev.exerciseMinutes) || finalMin;
            finalGoal = Number(prev.goal) || finalGoal;
          }
        }

        const doc = {
          ...labels,
          userId, firmwareMac, profileId, dateKey,
          totalSteps: finalSteps,
          totalDistanceKm: finalDist,
          totalCaloriesKcal: finalCal,
          exerciseSec: finalSec,
          exerciseMinutes: finalMin,
          goal: finalGoal,
          source: '0x51',
          ...(r.deviceDateHex?{deviceDateHex:String(r.deviceDateHex).toUpperCase(),decoderVersion:String(r.decoderVersion||'').slice(0,80),receivedAt:now}:{}),
          updatedAt: now
        };
        const res = await upsertDaily(query, doc);
        if (res.created) inserted++; else if (res.updated) updated++;
        rollupKeys.add(dateKey);
      }

      for (const dk of rollupKeys) {
        if (dk === tk || dk === yesterdayKey()) {
          try { await refreshDailyActiveFields(userId, firmwareMac, profileId, dk); } catch (e) {}
        }
      }
      return { code: 0, inserted, updated };
    }

    // 2. 实时分钟明细（0x09 / 0x18）
    if (action === 'syncRealtimeMinute' || action === 'syncRealtimeMinuteBatch') {
      const rows=action==='syncRealtimeMinuteBatch'?payload.records:[payload];
      if(!Array.isArray(rows)||!rows.length||rows.length>50)return {code:400,msg:'realtime batch requires 1 to 50 minutes'};
      for(const row of rows){
        if(!row||!validTs(row.ts))return {code:400,msg:'invalid ts'};
        if(row.source&&!['0x09','0x09_diff','0x18'].includes(row.source))return {code:400,msg:'invalid realtime source'};
        safeCount(row.steps);
      }
      const results=[];
      const writeMinute=async row=>{
        const safeSteps=safeCount(row.steps),tsNum=Math.floor(Number(row.ts)/60000)*60000;
        const q={userId,firmwareMac,profileId,ts:tsNum};
        const doc = {
          ...labels,
          userId,firmwareMac,profileId,ts:tsNum,dateKey:dateKeyOfTs(tsNum),hour:hourOfTs(tsNum),minute:minuteOfTs(tsNum),
          steps:safeSteps,source:row.source||'0x09',exportTime:0,updatedAt:Date.now()
        };
        const firstStepTs=Number(row.firstStepTs);
        if(safeSteps>0&&Number.isSafeInteger(firstStepTs)&&firstStepTs>=tsNum&&firstStepTs<tsNum+60000)doc.firstStepTs=firstStepTs;
        return upsertMinute(q,doc);
      };
      for(let i=0;i<rows.length;i+=4)results.push(...await Promise.all(rows.slice(i,i+4).map(writeMinute)));
      return action==='syncRealtimeMinute'?{code:0,...results[0]}:{code:0,processed:results.length};
    }

    // 3. 历史回填明细（0x52）—— 日视图补录
    if (action === 'syncSegment') {
      const { records } = payload;
      if (!Array.isArray(records) || !records.length) return { code: 0, msg: 'empty' };
      // 先检查整批，明显无效的输入不进入写入流程。
      for (const r of records) {
        const arr = r && (Array.isArray(r.arraySteps) ? r.arraySteps : r.minutes);
        if (!r || !validTs(r.startTs) || !Array.isArray(arr) || !arr.length || arr.length > 60) return { code: 1, msg: 'invalid step segment' };
        if(r.deviceTimeHex&&decodeDeviceTime(r.deviceTimeHex)!==Number(r.startTs))return {code:400,msg:'DEVICE_TIME_MISMATCH: step startTs differs from BCD bytes'};
        if (!validTs(Number(r.startTs) + (arr.length - 1) * 60000)) return { code: 1, msg: 'invalid segment end time' };
        for (const n of arr) safeCount(n);
      }
      let inserted = 0, updated = 0, skipped = 0;
      const now = Date.now();
      const affectedDateKeys = new Set();

      for (const r of records) {
        let startTs = Number(r.startTs);
        if (!Number.isFinite(startTs)) continue;
        startTs = Math.floor(startTs / 60000) * 60000;

        const arr = Array.isArray(r.arraySteps) ? r.arraySteps : (Array.isArray(r.minutes) ? r.minutes : []);
        if (!arr.length) continue;

        // Keep 0x52 original segments for audit and safe reprocessing.
        const sq = { userId, firmwareMac, profileId, startTs };
        const segment = { ...sq, ...labels, dateKey: dateKeyOfTs(startTs), dataId1: Number(r.dataId1) || 0, dataId2: Number(r.dataId2) || 0,
          arraySteps: arr.map(x => Math.max(0, Number(x) || 0)), block_total_steps: Number(r.block_total_steps) || 0,
          block_calories_kcal: Number(r.block_calories_kcal) || 0, block_distance_km: Number(r.block_distance_km) || 0, updatedAt: now,
          ...(r.deviceTimeHex?{deviceTimeHex:String(r.deviceTimeHex).toUpperCase(),decoderVersion:String(r.decoderVersion||'').slice(0,80),receivedAt:now}:{}) };
        await mergeDocument(db, { collection: 'step_segment', query: sq,
          merge: old => {
            if (!old) return segment;
            const previous = Array.isArray(old.arraySteps) ? old.arraySteps : [];
            const values = Array.from({ length: Math.max(previous.length, segment.arraySteps.length) }, (_, i) => Math.max(Number(previous[i]) || 0, Number(segment.arraySteps[i]) || 0));
            return { ...segment, arraySteps: values,
              block_total_steps: Math.max(Number(old.block_total_steps) || 0, segment.block_total_steps),
              block_calories_kcal: Math.max(Number(old.block_calories_kcal) || 0, segment.block_calories_kcal),
              block_distance_km: Math.max(Number(old.block_distance_km) || 0, segment.block_distance_km) };
          }
        });
        const minuteTsList = arr.map((_, i) => startTs + i * 60000);

        // Minute timestamps within this block are distinct. Bound write
        // concurrency to five; keep overlapping blocks sequential and retryable.
        const writeMinute = async i => {
          const stepVal = safeCount(arr[i]);
          const mTs = minuteTsList[i];
          const dk = dateKeyOfTs(mTs);
          affectedDateKeys.add(dk);
          const doc = {
          ...labels,
            userId, firmwareMac, profileId,
            ts: mTs, dateKey: dk, hour: hourOfTs(mTs), minute: minuteOfTs(mTs),
            steps: stepVal, source: '0x52', exportTime: now, updatedAt: now
          };

          const result = await upsertMinute({ userId, firmwareMac, profileId, ts: mTs }, doc);
          if (result.created) inserted++;
          else if (result.updated) updated++;
          else skipped++;
        };
        for (let i = 0; i < arr.length; i += 5) {
          const results = await Promise.allSettled(Array.from({length:Math.min(5,arr.length-i)},(_,j)=>writeMinute(i+j)));
          const failed = results.find(result=>result.status==='rejected');
          if (failed) throw failed.reason;
        }
      }

      // ★ 核心修复：0x52 补录后，聚合更新 step_daily，确保离线步数在周/月图表显示
      for (const dk of affectedDateKeys) {
        try {
          const roll = await rollupDailyFromMinutes(userId, firmwareMac, profileId, dk);
          await upsertDaily({ userId, firmwareMac, profileId, dateKey: dk }, {
            ...labels, userId, firmwareMac, profileId, dateKey: dk,
            totalSteps: roll.totalSteps, totalDistanceKm: 0, totalCaloriesKcal: 0,
            exerciseSec: 0, exerciseMinutes: 0, goal: 0,
            activeMinutes: roll.activeMinutes, firstActiveTs: roll.firstActiveTs, lastActiveTs: roll.lastActiveTs,
            source: '0x52', updatedAt: now
          });
          await refreshDailyActiveFields(userId, firmwareMac, profileId, dk);
        } catch (e) {
          throw new Error('STEP_DAILY_ROLLUP_FAILED: ' + dk + ': ' + (e.message || String(e)));
        }
      }

      return { code: 0, inserted, updated, skipped, affectedDays: affectedDateKeys.size };
    }

    // 4. 日视图 24 小时数据
    if (action === 'queryHourly') {
      const { dateKey } = payload;
      if (!validDateKey(dateKey)) return { code: 1, msg: 'invalid dateKey' };
      const dayStart = dateKeyToStartTs(dateKey);
      const endTs = dayStart + 24 * 3600 * 1000;

      const PAGE = 500;
      let all = [];
      let lastTs = dayStart;
      while (true) {
        const res = await minuteCol
          .where({ userId, firmwareMac, profileId, ts: dbCmd.gte(lastTs).and(dbCmd.lt(endTs)) })
          .orderBy('ts', 'asc').limit(PAGE).get();
        const batch = res.data || [];
        if (!batch.length) break;
        all = all.concat(batch);
        lastTs = batch[batch.length - 1].ts + 1;
        if (batch.length < PAGE) break;
      }

      const arr = new Array(24).fill(0);
      for (const row of all) {
        const h = hourOfTs(row.ts);
        if (Number.isFinite(h) && h >= 0 && h < 24) {
          arr[h] += Math.max(0, Number(row.steps) || 0);
        }
      }
      return { code: 0, data: arr.map((steps, hour) => ({ hour, steps })), rawCount: all.length };
    }

    // 5. 周/月视图：每天总计
    if (action === 'queryDaily') {
      const { startKey, endKey } = payload;
      if (!validDateKey(startKey) || !validDateKey(endKey)) return { code: 1, msg: 'invalid date range' };
      if (String(startKey) > String(endKey)) return { code: 0, data: [] };

      const res = await dailyCol
        .where({
          userId, firmwareMac, profileId,
          dateKey: dbCmd.gte(String(startKey)).and(dbCmd.lte(String(endKey)))
        })
        .orderBy('dateKey', 'asc')
        .limit(1000)
        .get();

      return {
        code: 0,
        data: (res.data || []).map((row) => ({
          dateKey: row.dateKey,
          totalSteps: Math.max(0, Number(row.totalSteps) || 0),
          totalDistanceKm: Math.max(0, Number(row.totalDistanceKm) || 0),
          totalCaloriesKcal: Math.max(0, Number(row.totalCaloriesKcal) || 0),
          activeMinutes: Math.max(0, Number(row.activeMinutes) || 0),
          firstActiveTs: Number(row.firstActiveTs) || 0,
          lastActiveTs: Number(row.lastActiveTs) || 0,
          exerciseSec: Math.max(0, Number(row.exerciseSec) || 0),
          exerciseMinutes: Math.max(0, Number(row.exerciseMinutes) || 0),
          goal: Math.max(0, Number(row.goal) || 0),
          source: row.source || ''
        }))
      };
    }

    // 6. 更新活跃分钟数（用于运动数据处理）
    if (action === 'updateActiveMinutes') {
      const { dateKey, activeMinutes } = payload;
      if (!validDateKey(dateKey)) return { code: 1, msg: 'invalid dateKey' };
      const q = { userId, firmwareMac, profileId, dateKey };
      const existing = await dailyCol.where(q).limit(1).get();
      if (existing.data && existing.data.length > 0) {
        await dailyCol.doc(existing.data[0]._id).update({ activeMinutes: Number(activeMinutes) || 0, updatedAt: Date.now() });
      }
      return { code: 0 };
    }

    return { code: 1, msg: 'unknown action: ' + action };
  } catch (e) {
    console.error('[stepSync] error', action, e);
    return { code: 2, msg: e.message || String(e) };
  }
};

// Authenticate every public call, including cloud-history queries.
exports.main = require('aim-account-auth').withOwnerAuth(db, exports.main, { location: 'payload', write: event => !['queryDaily', 'queryHourly'].includes(event.action) })