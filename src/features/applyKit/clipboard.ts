// S21 零依赖剪贴板薄层：navigator.clipboard 优先、document.execCommand 降级。
// 纪律：
// 1. 本文件是 applyKit 目录唯一允许触碰 DOM 的模块；不引入任何第三方复制库、不写 storage、不引入 polyfill。
// 2. 任何路径都不得抛错：空文本直接返回 false，异常一律收敛为 false，临时节点无论成败都移除并还原选区。
// 3. 临时 textarea 以 fixed 定位移出视口，不改变页面滚动位置。

/**
 * 复制文本到剪贴板。
 * @returns 复制成功 true；空文本、非安全上下文且降级失败等任何失败场景均返回 false，绝不抛错。
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof text !== 'string' || text.trim() === '') {
    return false;
  }

  // 安全上下文（https/localhost）下优先走异步 Clipboard API；非安全上下文可能整体不存在
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 权限拒绝或 API 不可用时静默落入 execCommand 降级路径
    }
  }

  return legacyCopy(text);
}

/** execCommand 降级：临时只读 textarea 移出视口，复制后清理节点并还原原选区 */
function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  const selection =
    typeof document.getSelection === 'function' ? document.getSelection() : null;
  const savedRange =
    selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  // fixed + 视口外：避免追加节点触发页面滚动，不影响当前 scrollY
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  let ok = false;
  try {
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    // 兼容部分移动浏览器：select 失效时显式划定选区
    textarea.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (savedRange && selection) {
      try {
        selection.removeAllRanges();
        selection.addRange(savedRange);
      } catch {
        // 选区还原失败不改变复制结果，也不允许抛错
      }
    }
  }

  return ok;
}
