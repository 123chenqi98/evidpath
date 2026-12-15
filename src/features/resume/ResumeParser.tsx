import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Candidate, ParsedResume, ResumeVersionMeta } from '@/types';
import type { TabKey } from '@/app/navConfig';
import { buildCandidateDraft, parseResumeFromPdf } from '@/lib/api';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';
import { browserProfileStore } from '@/features/profile/profileStore';
import {
  downloadResumeOriginal,
  fetchResumeVersion,
  fetchResumeVersions,
  renameResumeVersion,
  saveResumeVersion,
  setDefaultResumeVersion,
} from '@/features/auth/authClient';
import {
  authErrorMessage,
  buildProfilePatch,
  formatFileSize,
  formatVersionTime,
} from '@/features/auth/authModel';
import {
  openAuthOverlay,
  saveAccountProfile,
  useAuthSnapshot,
} from '@/features/auth/authStore';
import { GapAnalysisPanel } from './GapAnalysisPanel';
import { ResumeOverview } from './ResumeOverview';
import { ResumeRecommendPanel } from './ResumeRecommendPanel';
import { ResumeSectionCard } from './ResumeSectionCard';
import { ResumeStarter } from './ResumeStarter';
import { buildDocumentSections, initEntries, serializeResume, type ResumeSection } from './resumeDocument';
import {
  buildEditedPayload,
  parseEditedPayload,
  resumeDownloadName,
  resumeVersionNameFromFilename,
} from './resumeVersions';

const EDUCATION_LEVELS = ['大专', '本科', '硕士', '博士'] as const;
type Education = Candidate['education'];

/** S60 解析完成价值卡：四项固定收益，与既有能力一一对应，不新增承诺 */
const RESUME_VALUE_ITEMS = [
  { title: '结构化求职档案', detail: '可逐字段校正，带原文证据' },
  { title: '岗位匹配评分与硬门槛结论', detail: '可解释、可回溯' },
  { title: '基于简历的岗位推荐', detail: '按硬门槛与技能覆盖排序' },
  { title: '能力缺口与面试准备建议', detail: '缺口对应到具体岗位要求' },
] as const;
interface Draft {
  filename: string;
  parsed: ParsedResume;
  sections: ResumeSection[];
  /** 上传时的原 PDF 字节：只活在当前页面内存，用于「保存到我的简历库」 */
  file?: Blob;
}

// 站内切换模块保留编辑；简历原文不会写入浏览器持久存储。
let currentDraft: Draft | null = null;
// 账号切换代数：登录/退出/换号后丢弃旧草稿，防止上一账号的简历内容残留在界面
let draftEpoch = 0;
// 草稿归属的账号代数：组件重挂载时先校验归属，避免「首帧闪出上一账号简历」
let currentDraftEpoch = 0;

interface VersionNotice {
  kind: 'ok' | 'error';
  text: string;
}

export function ResumeParser({ onNavigate }: { onNavigate?: (tab: TabKey) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  // S54 账号简历库：版本列表 / 恢复 / 下载 / 默认版本
  const auth = useAuthSnapshot();
  const signedIn = auth.enabled && auth.user !== null;
  // 只认属于当前账号代数的草稿：换号后即使组件重挂载也不会先渲染上一账号简历
  const initialDraft = currentDraft && currentDraftEpoch === auth.epoch ? currentDraft : null;
  const [draft, setDraft] = useState(initialDraft);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [name, setName] = useState(initialDraft?.parsed.basic.name ?? '');
  const [education, setEducation] = useState(initialDraft?.parsed.basic.education ?? '');
  const [versions, setVersions] = useState<ResumeVersionMeta[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [versionNotice, setVersionNotice] = useState<VersionNotice | null>(null);
  const [versionBusyId, setVersionBusyId] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);

  // 账号切换（登录/退出/换号）：清空上一账号留在内存的简历草稿，避免串号展示
  useEffect(() => {
    if (draftEpoch === auth.epoch) return;
    draftEpoch = auth.epoch;
    currentDraft = null;
    currentDraftEpoch = auth.epoch;
    setDraft(null);
    setName('');
    setEducation('');
    setFeedback('');
    setError('');
    setVersionNotice(null);
  }, [auth.epoch]);

  const loadVersions = async () => {
    if (!signedIn) {
      setVersions([]);
      setVersionsError(null);
      return;
    }
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      setVersions(await fetchResumeVersions());
    } catch (err: unknown) {
      setVersions([]);
      setVersionsError(authErrorMessage(err));
    } finally {
      setVersionsLoading(false);
    }
  };

  useEffect(() => {
    void loadVersions();
    // eslint 依赖不引入函数身份：只在账号态/代数变化时重新拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, auth.epoch]);

  function updateDraft(next: Draft) {
    currentDraft = next;
    currentDraftEpoch = auth.epoch;
    setDraft(next);
    setFeedback('');
  }

  async function upload(file: File) {
    setLoading(true);
    setError('');
    try {
      const parsed = await parseResumeFromPdf(file);
      const sections = buildDocumentSections(parsed);
      if (!sections.some((section) => section.body.trim())) {
        throw new Error('没有读到可编辑的内容，请上传能够选择文字的 PDF。');
      }
      updateDraft({ filename: file.name, parsed, sections, file });
      nextId.current = 0;
      setName(parsed.basic.name ?? '');
      setEducation(parsed.basic.education ?? '');
      markOnboardingStep('s1_resume');
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失败，请重新上传。');
    } finally {
      setLoading(false);
    }
  }

  function addSection() {
    if (!draft) return;
    let id: string;
    do { id = `manual-${nextId.current++}`; } while (draft.sections.some((section) => section.id === id));
    updateDraft({ ...draft, sections: [...draft.sections, { id, kind: 'custom', title: '', body: '' }] });
  }

  function exportText() {
    if (!draft) return;
    const url = URL.createObjectURL(new Blob([serializeResume(draft.sections, 'markdown')], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${draft.filename.replace(/\.pdf$/i, '')}-编辑稿.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function saveProfile() {
    if (!draft || !name.trim() || !EDUCATION_LEVELS.includes(education as Education)) return;
    setSaving(true);
    setFeedback('');
    try {
      const { item } = await buildCandidateDraft(draft.parsed, serializeResume(draft.sections, 'text'));
      const candidate: Candidate = {
        ...item,
        name: name.trim(),
        education: education as Education,
        experiences: item.experiences.filter((entry) => entry.name.trim()),
        source: { isFictional: false, label: '已校对的上传简历' },
      };
      if (signedIn) {
        // 账号模式：求职档案先写服务端，成功后才回写本机缓存，绝不假成功
        await saveAccountProfile(buildProfilePatch(candidate));
        setFeedback('求职档案已保存到账号。');
      } else {
        browserProfileStore.init(() => new Date().toISOString()).saveProfile(candidate);
        setFeedback('求职档案已保存。');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '保存失败，请重试。');
    } finally {
      setSaving(false);
    }
  }

  /** 保存原 PDF + 解析结果 + 编辑稿到账号；只有服务端返回成功才提示已备份 */
  async function saveToAccountLibrary() {
    if (!draft) return;
    if (!signedIn) {
      openAuthOverlay('login');
      return;
    }
    if (!draft.file) {
      setVersionNotice({
        kind: 'error',
        text: '当前编辑稿是从账号恢复的，缺少原 PDF 字节；请重新上传 PDF 后再备份新版本。',
      });
      return;
    }
    setBackupBusy(true);
    setVersionNotice(null);
    try {
      const meta = await saveResumeVersion({
        file: draft.file,
        filename: draft.filename,
        name: resumeVersionNameFromFilename(draft.filename),
        parsed: draft.parsed,
        edited: buildEditedPayload(draft.sections),
      });
      setVersionNotice({
        kind: 'ok',
        text: `已备份到我的简历库：${meta.name}（${formatFileSize(meta.fileSize)}${meta.isDefault ? '，默认版本' : ''}）`,
      });
      await loadVersions();
    } catch (err: unknown) {
      setVersionNotice({
        kind: 'error',
        text: `备份失败：${authErrorMessage(err)}`,
      });
    } finally {
      setBackupBusy(false);
    }
  }

  async function restoreVersion(meta: ResumeVersionMeta) {
    setVersionBusyId(meta.id);
    setVersionNotice(null);
    try {
      const detail = await fetchResumeVersion(meta.id);
      // 账号里只保存正文：恢复时按日期抬头重新分段，分段编辑模型不落库
      const sections = initEntries(parseEditedPayload(detail.edited) ?? buildDocumentSections(detail.parsed));
      if (!sections.some((section) => section.body.trim())) {
        throw new Error('该版本的编辑稿没有可恢复的内容');
      }
      updateDraft({
        filename: `${meta.name}.pdf`,
        parsed: detail.parsed,
        sections,
      });
      setName(detail.parsed.basic?.name ?? '');
      setEducation(detail.parsed.basic?.education ?? '');
      setVersionNotice({
        kind: 'ok',
        text: `已恢复「${meta.name}」的编辑稿，可继续编辑；重新上传原 PDF 后才能再备份新版本。`,
      });
    } catch (err: unknown) {
      setVersionNotice({ kind: 'error', text: `恢复失败：${authErrorMessage(err)}` });
    } finally {
      setVersionBusyId(null);
    }
  }

  async function downloadVersion(meta: ResumeVersionMeta) {
    setVersionBusyId(meta.id);
    setVersionNotice(null);
    try {
      const blob = await downloadResumeOriginal(meta.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = resumeDownloadName(meta);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setVersionNotice({ kind: 'ok', text: `已下载「${meta.name}」的原 PDF` });
    } catch (err: unknown) {
      setVersionNotice({ kind: 'error', text: `下载失败：${authErrorMessage(err)}` });
    } finally {
      setVersionBusyId(null);
    }
  }

  async function renameVersion(meta: ResumeVersionMeta) {
    const next = window.prompt('重命名简历版本（最多 80 个字符）', meta.name);
    if (next === null) return;
    if (!next.trim()) {
      setVersionNotice({ kind: 'error', text: '版本名不能为空' });
      return;
    }
    setVersionBusyId(meta.id);
    setVersionNotice(null);
    try {
      await renameResumeVersion(meta.id, next.trim());
      await loadVersions();
      setVersionNotice({ kind: 'ok', text: '版本名已更新' });
    } catch (err: unknown) {
      setVersionNotice({ kind: 'error', text: `重命名失败：${authErrorMessage(err)}` });
    } finally {
      setVersionBusyId(null);
    }
  }

  async function makeDefaultVersion(meta: ResumeVersionMeta) {
    setVersionBusyId(meta.id);
    setVersionNotice(null);
    try {
      await setDefaultResumeVersion(meta.id);
      await loadVersions();
      setVersionNotice({ kind: 'ok', text: `已把「${meta.name}」设为默认版本；以后新建投递会快照该版本` });
    } catch (err: unknown) {
      setVersionNotice({ kind: 'error', text: `设置默认失败：${authErrorMessage(err)}` });
    } finally {
      setVersionBusyId(null);
    }
  }

  const printable = draft?.sections.filter((section) => section.body.trim()) ?? [];

  return (
    <section className="resume-parser">
      <div className="job-pool-head">
        <h2>简历解析</h2>
        <p>PDF 会发送到服务端提取文字。拆分后按板块核对和修改，再导出编辑稿。</p>
      </div>

      {/* S60：无编辑稿时交给新手双入口（我有简历 / 我没有简历），有编辑稿或正在解析时才显示操作条 */}
      {(draft || loading) && (
        <div className="resume-action-bar">
          <button type="button" className="resume-upload-btn" onClick={() => inputRef.current?.click()} disabled={loading || saving}>
            {draft ? '更换简历 PDF' : '上传简历 PDF'}
          </button>
          <span className="resume-source-label" role="status">
            {loading ? '正在提取文字并拆分板块…' : draft ? `${draft.filename} · ${printable.length} 个有内容的板块` : '支持有可选中文字的 PDF'}
          </span>
        </div>
      )}
      {!draft && !loading && (
        <ResumeStarter onPickResume={() => inputRef.current?.click()} disabled={saving} />
      )}
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" aria-label="选择简历 PDF" className="resume-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          if (draft && !window.confirm('更换 PDF 将替换当前编辑稿，请确认已导出需要保留的内容。')) return;
          void upload(file);
        }} />

      {/* S60：解析失败时说清缺什么、怎么补，不显示空价值卡 */}
      {error && (
        <div className="resume-error" role="alert">
          <p className="resume-error-title">解析没有完成：{error}</p>
          <ul className="resume-error-list">
            <li>扫描件、图片版 PDF 没有文字层：换成能选中文字的 PDF 再传。</li>
            <li>文件超过 5MB 或不是 PDF：压缩或另存为 PDF 后重试。</li>
            <li>手上只有纸质简历：先做一份能导出可选中文字的 PDF，再回来上传。</li>
          </ul>
        </div>
      )}

      {auth.enabled && (
        <section className="resume-versions" aria-labelledby="resume-versions-title">
          <div className="resume-versions-head">
            <div>
              <h3 id="resume-versions-title">我的简历版本</h3>
              <p>原 PDF、解析结果与编辑稿保存在账号；换设备登录同一账号即可下载或恢复。</p>
            </div>
            {signedIn && (
              <button
                type="button"
                className="resume-version-btn"
                disabled={versionsLoading || versionBusyId !== null}
                onClick={() => void loadVersions()}
              >
                {versionsLoading ? '刷新中…' : '刷新列表'}
              </button>
            )}
          </div>

          {!signedIn ? (
            <div className="resume-versions-empty">
              <span>登录后可备份简历原件与编辑稿，并在其它设备恢复。</span>
              <button
                type="button"
                className="resume-version-btn resume-version-btn-primary"
                onClick={() => openAuthOverlay('login')}
              >
                登录 / 注册
              </button>
            </div>
          ) : versionsLoading ? (
            <p className="resume-versions-empty">正在读取账号里的简历版本…</p>
          ) : versionsError ? (
            <div className="resume-versions-empty" role="alert">
              <span>{versionsError}</span>
              <button type="button" className="resume-version-btn" onClick={() => void loadVersions()}>
                重试
              </button>
            </div>
          ) : versions.length === 0 ? (
            <p className="resume-versions-empty">
              账号里还没有简历版本：上传 PDF 后点「保存到我的简历库」，原件与编辑稿会一起备份。
            </p>
          ) : (
            <ul className="resume-version-list">
              {versions.map((version) => (
                <li className="resume-version-item" key={version.id}>
                  <div className="resume-version-main">
                    <p className="resume-version-name">
                      {version.name}
                      {version.isDefault && <span className="verdict-pill verdict-pass">默认</span>}
                    </p>
                    <p className="resume-version-meta">
                      {version.originalFilename} · {formatFileSize(version.fileSize)} · 保存于{' '}
                      {formatVersionTime(version.createdAt)}
                    </p>
                  </div>
                  <div className="resume-version-actions">
                    <button
                      type="button"
                      className="resume-version-btn"
                      disabled={versionBusyId !== null}
                      onClick={() => void downloadVersion(version)}
                    >
                      下载原件
                    </button>
                    <button
                      type="button"
                      className="resume-version-btn"
                      disabled={versionBusyId !== null}
                      onClick={() => void restoreVersion(version)}
                    >
                      {versionBusyId === version.id ? '处理中…' : '恢复编辑稿'}
                    </button>
                    <button
                      type="button"
                      className="resume-version-btn"
                      disabled={versionBusyId !== null || version.isDefault}
                      onClick={() => void makeDefaultVersion(version)}
                    >
                      {version.isDefault ? '当前默认' : '设为默认'}
                    </button>
                    <button
                      type="button"
                      className="resume-version-btn"
                      disabled={versionBusyId !== null}
                      onClick={() => void renameVersion(version)}
                    >
                      重命名
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {versionNotice && (
            <p
              className={
                versionNotice.kind === 'ok'
                  ? 'resume-version-notice'
                  : 'resume-version-notice resume-version-notice-error'
              }
              role={versionNotice.kind === 'error' ? 'alert' : 'status'}
            >
              {versionNotice.text}
            </p>
          )}
        </section>
      )}

      {draft && (
        <div className="resume-document">
          <ResumeOverview parsed={draft.parsed} />
          {/* S60 价值闭环：只有真的解析出内容才显示四项收益与两个主行动 */}
          {printable.length > 0 && (
            <section className="resume-value" aria-labelledby="resume-value-title">
              <div className="resume-value-head">
                <h3 id="resume-value-title">解析完成，你现在可以</h3>
                <p>这四件事都用这份简历直接做；推荐区就在价值卡下方。</p>
              </div>
              <ul className="resume-value-list">
                {RESUME_VALUE_ITEMS.map((item) => (
                  <li className="resume-value-item" key={item.title}>
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
              <div className="resume-value-actions">
                <button type="button" className="resume-upload-btn" onClick={() => onNavigate?.('jobs')}>
                  看推荐岗位
                </button>
                <button type="button" className="filter-reset" onClick={() => onNavigate?.('cluster')}>
                  去决策集群
                </button>
              </div>
            </section>
          )}
          <ResumeRecommendPanel
            resumeText={serializeResume(draft.sections, 'text')}
            education={education}
            onEducationChange={setEducation}
            disabled={loading || saving}
            onNavigate={onNavigate}
          />
          <div className="candidate-editor-head resume-document-toolbar">
            <div>
              <h3>简历板块</h3>
              <p>实习、项目等板块已按经历分段，可逐段修改抬头、时间与正文。编辑稿在当前页面会话内保留，刷新或关闭页面前请先导出。</p>
            </div>
            <div className="resume-document-actions">
              <button className="filter-reset" type="button" onClick={exportText} disabled={!printable.length || loading}>下载 Markdown</button>
              <button className="resume-upload-btn" type="button" onClick={() => window.print()} disabled={!printable.length || loading}>导出 PDF</button>
              {auth.enabled && (
                <button
                  className="resume-upload-btn"
                  type="button"
                  disabled={!printable.length || loading || backupBusy}
                  onClick={() => void saveToAccountLibrary()}
                >
                  {backupBusy
                    ? '正在备份…'
                    : signedIn
                      ? '保存到我的简历库'
                      : '登录后备份简历'}
                </button>
              )}
            </div>
          </div>
          {draft.sections.map((section, index) => (
            <ResumeSectionCard
              key={section.id}
              section={section}
              index={index}
              loading={loading}
              onChange={(next) => updateDraft({ ...draft, sections: draft.sections.map((item) => item.id === next.id ? next : item) })}
              onRemove={section.id.startsWith('manual-') ? () => {
                updateDraft({ ...draft, sections: draft.sections.filter((item) => item.id !== section.id) });
              } : undefined}
            />
          ))}
          <button type="button" className="filter-reset" disabled={loading} onClick={addSection}>新增自定义板块</button>
          {draft.parsed.meta?.rawText && (
            <details className="candidate-editor">
              <summary>核对 PDF 提取原文</summary>
              <pre className="resume-insight-raw-pre">{draft.parsed.meta.rawText}</pre>
            </details>
          )}
          <details className="candidate-editor">
            <summary>保存为求职档案，用于岗位评估</summary>
            <p>从当前编辑稿提取评估所用的经历和技能。确认姓名与学历后保存，不影响导出的简历。</p>
            <div className="candidate-editor-grid">
              <label className="candidate-editor-field">姓名<input className="candidate-editor-input" value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label className="candidate-editor-field">学历
                <select className="candidate-editor-input" value={education} onChange={(event) => setEducation(event.target.value)}>
                  <option value="">请选择</option>
                  {EDUCATION_LEVELS.map((level) => <option key={level}>{level}</option>)}
                </select>
              </label>
            </div>
            <div className="resume-document-actions">
              <button type="button" className="resume-upload-btn" disabled={!name.trim() || !EDUCATION_LEVELS.includes(education as Education) || !printable.length || saving || loading} onClick={() => void saveProfile()}>{saving ? '正在保存…' : '保存求职档案'}</button>
              {feedback && <span role="status">{feedback}</span>}
              {onNavigate && <button type="button" className="filter-reset" onClick={() => onNavigate('jobs')}>去岗位池</button>}
              {onNavigate && <button type="button" className="filter-reset" onClick={() => onNavigate('cluster')}>去决策集群</button>}
            </div>
            <details>
              <summary>查看岗位差距分析</summary>
              <GapAnalysisPanel />
            </details>
          </details>
          {printable.length > 0 && createPortal(
            <article className="resume-document-print" aria-label="简历打印稿">
              {printable.map((section) => (
                <section key={section.id}>
                  <h2>{section.title.trim() || '附加信息'}</h2>
                  <p>{section.body.trim()}</p>
                </section>
              ))}
            </article>, document.body,
          )}
        </div>
      )}
    </section>
  );
}
