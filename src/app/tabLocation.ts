// S36 模块地址化：TabKey 与 hash 地址互转的纯函数集合。
// 本模块禁止访问 window/document/location，保证 node 环境可直接单测；
// tab 字面量清单唯一事实来源仍是 navConfig，此处不另造第二份。
import { ALL_TAB_KEYS, HOME_TAB_KEY } from './navConfig';
import type { TabKey } from './navConfig';

/** 根地址语义：首页固定映射为 #/，其余模块映射为 #/<tab> */
export function tabToHash(tab: TabKey): string {
  return tab === HOME_TAB_KEY ? '#/' : `#/${tab}`;
}

/**
 * 内部合法性判断：大小写不敏感地收敛到 navConfig 导出的七个 TabKey，
 * 命中后返回规范字面量（如 #/APPLYKIT → 'applyKit'），未命中返回 null。
 */
function matchTabKey(value: string): TabKey | null {
  const lower = value.toLowerCase();
  return ALL_TAB_KEYS.find((key) => key.toLowerCase() === lower) ?? null;
}

/**
 * 解析浏览器 location.hash 原样字符串为 TabKey。
 * 容错口径：
 * - 空串、#、#/（含首尾空白）落首页；
 * - 去掉开头单个 # 后，按 ? 或内嵌 # 截断，只取路径段（query/异常片段不影响路径）；
 * - 去掉路径尾部斜杠后必须形如 /<tab>，tab 段大小写不敏感匹配 ALL_TAB_KEYS 并返回规范字面量；
 * - 任何非法值一律落 HOME_TAB_KEY，绝不抛异常、绝不返回 null。
 */
export function parseTabFromHash(hash: string): TabKey {
  if (typeof hash !== 'string') {
    return HOME_TAB_KEY;
  }
  const trimmed = hash.trim();
  if (trimmed === '' || trimmed === '#' || trimmed === '#/') {
    return HOME_TAB_KEY;
  }

  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  // 夹带 query（?x=1）或异常片段（#section）时只保留路径部分
  const pathPart = withoutHash.split(/[?#]/)[0];
  // 尾随斜杠容错：#/jobs/ 与 #/jobs 等价，多个尾斜杠同样收敛
  const normalizedPath = pathPart.replace(/\/+$/, '');
  if (normalizedPath === '' || normalizedPath === '/') {
    return HOME_TAB_KEY;
  }
  if (!normalizedPath.startsWith('/')) {
    return HOME_TAB_KEY;
  }

  const segment = normalizedPath.slice(1);
  return matchTabKey(segment) ?? HOME_TAB_KEY;
}
