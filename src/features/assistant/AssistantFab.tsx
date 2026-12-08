// S11 循岗助手悬浮按钮：固定右下角，任何视图都在；首次访问带一次性提示气泡。
// 纯展示组件：开合状态与提示可见性均由外壳持有，本组件不触网、不持视图状态。
interface AssistantFabProps {
  open: boolean;
  hintVisible: boolean;
  onToggle: () => void;
  onDismissHint: () => void;
}

export function AssistantFab({ open, hintVisible, onToggle, onDismissHint }: AssistantFabProps) {
  return (
    <div
      className={['assistant-fab-root', open ? 'assistant-fab-root-open' : '']
        .join(' ')
        .trim()}
    >
      {hintVisible && !open && (
        <div className="assistant-hint" role="status">
          <button
            type="button"
            className="assistant-hint-body"
            onClick={onToggle}
            aria-label="打开循岗助手"
          >
            循岗助手：一句话找岗位、查匹配分、看投递进度
          </button>
          <button
            type="button"
            className="assistant-hint-close"
            aria-label="关闭助手提示"
            onClick={(event) => {
              event.stopPropagation();
              onDismissHint();
            }}
          >
            ×
          </button>
        </div>
      )}

      <button
        type="button"
        className="assistant-fab"
        aria-label={open ? '关闭循岗助手' : '打开循岗助手'}
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? (
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M4 5h16a1 1 0 011 1v10a1 1 0 01-1 1H9l-4 3v-3H4a1 1 0 01-1-1V6a1 1 0 011-1z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M8 10h8M8 13h5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        )}
      </button>
    </div>
  );
}
