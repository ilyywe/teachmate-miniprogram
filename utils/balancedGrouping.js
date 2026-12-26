'use strict';
/**
 * 均衡分组 / 座位搭配
 * - 按成绩蛇形分组，再用确定性局部交换优化组均分、性别与回避关系。
 * - 纯本地计算，无网络、无第三方依赖，可直接用于微信小程序逻辑层。
 *
 * Student: { id, name, score, gender?, avoidWith?: string[], frontSeat?: boolean }
 * Options: { groupCount?, groupSize?, seed?, missingScore?: 'exclude'|'median',
 *            balanceGender?: boolean, previousGroups?: string[][] }
 */

function hashSeed(seed) {
  let h = 2166136261;
  for (const ch of String(seed == null ? 'default' : seed)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let state = hashSeed(seed) || 1;
  return function next() {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function prepareStudents(students, options) {
  if (!Array.isArray(students) || students.length === 0) {
    throw new Error('暂无学生数据，请先导入或添加学生。');
  }
  const ids = new Set();
  for (const s of students) {
    if (!s || s.id == null || String(s.id).trim() === '') throw new Error('有学生缺少编号，请补全后再分组。');
    const id = String(s.id);
    if (ids.has(id)) throw new Error(`学生编号重复：${id}，请修改后再分组。`);
    ids.add(id);
  }
  const parseScore = v => (v == null || v === '' ? NaN : Number(v));
  const validScores = students.map(s => parseScore(s.score)).filter(Number.isFinite);
  if (validScores.length === 0) throw new Error('暂无有效成绩，请先录入或导入成绩。');
  const fill = median(validScores);
  const excluded = [];
  const prepared = [];
  for (const s of students) {
    const score = parseScore(s.score);
    if (!Number.isFinite(score)) {
      if (options.missingScore === 'median') {
        prepared.push({ ...s, id: String(s.id), score: fill, scoreImputed: true });
      } else {
        excluded.push({ ...s, id: String(s.id), reason: 'missing_score' });
      }
    } else {
      prepared.push({ ...s, id: String(s.id), score });
    }
  }
  if (prepared.length === 0) throw new Error('没有可分组的学生，请检查成绩数据。');
  return { prepared, excluded };
}

function resolveGroupCount(count, options) {
  let groups;
  if (options.groupCount != null) groups = Number(options.groupCount);
  else if (options.groupSize != null) groups = Math.ceil(count / Number(options.groupSize));
  else groups = Math.ceil(count / 5);
  if (!Number.isInteger(groups) || groups < 1) throw new Error('分组数应为正整数。');
  if (groups > count) throw new Error('分组数不能多于学生人数。');
  return groups;
}

function sortForSnake(students, seed) {
  const random = rng(seed);
  return [...students]
    .map(s => ({ ...s, _tie: random() }))
    .sort((a, b) => b.score - a.score || a._tie - b._tie || a.id.localeCompare(b.id))
    .map(({ _tie, ...s }) => s);
}

function snakeDraft(sorted, groupCount) {
  const groups = Array.from({ length: groupCount }, () => []);
  sorted.forEach((student, index) => {
    const round = Math.floor(index / groupCount);
    const pos = index % groupCount;
    const groupIndex = round % 2 === 0 ? pos : groupCount - 1 - pos;
    groups[groupIndex].push(student);
  });
  return groups;
}

function groupStats(groups) {
  return groups.map((members, index) => {
    const total = members.reduce((sum, s) => sum + s.score, 0);
    return {
      index: index + 1,
      size: members.length,
      total: round2(total),
      average: members.length ? round2(total / members.length) : 0,
      max: members.length ? Math.max(...members.map(s => s.score)) : null,
      min: members.length ? Math.min(...members.map(s => s.score)) : null,
      members,
    };
  });
}

function round2(n) { return Math.round(n * 100) / 100; }

function objective(groups, options) {
  const stats = groupStats(groups);
  const overall = stats.reduce((sum, g) => sum + g.total, 0) / Math.max(1, stats.reduce((sum, g) => sum + g.size, 0));
  let cost = stats.reduce((sum, g) => sum + Math.pow(g.average - overall, 2), 0);

  // 人数差超过1时强惩罚，交换优化不会改变人数，此项主要保护异常输入。
  const sizes = stats.map(g => g.size);
  if (Math.max(...sizes) - Math.min(...sizes) > 1) cost += 100000;

  if (options.balanceGender) {
    for (const members of groups) {
      const known = members.filter(s => s.gender === 'male' || s.gender === 'female');
      if (known.length > 1) {
        const male = known.filter(s => s.gender === 'male').length;
        cost += Math.pow(male - known.length / 2, 2) * 8;
      }
    }
  }

  const position = new Map();
  groups.forEach((members, gi) => members.forEach(s => position.set(s.id, gi)));
  for (const members of groups) {
    for (const s of members) {
      for (const other of s.avoidWith || []) {
        if (position.get(String(other)) === position.get(s.id)) cost += 10000;
      }
    }
  }

  // 与上次分组重复同组时轻惩罚，帮助轮换搭档。
  if (Array.isArray(options.previousGroups)) {
    const previous = new Map();
    options.previousGroups.forEach((ids, gi) => ids.forEach(id => previous.set(String(id), gi)));
    for (const members of groups) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const a = previous.get(members[i].id);
          if (a != null && a === previous.get(members[j].id)) cost += 3;
        }
      }
    }
  }
  return cost;
}

function optimize(groups, options) {
  let best = groups.map(g => [...g]);
  let bestCost = objective(best, options);
  // 确定性局部搜索：尝试任意两组间交换一名学生，接受严格改进。
  for (let pass = 0; pass < 30; pass++) {
    let improved = false;
    for (let a = 0; a < best.length; a++) {
      for (let b = a + 1; b < best.length; b++) {
        for (let i = 0; i < best[a].length; i++) {
          for (let j = 0; j < best[b].length; j++) {
            const candidate = best.map(g => [...g]);
            [candidate[a][i], candidate[b][j]] = [candidate[b][j], candidate[a][i]];
            const cost = objective(candidate, options);
            if (cost + 1e-9 < bestCost) {
              best = candidate; bestCost = cost; improved = true;
            }
          }
        }
      }
    }
    if (!improved) break;
  }
  return { groups: best, cost: round2(bestCost) };
}

function balancedGroups(students, options = {}) {
  const { prepared, excluded } = prepareStudents(students, options);
  const groupCount = resolveGroupCount(prepared.length, options);
  const sorted = sortForSnake(prepared, options.seed);
  const initial = snakeDraft(sorted, groupCount);
  const { groups, cost } = optimize(initial, options);
  const stats = groupStats(groups);
  const averages = stats.map(g => g.average);
  return {
    groups: stats,
    excluded,
    metrics: {
      studentCount: prepared.length,
      groupCount,
      averageRange: round2(Math.max(...averages) - Math.min(...averages)),
      sizeRange: Math.max(...stats.map(g => g.size)) - Math.min(...stats.map(g => g.size)),
      objectiveCost: cost,
      imputedCount: prepared.filter(s => s.scoreImputed).length,
    },
    explanation: '已按成绩从高到低蛇形分配，并自动交换优化各组平均分；同分学生按固定种子排序，同一数据与种子结果一致。',
  };
}

/**
 * 同桌搭配：
 * - peer：上半区与下半区对应搭配，利于互助；
 * - balanced：蛇形两两搭配，各对总分更接近。
 */
function pairSeats(students, options = {}) {
  const { prepared, excluded } = prepareStudents(students, options);
  const sorted = sortForSnake(prepared, options.seed);
  const pairs = [];
  if (options.strategy === 'balanced') {
    for (let i = 0; i < sorted.length; i += 2) {
      pairs.push(sorted.slice(i, i + 2));
    }
  } else {
    const half = Math.ceil(sorted.length / 2);
    for (let i = 0; i < half; i++) {
      const pair = [sorted[i]];
      if (sorted[i + half]) pair.push(sorted[i + half]);
      pairs.push(pair);
    }
  }
  return {
    pairs: pairs.map((members, index) => ({
      index: index + 1,
      members,
      total: round2(members.reduce((sum, s) => sum + s.score, 0)),
      gap: members.length === 2 ? round2(Math.abs(members[0].score - members[1].score)) : 0,
    })),
    excluded,
  };
}

/**
 * 把同桌对排入座位表。frontSeat=true 的学生所在对优先前排；
 * 其余按原顺序填充。rows/columns 必须能容纳全部学生。
 */
function assignSeatMap(pairs, options = {}) {
  const rows = Number(options.rows);
  const columns = Number(options.columns);
  if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(columns) || columns < 1) {
    throw new Error('座位行列数应为正整数。');
  }
  const pairList = (pairs || []).map(p => Array.isArray(p) ? p : p.members);
  const studentCount = pairList.reduce((sum, p) => sum + p.length, 0);
  if (rows * columns < studentCount) throw new Error('座位数量不足，请增加行数或列数。');
  if (columns % 2 !== 0) throw new Error('同桌排布建议使用偶数列，请调整列数。');

  const ordered = [...pairList].sort((a, b) => {
    const af = a.some(s => s.frontSeat) ? 0 : 1;
    const bf = b.some(s => s.frontSeat) ? 0 : 1;
    return af - bf;
  });
  const seats = Array.from({ length: rows }, () => Array(columns).fill(null));
  let pairIndex = 0;
  for (let r = 0; r < rows && pairIndex < ordered.length; r++) {
    for (let c = 0; c < columns && pairIndex < ordered.length; c += 2) {
      const pair = ordered[pairIndex++];
      seats[r][c] = pair[0] || null;
      seats[r][c + 1] = pair[1] || null;
    }
  }
  return { rows, columns, seats };
}

module.exports = { balancedGroups, pairSeats, assignSeatMap, groupStats };
