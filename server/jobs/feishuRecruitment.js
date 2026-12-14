const campusBatch = /^(?:秋招|春招)(?:提前批|补录|补招)?$/;
const internships = new Set(['实习', '日常实习', '暑期实习', '暑假实习', '寒假实习', '转正实习']);

/** 优先保留明确的实习标签；混合标签的记录也不会被错标为纯校招。 */
export function classifyFeishuRecruitment(types) {
  if (!Array.isArray(types)) return null;
  const internship = types.find((type) => internships.has(type) && type !== '实习');
  if (internship) return internship === '暑假实习' ? '暑期实习' : internship;
  if (types.includes('实习')) return '实习';
  return types.length && types.every((type) => campusBatch.test(type)) ? types[0] : null;
}
