import { describe, expect, it } from 'vitest';
import {
  addEntry,
  buildDocumentSections,
  initEntries,
  isEntrySection,
  joinEntries,
  moveEntry,
  removeEntry,
  sectionEntries,
  serializeResume,
  setEntries,
  splitEntries,
  updateEntry,
} from '../resumeDocument';

describe('简历编辑稿导出', () => {
  it('导出用户改过的标题和正文，包括自定义板块，不带入空白占位', () => {
    const sections = buildDocumentSections({
      documentSections: [{ kind: 'education', title: '教育背景', body: '旧稿' }],
    });
    expect(sections.find((section) => section.kind === 'personal')?.body).toBe('');
    sections[0] = { ...sections[0], title: '教育经历', body: '已核对的教育信息' };
    sections.push({ id: 'manual-1', kind: 'custom', title: '作品', body: '附件说明' });
    expect(serializeResume(sections, 'markdown')).toBe('## 教育经历\n\n已核对的教育信息\n\n## 作品\n\n附件说明');
    expect(serializeResume(sections, 'text')).toBe('教育经历\n\n已核对的教育信息\n\n作品\n\n附件说明');
  });
});

const INTERNSHIP_BODY = [
  '云帆零售科技 数据分析实习生 2025.09–2026.01',
  '负责经营日报，取数从 4 小时降至 20 分钟',
  '星槎智能科技 数据运营实习生 2026.03 - 2026.06',
  '- 搭建 BI 看板 12 张',
  '- 覆盖门店 300 家',
].join('\n');

describe('简历分段：splitEntries / joinEntries', () => {
  it('按含日期区间的抬头行拆段，抬头去掉日期并保留正文', () => {
    const entries = splitEntries(INTERNSHIP_BODY);
    expect(entries.map((entry) => entry.id)).toEqual(['e0', 'e1']);
    expect(entries[0]).toMatchObject({
      heading: '云帆零售科技 数据分析实习生',
      period: '2025.09–2026.01',
      periodLeads: false,
      body: '负责经营日报，取数从 4 小时降至 20 分钟',
    });
    expect(entries[1]).toMatchObject({
      heading: '星槎智能科技 数据运营实习生',
      period: '2026.03 - 2026.06',
      body: '- 搭建 BI 看板 12 张\n- 覆盖门店 300 家',
    });
  });

  it('日期在抬头开头时 periodLeads 为 true，重组后顺序不变', () => {
    const body = '2026.03-2026.05 某数据项目（虚构）｜组长\n清洗 1.8 万条脱敏记录';
    const entries = splitEntries(body);
    expect(entries[0].periodLeads).toBe(true);
    expect(entries[0].heading).toBe('某数据项目（虚构）｜组长');
    expect(joinEntries(entries)).toBe(body);
  });

  it('日期在抬头中间时两侧文本都保留；bullet 行里的日期不当作抬头', () => {
    const entries = splitEntries('某项目 2025年7月-2025年9月 负责人\n- 2025.08 完成中期验收\n主导复盘');
    expect(entries).toHaveLength(1);
    expect(entries[0].heading).toBe('某项目 负责人');
    expect(entries[0].period).toBe('2025年7月-2025年9月');
    expect(entries[0].body).toBe('- 2025.08 完成中期验收\n主导复盘');
  });

  it('日期独占一行时，紧邻其上的短标题行提升为抬头', () => {
    const body = '宁海大学\n2023.09-2027.06\n统计学 学士\n宁海大学研究生院\n2027.09-2029.06\n硕士';
    const entries = splitEntries(body);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ heading: '宁海大学', period: '2023.09-2027.06', body: '统计学 学士' });
    expect(entries[1]).toMatchObject({ heading: '宁海大学研究生院', period: '2027.09-2029.06', body: '硕士' });
  });

  it('日期独占一行且上一行含数字（指标句）时不提升，避免偷走上一段的成果句', () => {
    const entries = splitEntries('A 公司 2025.09-2026.01\n累计服务 12 家门店\n2026.03-2026.06\n负责报表');
    expect(entries).toHaveLength(2);
    expect(entries[0].body).toBe('累计服务 12 家门店');
    expect(entries[1]).toMatchObject({ heading: '', period: '2026.03-2026.06', body: '负责报表' });
  });

  it('首个日期行之前的孤儿行并入第一段正文，内容不丢失', () => {
    const entries = splitEntries('以下为实习经历\nA 公司 2025.09-2026.01\n负责报表');
    expect(entries).toHaveLength(1);
    expect(entries[0].body).toBe('以下为实习经历\n负责报表');
  });

  it('「毕业时间：2027.06」这类带冒号标签的日期行是字段值，不当抬头', () => {
    const entries = splitEntries('宁海大学 统计学 学士 2023.09-2027.06\n毕业时间：2027.06\nGPA 3.8');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ heading: '宁海大学 统计学 学士', period: '2023.09-2027.06', body: '毕业时间：2027.06\nGPA 3.8' });
  });

  it('没有日期但带「｜ / 职位：」的短抬头行同样分段，重组后与原文一致', () => {
    const body = '学业预警数据分析项目｜项目负责人\n- 负责建模\n某平台 职位：数据分析师\n产出季度报告';
    const entries = splitEntries(body);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ heading: '学业预警数据分析项目｜项目负责人', period: '', body: '- 负责建模' });
    expect(entries[1]).toMatchObject({ heading: '某平台 职位：数据分析师', body: '产出季度报告' });
    expect(joinEntries(entries)).toBe(body);
  });

  it('没有日期行时整段作为唯一一段（无抬头）', () => {
    expect(splitEntries('负责日常数据清洗与看板维护')).toEqual([
      { id: 'e0', heading: '', period: '', periodLeads: false, body: '负责日常数据清洗与看板维护' },
    ]);
    expect(splitEntries('')).toEqual([{ id: 'e0', heading: '', period: '', periodLeads: false, body: '' }]);
  });

  it('未改动分段时重组结果与原文一致（空行归一化除外）', () => {
    const entries = splitEntries(INTERNSHIP_BODY);
    expect(joinEntries(entries)).toBe(INTERNSHIP_BODY);
    const spaced = 'A 2025.09-2026.01\n\n负责报表\n\nB 2026.03 - 2026.06\n\n负责看板\n';
    expect(joinEntries(splitEntries(spaced))).toBe('A 2025.09-2026.01\n负责报表\nB 2026.03 - 2026.06\n负责看板');
  });
});

describe('简历分段：编辑操作', () => {
  const section = () => ({ id: 'parsed-2', kind: 'internship', title: '实习经历', body: INTERNSHIP_BODY });

  it('isEntrySection 只认实习/项目/个人/校园/教育', () => {
    for (const kind of ['internship', 'project', 'personal', 'campus', 'education']) {
      expect(isEntrySection(kind)).toBe(true);
    }
    for (const kind of ['profile', 'skill', 'custom', 'full']) expect(isEntrySection(kind)).toBe(false);
  });

  it('initEntries 为分段板块生成 entries 且幂等、不改 body；非分段板块原样返回', () => {
    const sections = initEntries([
      section(),
      { id: 'parsed-0', kind: 'profile', title: '个人信息', body: '林一' },
    ]);
    expect(sections[0].entries).toHaveLength(2);
    expect(sections[0].body).toBe(INTERNSHIP_BODY);
    expect(sections[1]).not.toHaveProperty('entries');
    expect(initEntries(sections)[0].entries).toBe(sections[0].entries);
  });

  it('updateEntry 改抬头/日期/正文后 body 同步重组', () => {
    const next = updateEntry(section(), 'e1', { heading: '星槎智能 数据实习生', period: '2026.03-2026.06' });
    const entries = sectionEntries(next);
    expect(entries[1]).toMatchObject({ heading: '星槎智能 数据实习生', period: '2026.03-2026.06' });
    expect(next.body).toBe(
      '云帆零售科技 数据分析实习生 2025.09–2026.01\n负责经营日报，取数从 4 小时降至 20 分钟\n星槎智能 数据实习生 2026.03-2026.06\n- 搭建 BI 看板 12 张\n- 覆盖门店 300 家',
    );
    const edited = updateEntry(next, 'e0', { body: '新的职责描述' });
    expect(sectionEntries(edited)[0].body).toBe('新的职责描述');
    expect(edited.body.startsWith('云帆零售科技 数据分析实习生 2025.09–2026.01\n新的职责描述')).toBe(true);
  });

  it('addEntry 追加空段并生成不冲突的 id；空段不进入 body 但保留在模型中', () => {
    const once = addEntry(section());
    expect(sectionEntries(once).map((entry) => entry.id)).toEqual(['e0', 'e1', 'e2']);
    expect(once.body).toBe(`${INTERNSHIP_BODY}\n`);
    const removed = removeEntry(once, 'e1');
    const twice = addEntry(removed);
    expect(sectionEntries(twice).map((entry) => entry.id)).toEqual(['e0', 'e2', 'e3']);
  });

  it('removeEntry 删除中间一段；仅剩一段时清空而不是移除', () => {
    const removed = removeEntry(section(), 'e0');
    expect(sectionEntries(removed)).toHaveLength(1);
    expect(removed.body).toBe('星槎智能科技 数据运营实习生 2026.03 - 2026.06\n- 搭建 BI 看板 12 张\n- 覆盖门店 300 家');
    const cleared = removeEntry(removed, 'e1');
    expect(sectionEntries(cleared)).toEqual([{ id: 'e1', heading: '', period: '', periodLeads: false, body: '' }]);
    expect(cleared.body).toBe('');
  });

  it('moveEntry 上下移动并保持 id 稳定；越界时原样返回', () => {
    const moved = moveEntry(section(), 'e1', -1);
    expect(sectionEntries(moved).map((entry) => entry.id)).toEqual(['e1', 'e0']);
    expect(moved.body.startsWith('星槎智能科技')).toBe(true);
    const original = section();
    expect(moveEntry(original, 'e0', -1)).toEqual(original);
    expect(moveEntry(original, 'e1', 1)).toEqual(original);
  });

  it('setEntries 是 body 的唯一同步入口：导出只读 body', () => {
    const next = setEntries(section(), [{ id: 'e0', heading: '新公司', period: '2026.01-2026.02', periodLeads: false, body: '职责' }]);
    expect(serializeResume([next], 'text')).toBe('实习经历\n\n新公司 2026.01-2026.02\n职责');
  });

  it('buildDocumentSections 为实习/项目板块生成分段，缺失的占位板块为一段空内容', () => {
    const sections = buildDocumentSections({
      documentSections: [{ kind: 'internship', title: '实习经历', body: INTERNSHIP_BODY }],
    });
    expect(sections[0].entries).toHaveLength(2);
    const project = sections.find((section) => section.kind === 'project');
    expect(project?.entries).toEqual([{ id: 'e0', heading: '', period: '', periodLeads: false, body: '' }]);
  });
});
