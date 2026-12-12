import { useEffect, useRef, useState } from 'react';
import type { Candidate, ExperienceItem, ParsedResume } from '@/types';
import type { FieldEvidence } from '@/types/parsed';
import {
  buildCandidateDraft,
  fetchCurrentCandidate,
  parseResumeFromPdf,
  parseResumeFromSeed,
} from '@/lib/api';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';
import { browserProfileStore } from '@/features/profile/profileStore';
import type { TabKey } from '@/app/navConfig';
import { ResumePrintSheet } from './ResumePrintSheet';
import { GapAnalysisPanel } from './GapAnalysisPanel';
import { buildResumeCoverage } from './resumeInsights';
import type { ResumeCoverageFieldKey } from './resumeInsights';

// 学历与经历类型为服务端锁定的四值枚举，下拉选项固定
const EDUCATION_OPTIONS = ['大专', '本科', '硕士', '博士'];
const EXPERIENCE_KINDS = ['实习', '项目', '竞赛', '校园'];

// S28a 组件层时钟：ISO 字符串注入本地档案库；profileStore 模块自身不引用 Date
const defaultProfileClock = () => new Date().toISOString();

// 置信度三档徽标：复用既有 token 色（success/warning/muted），不新造色板
const CONFIDENCE_META: Record<
  FieldEvidence['confidence'],
  { label: string; className: string }
> = {
  high: { label: '高置信', className: 'resume-insight-conf-high' },
  medium: { label: '中置信', className: 'resume-insight-conf-medium' },
  low: { label: '低置信', className: 'resume-insight-conf-low' },
};

type ChipField = 'targetDirections' | 'preferredCities' | 'skills';

function cloneCandidate(candidate: Candidate): Candidate {
  return JSON.parse(JSON.stringify(candidate)) as Candidate;
}

function isSameCandidate(a: Candidate, b: Candidate): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** chip 输入切词：中英文逗号分割、trim、过滤空串 */
function splitChipInput(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

// 把指标文本中的数字（含常见单位）高亮，其余原文保持不变
function highlightMetrics(text: string) {
  const parts = text.split(/(\d+(?:\.\d+)?\s*(?:%|‰|个|千|万|亿|倍)?)/g);
  return parts.map((part, index) =>
    /^\d/.test(part) ? (
      <mark key={index} className="metric-hl">
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

/** chip 输入器：回车/逗号添加、点 × 删除，支持自由文本；仅边框换色，盒尺寸恒定 */
function ChipEditor({
  label,
  placeholder,
  values,
  onAdd,
  onRemove,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onAdd: (additions: string[]) => void;
  onRemove: (value: string) => void;
}) {
  const [text, setText] = useState('');

  function commit() {
    const additions = splitChipInput(text);
    if (additions.length > 0) onAdd(additions);
    setText('');
  }

  function handleChange(next: string) {
    // 输入逗号即把逗号前的完整词条入库，逗号后文本留在输入框继续编辑
    if (/[,，]/.test(next)) {
      const additions = splitChipInput(next);
      const remainder = next.split(/[,，]/).pop()?.trim() ?? '';
      if (additions.length > 0) onAdd(additions);
      setText(remainder);
    } else {
      setText(next);
    }
  }

  return (
    <div className="candidate-editor-field">
      <span className="candidate-editor-label">{label}</span>
      <div className="candidate-editor-chips">
        {values.map((value) => (
          <span key={value} className="candidate-editor-chip">
            {value}
            <button
              type="button"
              className="candidate-editor-chip-x"
              aria-label={`删除 ${value}`}
              onClick={() => onRemove(value)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          className="candidate-editor-input candidate-editor-chip-input"
          value={text}
          placeholder={placeholder}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
        />
      </div>
    </div>
  );
}

interface ResumeParserProps {
  /**
   * S50 下一步引导：解析完成后跳转岗位池 / 决策集群。
   * 导航能力由 App 层透传（与 Home、ApplyKit 同一套 navigate），组件自身不建路由、不碰 history。
   */
  onNavigate?: (tab: TabKey) => void;
}

export function ResumeParser({ onNavigate }: ResumeParserProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ParsedResume | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  // S25 原文对照折叠区默认收起；每次新解析复位，展开只向下增长，不改动页头几何
  const [rawExpanded, setRawExpanded] = useState(false);

  // S28a 我的档案：事实源下沉浏览器本地档案库；profile 为已保存档案，draft 为编辑器工作副本（不自动保存），
  // baseline 为挂载/恢复示例时的本地初始快照，edited 据此本地推导，不再依赖响应信封 edited 字段
  const [profile, setProfile] = useState<Candidate | null>(null);
  const [draft, setDraft] = useState<Candidate | null>(null);
  const [baseline, setBaseline] = useState<Candidate | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editorStatus, setEditorStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    // S28a 懒构造本地档案单例并注入组件层时钟；有本地档案用本地，无则拉种子初始化一次
    const store = browserProfileStore.init(defaultProfileClock);
    (async () => {
      try {
        const local = store.hasLocalProfile() ? store.getProfile() : null;
        if (local) {
          if (cancelled) return;
          setProfile(local);
          setDraft(cloneCandidate(local));
          setBaseline(cloneCandidate(local));
          return;
        }
        const response = await fetchCurrentCandidate();
        if (cancelled) return;
        store.saveProfile(response.item);
        const seed = cloneCandidate(response.item);
        setProfile(seed);
        setDraft(cloneCandidate(seed));
        setBaseline(cloneCandidate(seed));
      } catch (err: unknown) {
        if (cancelled) return;
        setProfileError(err instanceof Error ? err.message : '档案加载失败，请刷新重试');
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function runParsing(task: () => Promise<ParsedResume>, label: string) {
    setLoading(true);
    setError(null);
    try {
      const parsed = await task();
      setResult(parsed);
      setSourceLabel(label);
      setRawExpanded(false);
      // S10 引导埋点 s1：seed/PDF 任一入口解析成功即打勾，不改变解析数据流
      markOnboardingStep('s1_resume');
    } catch (err: unknown) {
      setResult(null);
      setError(err instanceof Error ? err.message : '解析失败，请重试');
    } finally {
      setLoading(false);
    }
  }

  function handleSample() {
    void runParsing(parseResumeFromSeed, '样例李明档案（JSON 入口）');
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    void runParsing(() => parseResumeFromPdf(file), `PDF 上传：${file.name}`);
    // 允许重复选择同一文件时仍触发 change
    event.target.value = '';
  }

  // 解析结果 → Candidate 草稿填充编辑器，不自动保存
  async function handleLoadDraft(parsed: ParsedResume) {
    try {
      const response = await buildCandidateDraft(parsed);
      setDraft(response.item);
      setEditorStatus({
        kind: 'success',
        text: '已把解析结果载入档案草稿，校正后请点击「保存校正」（当前尚未写入档案）。',
      });
    } catch (err: unknown) {
      setEditorStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : '草稿生成失败，请重试',
      });
    }
  }

  function patchDraft(patch: Partial<Candidate>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function addChip(field: ChipField, additions: string[]) {
    setDraft((current) => {
      if (!current) return current;
      const merged = [...current[field]];
      for (const item of additions) {
        if (!merged.includes(item)) merged.push(item);
      }
      return { ...current, [field]: merged };
    });
  }

  function removeChip(field: ChipField, value: string) {
    setDraft((current) =>
      current ? { ...current, [field]: current[field].filter((item) => item !== value) } : current,
    );
  }

  function updateExperience(index: number, patch: Partial<ExperienceItem>) {
    setDraft((current) => {
      if (!current) return current;
      const experiences = current.experiences.map((exp, i) =>
        i === index ? { ...exp, ...patch } : exp,
      );
      return { ...current, experiences };
    });
  }

  function addExperience() {
    setDraft((current) => {
      if (!current) return current;
      const blank: ExperienceItem = {
        kind: '实习',
        name: '',
        role: '',
        period: '',
        description: '',
        metrics: [],
      };
      return { ...current, experiences: [...current.experiences, blank] };
    });
  }

  function removeExperience(index: number) {
    setDraft((current) => {
      if (!current) return current;
      return { ...current, experiences: current.experiences.filter((_, i) => i !== index) };
    });
  }

  function handleSave() {
    if (!draft || !profile || saving) return;
    if (isSameCandidate(profile, draft)) return;
    // S28a 只写浏览器本地档案，不再调用 PUT /api/candidate；id/source 随整份 Candidate 原样保留
    browserProfileStore.saveProfile(draft);
    const saved = cloneCandidate(draft);
    setProfile(saved);
    setDraft(cloneCandidate(saved));
    setEditorStatus({
      kind: 'success',
      text:
        baseline !== null && !isSameCandidate(baseline, saved)
          ? '已保存校正 · 当前档案与示例不同'
          : '已保存 · 当前为示例档案内容',
    });
  }

  async function handleReset() {
    if (saving) return;
    if (!window.confirm('确定恢复为示例档案？本地已保存的校正将被示例档案覆盖。')) return;
    setSaving(true);
    setEditorStatus(null);
    try {
      // S28a 重拉种子覆盖本地档案，不再调用 POST /api/candidate/reset（服务端路由保留给 S28b）
      const response = await fetchCurrentCandidate();
      browserProfileStore.saveProfile(response.item);
      const seed = cloneCandidate(response.item);
      setProfile(seed);
      setDraft(cloneCandidate(seed));
      setBaseline(cloneCandidate(seed));
      setEditorStatus({ kind: 'success', text: '已恢复示例档案，评分链路已同步回到示例事实源。' });
    } catch (err: unknown) {
      setEditorStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : '恢复失败，请重试',
      });
    } finally {
      setSaving(false);
    }
  }

  const dirty = profile !== null && draft !== null && !isSameCandidate(profile, draft);
  // S28a edited 本地推导：当前已保存档案与本地初始快照（挂载/恢复示例时锁定）是否不同
  const profileEdited =
    baseline !== null && profile !== null && !isSameCandidate(baseline, profile);

  // S25 解析覆盖度视图模型：纯函数推导，result 为空时不计算
  const coverage = result ? buildResumeCoverage(result) : null;
  // 六字段对应的实际展示值（未识别给「未识别」），与 coverage.fields 同序
  const fieldValueText: Record<ResumeCoverageFieldKey, string> = result
    ? {
        name: result.basic.name ?? '未识别',
        education: result.basic.education ?? '未识别',
        cohort: result.basic.cohort ?? '未识别',
        targetDirections: result.basic.targetDirections.join('、') || '未识别',
        preferredCities: result.basic.preferredCities.join('、') || '未识别',
        skills: result.skills.join('、') || '未识别',
      }
    : {
        name: '',
        education: '',
        cohort: '',
        targetDirections: '',
        preferredCities: '',
        skills: '',
      };

  return (
    <section className="resume-parser">
      <div className="job-pool-head">
        <h2>简历解析</h2>
        <p>本地确定性规则：PDF 文本提取与 JSON 档案共用同一套结构化逻辑，不调用任何外部服务</p>
      </div>

      <div className="resume-action-bar">
        <button type="button" className="filter-reset" onClick={handleSample} disabled={loading}>
          使用样例李明档案
        </button>
        <button
          type="button"
          className="resume-upload-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={loading}
        >
          上传简历 PDF
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          className="resume-file-input"
          onChange={handleFileChange}
        />
        <span className="resume-source-label" role="status">
          {loading ? '解析中…' : sourceLabel}
        </span>
      </div>

      {/* 结果区定高占位：上传/解析过程中页面不跳动 */}
      <div className="resume-result">
        {error && (
          <div className="drawer-status drawer-status-error" role="alert">
            {error}
          </div>
        )}

        {!result && !error && !loading && (
          <div className="job-empty">
            <p className="job-empty-title">尚未解析简历</p>
            <p className="job-empty-desc">
              可一键载入样例李明档案，或上传文本型 PDF（扫描件无法提取文本时会返回明确错误）。
            </p>
            <button type="button" className="filter-reset" onClick={handleSample} disabled={loading}>
              使用样例李明档案
            </button>
          </div>
        )}

        {loading && <div className="drawer-status">正在本地提取与解析，请稍候…</div>}

        {result && !loading && coverage && (
          <>
            {/* S25 解析覆盖度条：百分比 + 六字段识别/缺失徽标，复用既有 chip 表面色 */}
            <section className="drawer-section resume-insight-coverage">
              <h3>解析覆盖度 · {result.entry === 'pdf' ? 'PDF 入口' : 'JSON 入口'}</h3>
              <div className="resume-insight-coverage-head">
                <span className="resume-insight-coverage-percent">
                  {coverage.coveragePercent}%
                </span>
                <span className="resume-insight-coverage-count">
                  已识别 {coverage.recognizedCount}/{coverage.totalCount} 项 · 经历{' '}
                  {coverage.experienceCount} 段 · 技能 {coverage.skillCount} 个
                </span>
              </div>
              <div
                className="resume-insight-coverage-bar"
                role="progressbar"
                aria-valuenow={coverage.coveragePercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="resume-insight-coverage-fill"
                  style={{ width: `${coverage.coveragePercent}%` }}
                />
              </div>
              <div className="resume-insight-badges">
                {coverage.fields.map((field) => (
                  <span
                    key={field.key}
                    className={`resume-insight-badge${
                      field.recognized
                        ? ' resume-insight-badge-on'
                        : ' resume-insight-badge-off'
                    }`}
                  >
                    {field.label}
                    {field.recognized ? ' · 已识别' : ' · 缺失'}
                  </span>
                ))}
              </div>
              {coverage.missingLabels.length > 0 && (
                <p className="resume-insight-hint">
                  未识别项：{coverage.missingLabels.join('、')}，可在下方档案中手动补录
                </p>
              )}
            </section>

            {/* S50 下一步引导：解析成功后立刻给出主行动入口，不再让用户停在结果页问「然后呢」；
                原有导出/迁移等工具按钮全部保留，此处只新增导航 CTA */}
            {onNavigate && (
              <section className="resume-next-step" aria-label="解析完成后的下一步">
                <div className="resume-next-copy">
                  <h3>解析完成，下一步</h3>
                  <p>
                    岗位池按档案的方向、城市与技能做硬门槛筛选；决策集群用同一份档案跑五角色评估。
                    若刚在下方「我的档案」做了校正，先点保存再出发，评分链路才会用最新事实。
                  </p>
                </div>
                <div className="resume-next-actions">
                  <button
                    type="button"
                    className="resume-next-primary"
                    onClick={() => onNavigate('jobs')}
                  >
                    去岗位池匹配岗位
                  </button>
                  <button
                    type="button"
                    className="resume-next-secondary"
                    onClick={() => onNavigate('cluster')}
                  >
                    去决策集群评估
                  </button>
                </div>
              </section>
            )}

            <section className="drawer-section">
              <h3>基本信息</h3>
              <div className="resume-insight-fields">
                {coverage.fields.map((field) => (
                  <div key={field.key} className="resume-insight-field">
                    <div className="resume-insight-field-main">
                      <span className="resume-insight-field-label">{field.label}</span>
                      <b className="resume-insight-field-value">
                        {fieldValueText[field.key]}
                      </b>
                      <span
                        className={`resume-insight-conf ${CONFIDENCE_META[field.confidence].className}`}
                      >
                        {CONFIDENCE_META[field.confidence].label}
                      </span>
                    </div>
                    <span
                      className="resume-insight-evidence"
                      title={field.evidence ?? '无证据'}
                    >
                      证据：{field.evidence ?? '无证据'}
                    </span>
                  </div>
                ))}
              </div>

              {/* S25 联系方式行：手机/邮箱，null 显示「简历原文未包含」 */}
              <div className="resume-insight-contact">
                <span className="resume-insight-field-label">联系方式</span>
                <span className="gate-chip">
                  手机<b>{result.contacts?.phone ?? '简历原文未包含'}</b>
                </span>
                <span className="gate-chip">
                  邮箱<b>{result.contacts?.email ?? '简历原文未包含'}</b>
                </span>
                <span
                  className={`resume-insight-badge${
                    coverage.contactReady
                      ? ' resume-insight-badge-on'
                      : ' resume-insight-badge-off'
                  }`}
                >
                  {coverage.contactReady ? '手机+邮箱齐备' : '联系方式待补全'}
                </span>
              </div>

              <h4 className="parsed-subhead">技能词集（{result.skills.length}）</h4>
              <div className="job-skill-row">
                {result.skills.map((skill) => (
                  <span key={skill} className="skill-tag">
                    {skill}
                  </span>
                ))}
              </div>
            </section>

            <section className="drawer-section">
              {result.experiences.length > 0 ? (
                <>
                  <h3>经历结构化解析（{result.experiences.length} 段）</h3>
                  <div className="exp-list">
                    {result.experiences.map((exp, index) => (
                      <article key={`${exp.name}-${index}`} className="exp-card">
                        <div className="job-card-head">
                          <div>
                            <h4 className="exp-name">{exp.name}</h4>
                            <p className="job-company">
                              {exp.role} · {exp.period}
                            </p>
                          </div>
                          <span className="job-type-badge">{exp.kind}</span>
                        </div>

                        {exp.actionWords.length > 0 && (
                          <>
                            <h5 className="exp-field-label">动作词</h5>
                            <div className="job-skill-row">
                              {exp.actionWords.map((word) => (
                                <span key={word} className="skill-tag skill-tag-action">
                                  {word}
                                </span>
                              ))}
                            </div>
                          </>
                        )}

                        {exp.toolStack.length > 0 && (
                          <>
                            <h5 className="exp-field-label">工具栈</h5>
                            <div className="job-skill-row">
                              {exp.toolStack.map((tool) => (
                                <span key={tool} className="skill-tag">
                                  {tool}
                                </span>
                              ))}
                            </div>
                          </>
                        )}

                        <h5 className="exp-field-label">量化指标</h5>
                        <ul className="metric-list">
                          {exp.metrics.map((metric) => (
                            <li key={metric} className="metric-item">
                              {highlightMetrics(metric)}
                            </li>
                          ))}
                        </ul>
                      </article>
                    ))}
                  </div>
                </>
              ) : (
                <div className="resume-insight-empty">
                  <p className="job-empty-title">未识别到结构化经历</p>
                  <p className="job-empty-desc">
                    未从文本中识别到结构化经历，可在下方档案中手动补录
                  </p>
                </div>
              )}

              <div className="candidate-editor-load-bar">
                <button
                  type="button"
                  className="resume-upload-btn"
                  onClick={() => void handleLoadDraft(result)}
                >
                  载入到我的档案
                </button>
                <span className="resume-source-label">仅填充下方草稿，不会自动保存</span>
              </div>
            </section>

            {/* S25 原文对照折叠区：仅 PDF 入口且存在 rawText 时渲染，默认收起、展开不改变页头几何 */}
            {result.meta?.rawText && (
              <section className="drawer-section resume-insight-raw">
                <button
                  type="button"
                  className="resume-insight-raw-toggle"
                  aria-expanded={rawExpanded}
                  onClick={() => setRawExpanded((value) => !value)}
                >
                  原文对照{rawExpanded ? '（点击收起）' : '（点击展开）'}
                </button>
                {rawExpanded && (
                  <pre className="resume-insight-raw-pre">{result.meta.rawText}</pre>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* S15 我的档案校正编辑器：常驻渲染、不折叠，避免展开收起造成 scrollY 位移 */}
      <section className="candidate-editor">
        <div className="candidate-editor-head">
          <div>
            <h3>我的档案（可校正）</h3>
            <p>校正保存后，匹配/方案/面试/对比/集群/仪表盘全部评分链路立即以当前档案为事实源</p>
          </div>
          {!profileLoading && !profileError && (
            <span
              className={`candidate-editor-badge${
                profileEdited ? ' candidate-editor-badge-edited' : ''
              }`}
            >
              {profileEdited ? '已校正 · 与示例不同' : '示例档案'}
            </span>
          )}
        </div>

        {profileLoading && <div className="drawer-status">正在载入我的档案…</div>}
        {profileError && (
          <div className="drawer-status drawer-status-error" role="alert">
            {profileError}
          </div>
        )}

        {draft && !profileLoading && !profileError && (
          <>
            <div className="candidate-editor-grid">
              <label className="candidate-editor-field">
                <span className="candidate-editor-label">姓名</span>
                <input
                  className="candidate-editor-input"
                  value={draft.name}
                  onChange={(event) => patchDraft({ name: event.target.value })}
                />
              </label>

              <label className="candidate-editor-field">
                <span className="candidate-editor-label">学历</span>
                <select
                  className="candidate-editor-select"
                  value={EDUCATION_OPTIONS.includes(draft.education) ? draft.education : ''}
                  onChange={(event) =>
                    patchDraft({ education: event.target.value as Candidate['education'] })
                  }
                >
                  {!EDUCATION_OPTIONS.includes(draft.education) && (
                    <option value="" disabled>
                      请选择学历
                    </option>
                  )}
                  {EDUCATION_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>

              <label className="candidate-editor-field">
                <span className="candidate-editor-label">届别</span>
                <input
                  className="candidate-editor-input"
                  value={draft.cohort}
                  onChange={(event) => patchDraft({ cohort: event.target.value })}
                />
              </label>
            </div>

            <div className="candidate-editor-grid">
              <ChipEditor
                label="目标方向（回车/逗号添加，支持自由文本）"
                placeholder="如：数据运营"
                values={draft.targetDirections}
                onAdd={(additions) => addChip('targetDirections', additions)}
                onRemove={(value) => removeChip('targetDirections', value)}
              />
              <ChipEditor
                label="偏好城市（回车/逗号添加）"
                placeholder="如：杭州"
                values={draft.preferredCities}
                onAdd={(additions) => addChip('preferredCities', additions)}
                onRemove={(value) => removeChip('preferredCities', value)}
              />
            </div>

            <ChipEditor
              label="技能（回车/逗号添加，点 × 删除）"
              placeholder="如：SQL"
              values={draft.skills}
              onAdd={(additions) => addChip('skills', additions)}
              onRemove={(value) => removeChip('skills', value)}
            />

            <div className="candidate-editor-exp-headline">
              <h4>经历（{draft.experiences.length} 段，可增删改，允许为 0）</h4>
            </div>

            <div className="candidate-editor-exp-list">
              {draft.experiences.map((exp, index) => (
                <article key={`exp-${index}`} className="candidate-editor-exp-card">
                  <div className="candidate-editor-exp-card-head">
                    <span className="candidate-editor-exp-index">经历 {index + 1}</span>
                    <button
                      type="button"
                      className="candidate-editor-link-danger"
                      onClick={() => removeExperience(index)}
                    >
                      删除本段
                    </button>
                  </div>

                  <div className="candidate-editor-grid">
                    <label className="candidate-editor-field">
                      <span className="candidate-editor-label">类型</span>
                      <select
                        className="candidate-editor-select"
                        value={EXPERIENCE_KINDS.includes(exp.kind) ? exp.kind : ''}
                        onChange={(event) =>
                          updateExperience(index, {
                            kind: event.target.value as ExperienceItem['kind'],
                          })
                        }
                      >
                        {!EXPERIENCE_KINDS.includes(exp.kind) && (
                          <option value="" disabled>
                            请选择类型
                          </option>
                        )}
                        {EXPERIENCE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {kind}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="candidate-editor-field">
                      <span className="candidate-editor-label">名称</span>
                      <input
                        className="candidate-editor-input"
                        value={exp.name}
                        placeholder="组织或项目名"
                        onChange={(event) => updateExperience(index, { name: event.target.value })}
                      />
                    </label>

                    <label className="candidate-editor-field">
                      <span className="candidate-editor-label">角色</span>
                      <input
                        className="candidate-editor-input"
                        value={exp.role}
                        onChange={(event) => updateExperience(index, { role: event.target.value })}
                      />
                    </label>

                    <label className="candidate-editor-field">
                      <span className="candidate-editor-label">起止时间</span>
                      <input
                        className="candidate-editor-input"
                        value={exp.period}
                        placeholder="如 2026.06–2026.09"
                        onChange={(event) => updateExperience(index, { period: event.target.value })}
                      />
                    </label>
                  </div>

                  <label className="candidate-editor-field">
                    <span className="candidate-editor-label">描述</span>
                    <textarea
                      className="candidate-editor-textarea"
                      rows={3}
                      value={exp.description}
                      onChange={(event) =>
                        updateExperience(index, { description: event.target.value })
                      }
                    />
                  </label>

                  <label className="candidate-editor-field">
                    <span className="candidate-editor-label">量化指标（每行一条，空行自动过滤）</span>
                    <textarea
                      className="candidate-editor-textarea"
                      rows={3}
                      value={exp.metrics.join('\n')}
                      onChange={(event) =>
                        updateExperience(index, {
                          metrics: event.target.value
                            .split('\n')
                            .map((line) => line.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                </article>
              ))}
            </div>

            <button type="button" className="filter-reset candidate-editor-add-btn" onClick={addExperience}>
              新增一段经历
            </button>

            <div className="candidate-editor-actions">
              <button
                type="button"
                className="filter-reset"
                onClick={() => void handleSave()}
                disabled={!dirty || saving}
              >
                {saving ? '保存中…' : '保存校正'}
              </button>
              <button
                type="button"
                className="candidate-editor-btn-ghost"
                onClick={() => void handleReset()}
                disabled={saving}
              >
                恢复示例档案
              </button>
              {editorStatus && (
                <span
                  role="status"
                  className={`candidate-editor-status candidate-editor-status-${editorStatus.kind}`}
                >
                  {editorStatus.text}
                </span>
              )}
            </div>
          </>
        )}
      </section>

      {/* S20 打印导出：只消费已保存 profile（S28a 起为浏览器本地事实源），未加载/失败时按钮禁用，禁止用未保存草稿打印 */}
      <section className="resume-print-block">
        <div className="candidate-editor-head">
          <div>
            <h3>打印 / 导出 PDF</h3>
            <p>调用浏览器原生打印对话框另存为 PDF，零依赖；打印稿只取自已保存档案，未保存的草稿不会进入打印稿</p>
          </div>
          <button
            type="button"
            className="resume-upload-btn"
            onClick={() => window.print()}
            disabled={profile === null}
          >
            打印 / 导出 PDF
          </button>
        </div>
        {profile === null ? (
          <p className="resume-print-hint" role="status">
            档案尚未加载完成，暂不可打印
          </p>
        ) : (
          <ResumePrintSheet profile={profile} />
        )}
      </section>

      {/* S20 岗位差距分析：选岗器仅含引擎可选岗，远程校招岗不进入（D1 隔离不推翻） */}
      <GapAnalysisPanel />
    </section>
  );
}
