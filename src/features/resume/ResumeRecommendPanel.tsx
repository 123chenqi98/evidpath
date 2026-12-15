// S55 简历岗位推荐面板：把当前编辑稿正文交给 /api/resume/recommend，渲染规则层排序结果。
// 纪律（对齐 GapAnalysisPanel）：
// 1. 请求只走 src/lib/api.ts 既有封装，本组件不出现直接 fetch，不新增 LLM 调用、不碰 storage；
// 2. 只渲染服务端下发的规则事实（硬门槛明细 / 技能覆盖 / 推荐语 / 缺口 / 原文引用），不在前端拼造结论；
// 3. 编辑稿变化后旧结果标记为过期，由用户手动重新生成，不自动重复请求。
import { useState } from 'react';
import type { TabKey } from '@/app/navConfig';
import { MATCH_DIMENSION_LABEL } from '@/types';
import type { RecommendItem, Recommendation } from '@/types';
import { fetchResumeRecommendations } from '@/lib/api';

const EDUCATION_LEVELS = ['大专', '本科', '硕士', '博士'] as const;
const SHORT_DIMENSION_LABEL: Record<RecommendItem['dimensions'][number]['dimension'], string> = {
  d1HardGate: '硬门槛',
  d2Skill: '技能',
  d3Experience: '经历',
  d4Quantitative: '量化',
  d5RiskFit: '风险',
};

type Status = 'idle' | 'loading' | 'done';

interface Props {
  /** 当前编辑稿正文（与导出、保存求职档案同一份文本） */
  resumeText: string;
  /** 评估用学历：简历未识别或识别有误时由用户选择 */
  education: string;
  onEducationChange: (value: string) => void;
  disabled: boolean;
  onNavigate?: (tab: TabKey) => void;
}

export function ResumeRecommendPanel({ resumeText, education, onEducationChange, disabled, onNavigate }: Props) {
  const [status, setStatus] = useState<Status>('idle');
  const [data, setData] = useState<Recommendation | null>(null);
  const [error, setError] = useState('');
  const [generatedFor, setGeneratedFor] = useState('');

  const educationReady = (EDUCATION_LEVELS as readonly string[]).includes(education);
  const stale = data !== null && generatedFor !== resumeText;

  async function generate() {
    setStatus('loading');
    setError('');
    try {
      const response = await fetchResumeRecommendations({ resumeText, education });
      setData(response.item);
      setGeneratedFor(resumeText);
      setStatus('done');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '岗位推荐生成失败');
      setStatus(data ? 'done' : 'idle');
    }
  }

  return (
    <section className="candidate-editor resume-rec" aria-labelledby="resume-rec-title">
      <div className="resume-rec-head">
        <div>
          <h3 id="resume-rec-title">岗位推荐</h3>
          <p>
            用确定性规则（硬门槛 / 技能覆盖 / 经历相关 / 量化成果 / 风险）给引擎可选岗位打分排序，
            不调用外部模型；编辑稿改动后可重新生成。
          </p>
        </div>
        <div className="resume-rec-controls">
          <label className="resume-rec-education">
            <span className="candidate-editor-label">按此学历评估</span>
            <select
              className="candidate-editor-select"
              value={education}
              disabled={disabled || status === 'loading'}
              onChange={(event) => onEducationChange(event.target.value)}
            >
              <option value="">请选择学历</option>
              {EDUCATION_LEVELS.map((level) => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="resume-upload-btn"
            disabled={disabled || status === 'loading' || !educationReady || !resumeText.trim()}
            onClick={() => void generate()}
          >
            {status === 'loading' ? '正在打分…' : data ? '重新生成推荐' : '生成岗位推荐'}
          </button>
        </div>
      </div>

      {!educationReady && status === 'idle' && (
        <p className="resume-insight-hint">简历里没有可靠识别出学历，请先在上方选择学历（硬门槛判定依据），再生成推荐。</p>
      )}

      {status === 'loading' && <p className="drawer-status" role="status">正在按规则为岗位打分…</p>}

      {error && (
        <p className="drawer-status drawer-status-error" role="alert">{error}</p>
      )}

      {status === 'done' && data && (
        <div className="resume-rec-body">
          {stale && (
            <p className="resume-insight-hint" role="status">
              编辑稿在生成后有过改动，当前结果基于生成时的版本；点「重新生成推荐」刷新。
            </p>
          )}
          <p className="resume-rec-summary">
            {data.candidate.education}
            {data.candidate.cohort ? ` · ${data.candidate.cohort}` : ''}
            {data.candidate.preferredCities.length > 0 ? ` · 偏好 ${data.candidate.preferredCities.join('、')}` : ''}
            ：{data.jobCount} 个岗位中 {data.passedCount} 个通过硬门槛（学历与届别）。
          </p>

          {data.items.filter((item) => item.hardGatePassed).length > 0 && (
            <ul className="resume-rec-list">
              {data.items.filter((item) => item.hardGatePassed).map((item) => (
                <RecommendCard key={item.jobId} item={item} />
              ))}
            </ul>
          )}
          {data.passedCount === 0 && (
            <p className="resume-insight-hint">
              没有岗位通过硬门槛：请核对学历与届别选择是否与简历一致；以下岗位仅供参考。
            </p>
          )}
          {data.items.some((item) => !item.hardGatePassed) && (
            <>
              <h4 className="resume-rec-group-title">硬门槛未通过（仅供参考）</h4>
              <ul className="resume-rec-list">
                {data.items.filter((item) => !item.hardGatePassed).map((item) => (
                  <RecommendCard key={item.jobId} item={item} />
                ))}
              </ul>
            </>
          )}

          <div className="resume-document-actions">
            {onNavigate && (
              <button type="button" className="filter-reset" onClick={() => onNavigate('jobs')}>
                去岗位池生成完整五维评分
              </button>
            )}
            <span className="resume-source-label">规则层估算，不含语义评分；完整五维评分在岗位池生成。</span>
          </div>
        </div>
      )}
    </section>
  );
}

function RecommendCard({ item }: { item: RecommendItem }) {
  const terms = item.experience.matchedTerms;
  return (
    <li className="resume-rec-card">
      <div className="resume-rec-card-head">
        <span className="resume-rec-rank">#{item.rank}</span>
        <div className="resume-rec-title">
          <h4>{item.title}</h4>
          <p>
            {item.company} · {item.city} · {item.direction} · 要求 {item.educationRequired} / {item.cohortRequired}（{item.jobId}）
          </p>
        </div>
        <div className="resume-rec-score">
          <span className="resume-rec-score-num">{item.totalScore}</span>
          <span className="resume-rec-score-label">规则分</span>
        </div>
        <span className={`decision-badge decision-${item.tier}`}>{item.tier}</span>
      </div>

      <div className="resume-rec-checks" aria-label="硬门槛">
        {item.checks.map((check) => (
          <span
            key={check.key}
            className={`verdict-pill ${check.passed ? 'verdict-pass' : 'verdict-fail'}`}
            title={check.detail}
          >
            {check.label} {check.passed ? '满足' : '不满足'}
          </span>
        ))}
      </div>

      <div className="resume-rec-dims">
        {item.dimensions.map((dimension) => (
          <div className="resume-rec-dim" key={dimension.dimension} title={MATCH_DIMENSION_LABEL[dimension.dimension]}>
            <span className="resume-rec-dim-label">{SHORT_DIMENSION_LABEL[dimension.dimension]}</span>
            <span className="resume-rec-dim-bar" aria-hidden="true">
              <span className="resume-rec-dim-fill" style={{ width: `${Math.max(0, Math.min(100, dimension.score))}%` }} />
            </span>
            <span className="resume-rec-dim-score">{dimension.score}</span>
          </div>
        ))}
      </div>

      <div className="resume-rec-lines">
        {item.highlights.map((line) => (
          <p className="resume-rec-line resume-rec-line-on" key={line}>{line}</p>
        ))}
        {item.gaps.map((line) => (
          <p className="resume-rec-line resume-rec-line-off" key={line}>{line}</p>
        ))}
      </div>

      {item.skills.missingRequired.length > 0 && (
        <p className="resume-rec-skills">
          <span className="candidate-editor-label">未覆盖技能</span>
          {item.skills.missingRequired.map((skill) => (
            <span className="verdict-pill verdict-fail" key={skill}>{skill}</span>
          ))}
        </p>
      )}

      {terms.length > 0 && (
        <details className="resume-rec-terms">
          <summary>JD 关键词命中 {item.experience.hitCount} 项，及对应简历原文</summary>
          <ul>
            {terms.map((term) => (
              <li key={term.term}>
                <strong>{term.term}</strong>
                {term.quote && <span>「{term.quote}」</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
