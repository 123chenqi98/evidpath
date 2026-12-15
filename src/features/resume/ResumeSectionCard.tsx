// S55 简历板块卡片：单个板块的标题编辑 + 正文或分段（实习/项目等）编辑。
// 分段模型的任何修改都经 resumeDocument 的纯函数操作并回传完整板块，组件自身不持有简历内容。
import { useState } from 'react';
import {
  addEntry,
  isEntrySection,
  moveEntry,
  removeEntry,
  sectionEntries,
  updateEntry,
  type ResumeEntry,
  type ResumeSection,
} from './resumeDocument';

interface Props {
  section: ResumeSection;
  index: number;
  loading: boolean;
  onChange: (next: ResumeSection) => void;
  /** 仅自定义板块（manual- 前缀）提供移除 */
  onRemove?: () => void;
}

/** 日期独占一行等场景下，单段无抬头时只展示正文，避免空输入框噪音 */
function hasHeader(entry: ResumeEntry): boolean {
  return Boolean(entry.heading || entry.period);
}

export function ResumeSectionCard({ section, index, loading, onChange, onRemove }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const structured = isEntrySection(section.kind);
  const entries = structured ? sectionEntries(section) : [];
  const singlePlain = structured && entries.length === 1 && !hasHeader(entries[0]);
  const showEntryFields = structured && !singlePlain;
  const label = section.title.trim() || `自定义板块 ${index + 1}`;
  const summary = structured
    ? entries.filter((entry) => entry.heading.trim() || entry.period.trim()).map((entry) => entry.heading || entry.period).join(' / ')
    : section.body.replace(/\s+/g, ' ').trim();

  return (
    <article className="candidate-editor resume-document-card resume-doc-card">
      <div className="resume-doc-head">
        <h4>{label}</h4>
        <div className="resume-doc-head-actions">
          {structured && <span className="resume-doc-count">{entries.length} 段</span>}
          <button
            type="button"
            className="resume-doc-toggle"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
      </div>

      <label className="candidate-editor-field">
        <span className="candidate-editor-label">板块标题</span>
        <input
          className="candidate-editor-input"
          aria-label={`板块 ${index + 1} 标题`}
          value={section.title}
          disabled={loading}
          onChange={(event) => onChange({ ...section, title: event.target.value })}
        />
      </label>
      {onRemove && (
        <div>
          <button className="filter-reset" type="button" disabled={loading} onClick={onRemove}>移除板块</button>
        </div>
      )}

      {collapsed ? (
        <button
          type="button"
          className="resume-doc-summary"
          onClick={() => setCollapsed(false)}
          aria-label={`展开${label}`}
        >
          {summary || '（空）'}
        </button>
      ) : structured ? (
        <div className="resume-doc-entries">
          {entries.map((entry, entryIndex) => (
            <div className="resume-entry" key={entry.id}>
              {entries.length > 1 && <span className="resume-entry-index">{entryIndex + 1}</span>}
              {showEntryFields && (
                <div className="resume-entry-head">
                  <input
                    className="candidate-editor-input resume-entry-heading"
                    aria-label={`第 ${entryIndex + 1} 段 抬头（组织 / 项目 · 角色）`}
                    placeholder="组织 / 项目名 · 角色"
                    value={entry.heading}
                    disabled={loading}
                    onChange={(event) => onChange(updateEntry(section, entry.id, { heading: event.target.value }))}
                  />
                  <input
                    className="candidate-editor-input resume-entry-period"
                    aria-label={`第 ${entryIndex + 1} 段 时间`}
                    placeholder="时间，如 2025.09–2026.01"
                    value={entry.period}
                    disabled={loading}
                    onChange={(event) => onChange(updateEntry(section, entry.id, { period: event.target.value }))}
                  />
                </div>
              )}
              <label className="candidate-editor-field">
                {singlePlain && <span className="candidate-editor-label">正文</span>}
                <textarea
                  className="candidate-editor-input resume-document-text"
                  aria-label={`第 ${entryIndex + 1} 段正文`}
                  placeholder="描述职责、动作与量化成果；留空不会导出。"
                  value={entry.body}
                  disabled={loading}
                  rows={Math.max(3, Math.min(12, entry.body.split('\n').length + 1))}
                  onChange={(event) => onChange(updateEntry(section, entry.id, { body: event.target.value }))}
                />
              </label>
              {showEntryFields && (
                <div className="resume-entry-actions">
                  <button type="button" className="filter-reset" disabled={loading || entryIndex === 0}
                    onClick={() => onChange(moveEntry(section, entry.id, -1))}>上移</button>
                  <button type="button" className="filter-reset" disabled={loading || entryIndex === entries.length - 1}
                    onClick={() => onChange(moveEntry(section, entry.id, 1))}>下移</button>
                  <button type="button" className="resume-entry-remove" disabled={loading}
                    onClick={() => onChange(removeEntry(section, entry.id))}>
                    {entries.length === 1 ? '清空' : '删除此段'}
                  </button>
                </div>
              )}
            </div>
          ))}
          <button type="button" className="filter-reset resume-entry-add" disabled={loading}
            onClick={() => onChange(addEntry(section))}>+ 新增一段</button>
        </div>
      ) : (
        <label className="candidate-editor-field">
          <span className="candidate-editor-label">正文</span>
          <textarea
            className="candidate-editor-input resume-document-text"
            aria-label={`${label}正文`}
            placeholder="未识别到内容，可手动补充；留空不会导出。"
            value={section.body}
            disabled={loading}
            rows={Math.max(3, Math.min(12, section.body.split('\n').length + 1))}
            onChange={(event) => onChange({ ...section, body: event.target.value })}
          />
        </label>
      )}
    </article>
  );
}
