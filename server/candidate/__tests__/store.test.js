import { describe, expect, it } from 'vitest';
import seed from '../../../data/candidate.json';
import { CandidateStoreError, createCandidateStore } from '../store.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

describe('候选档案 store · 启动态与克隆隔离', () => {
  it('启动态与 seed deep equal，edited 为 false', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    expect(store.getCandidate()).toEqual(seed);
    expect(store.isEdited()).toBe(false);
  });

  it('getCandidate 返回深拷贝：外部篡改返回值不污染内部，二次 get 仍等于种子', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    const first = store.getCandidate();
    first.name = '被外部篡改';
    first.skills.push('黑客技能');
    first.experiences[0].name = '篡改经历';

    const again = store.getCandidate();
    expect(again).toEqual(seed);
    expect(again.name).toBe(seed.name);
    expect(again.skills).toEqual(seed.skills);
  });

  it('构造入参被外部改写后，store 内部种子基准不受影响', () => {
    const input = clone(seed);
    const store = createCandidateStore({ seedCandidate: input });
    input.name = '外部改了入参';
    store.reset();
    expect(store.getCandidate()).toEqual(seed);
  });
});

describe('候选档案 store · update 持久化与 edited 翻转', () => {
  it('合法 update 整体替换并返回 edited 标识与克隆 item', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    const result = store.updateCandidate({ skills: ['SQL', 'R语言'] });
    expect(result.edited).toBe(true);
    expect(result.item.skills).toEqual(['SQL', 'R语言']);
    // 未传字段回落种子
    expect(result.item.name).toBe(seed.name);
    expect(result.item.id).toBe(seed.id);
    expect(result.item.source).toEqual(seed.source);
    expect(store.isEdited()).toBe(true);
    expect(store.getCandidate().skills).toEqual(['SQL', 'R语言']);

    // 返回的 item 也是克隆，改写不污染 store
    result.item.skills.push('外部篡改');
    expect(store.getCandidate().skills).toEqual(['SQL', 'R语言']);
  });

  it('更新内容规范化后与种子同形时 edited 为 false', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    const result = store.updateCandidate({ name: ` ${seed.name} ` });
    expect(result.edited).toBe(false);
    expect(store.getCandidate()).toEqual(seed);
  });

  it('非法 body 抛错且 store 内部保持原值不变', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    expect(() => store.updateCandidate({ education: '高中' })).toThrowError(
      expect.objectContaining({ code: 'invalid_education' }),
    );
    expect(() => store.updateCandidate({ id: 'CAND-OTHER' })).toThrowError(
      expect.objectContaining({ code: 'candidate_id_locked' }),
    );
    expect(store.getCandidate()).toEqual(seed);
    expect(store.isEdited()).toBe(false);
  });

  it('CandidateStoreError 可从 store 模块直接复用', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    try {
      store.updateCandidate({ experiences: [{ kind: '兼职', name: 'x' }] });
      throw new Error('应当抛错但未抛');
    } catch (err) {
      expect(err).toBeInstanceOf(CandidateStoreError);
      expect(err.code).toBe('invalid_experience_kind');
    }
  });
});

describe('候选档案 store · reset 幂等', () => {
  it('reset 恢复种子态，连调两次 deep equal', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    store.updateCandidate({ name: '张三', skills: ['R语言'] });
    expect(store.isEdited()).toBe(true);

    const first = store.reset();
    expect(first).toEqual({ reset: true, edited: false });
    const afterFirst = store.getCandidate();
    expect(afterFirst).toEqual(seed);

    const second = store.reset();
    expect(second).toEqual({ reset: true, edited: false });
    expect(store.getCandidate()).toEqual(afterFirst);
    expect(store.isEdited()).toBe(false);
  });

  it('全新 store 与 reset 后的 store 状态完全一致', () => {
    const store = createCandidateStore({ seedCandidate: seed });
    store.updateCandidate({ experiences: [] });
    store.reset();
    const fresh = createCandidateStore({ seedCandidate: seed });
    expect(store.getCandidate()).toEqual(fresh.getCandidate());
  });
});
