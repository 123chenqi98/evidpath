// S15 候选人档案内存 store：范式对齐 server/applications/store.js——
// 闭包持有内存态、getter 返回 clone 防外部持引用、业务 Error 带 code、reset 幂等。
// S56 起初始态为空档案（无姓名/经历），不内置任何虚构候选人；档案只来自用户真实保存内容。
import {
  CandidateStoreError,
  createEmptyCandidate,
  isCandidateEdited,
  normalizeCandidatePatch,
} from './profileRules.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * 创建候选人档案内存 store。
 * @param {object} [opts]
 * @param {object} [opts.seedCandidate]  自定义初始档案；缺省用空档案（S56 起默认）
 */
export function createCandidateStore({ seedCandidate } = {}) {
  // 内部再克隆一份种子，避免外部对象被意外改写后影响 reset 基准
  const seed = clone(seedCandidate ?? createEmptyCandidate());
  let profile = clone(seed);

  /** 当前档案：外部拿到的永远是深拷贝，杜绝绕过 store 直接改内存 */
  function getCandidate() {
    return clone(profile);
  }

  /** 规范化后整体替换；非法 body 抛 CandidateStoreError，内部 profile 保持原值不变 */
  function updateCandidate(body) {
    const next = normalizeCandidatePatch(seed, body);
    profile = clone(next);
    return { edited: isCandidateEdited(seed, profile), item: clone(profile) };
  }

  /** 无条件恢复种子态：幂等，连调两次结果 deep equal */
  function reset() {
    profile = clone(seed);
    return { reset: true, edited: false };
  }

  function isEdited() {
    return isCandidateEdited(seed, profile);
  }

  return { getCandidate, updateCandidate, reset, isEdited };
}

export { CandidateStoreError } from './profileRules.js';
