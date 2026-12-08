import { useRef, useState } from 'react';
import type { ParsedResume } from '@/types';
import { parseResumeFromPdf, parseResumeFromSeed } from '@/lib/api';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';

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

export function ResumeParser() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ParsedResume | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('');

  async function runParsing(task: () => Promise<ParsedResume>, label: string) {
    setLoading(true);
    setError(null);
    try {
      const parsed = await task();
      setResult(parsed);
      setSourceLabel(label);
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

        {result && !loading && (
          <>
            <section className="drawer-section">
              <h3>基本信息 · {result.entry === 'pdf' ? 'PDF 入口' : 'JSON 入口'}</h3>
              <div className="gate-row">
                <span className="gate-chip">
                  姓名<b>{result.basic.name ?? '未识别'}</b>
                </span>
                <span className="gate-chip">
                  学历<b>{result.basic.education ?? '未识别'}</b>
                </span>
                <span className="gate-chip">
                  届别<b>{result.basic.cohort ?? '未识别'}</b>
                </span>
                <span className="gate-chip">
                  目标方向<b>{result.basic.targetDirections.join('、') || '未识别'}</b>
                </span>
                <span className="gate-chip">
                  偏好城市<b>{result.basic.preferredCities.join('、') || '未识别'}</b>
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
            </section>
          </>
        )}
      </div>
    </section>
  );
}
