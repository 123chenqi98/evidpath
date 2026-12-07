// S5 匹配生成注册表：记录本进程内「生成过 MatchResult」的 jobId 与决策档位。
// 看板卡片据此决定是否展示 decision 角标——未生成过匹配的岗位不显示角标。
// 纪律：仅内存态，进程重启即清空；不写盘、不涉及任何鉴权/cookie/token 语义。

/** @type {Map<string, string>} jobId -> MatchDecision（冲刺/匹配/保底/不建议） */
const generatedMatches = new Map();

export function markMatchGenerated(jobId, decision) {
  if (typeof jobId === 'string' && typeof decision === 'string') {
    generatedMatches.set(jobId, decision);
  }
}

/** 已生成过则返回档位字符串，否则返回 undefined（调用方据此省略角标） */
export function getGeneratedDecision(jobId) {
  return generatedMatches.get(jobId);
}

export function hasGeneratedMatch(jobId) {
  return generatedMatches.has(jobId);
}

/** 测试专用：清空注册表 */
export function _resetMatchRegistryForTest() {
  generatedMatches.clear();
}
