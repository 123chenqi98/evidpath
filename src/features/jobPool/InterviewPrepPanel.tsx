import { useState } from 'react';
import type { InterviewQuestion, InterviewResponse } from '@/types';
import { fetchInterview } from '@/lib/api';

interface InterviewPrepPanelProps {
  jobId: string;
}

function QuestionCard({ question }: { question: InterviewQuestion }) {
  const [open, setOpen] = useState(false);

  return (
    <article className="interview-card">
      <div className="interview-card-main">
        <p className="interview-stem">{question.stem}</p>
        <p className="interview-intent">考察意图：{question.intent}</p>
        <div className="plan-source">
          <h5>证据引用（JD 原文或简历语料真实子串）</h5>
          <p className="quote-text">「{question.evidenceQuote}」</p>
        </div>
      </div>
      <button
        type="button"
        className="interview-points-toggle"
        aria-expanded={open}
        // 与证据卡一致：阻止鼠标焦点滚动，展开/收起保持内部滚动位零跳动
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((prev) => !prev)}
      >
        {open ? '收起应答要点' : `查看应答要点（${question.answerPoints.length} 条）`}
        <span className={`evidence-caret ${open ? 'evidence-caret-open' : ''}`} aria-hidden="true">
          ⌄
        </span>
      </button>
      {open && (
        <ul className="interview-points">
          {question.answerPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function InterviewPrepPanel({ jobId }: InterviewPrepPanelProps) {
  const [data, setData] = useState<InterviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<string | null>(null);

  async function loadInterview() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchInterview(jobId);
      setData(res);
      setActiveGroup(res.item.groups[0]?.groupType ?? null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '面试题单生成失败');
    } finally {
      setLoading(false);
    }
  }

  if (!data && !loading) {
    return (
      <section className="interview-prep">
        <button type="button" className="filter-reset match-load-btn" onClick={loadInterview}>
          生成文字版面试题单（三组题 · 含应答要点）
        </button>
        {error && (
          <div className="drawer-status drawer-status-error" role="alert">
            {error}
          </div>
        )}
      </section>
    );
  }

  if (loading) {
    return (
      <section className="interview-prep">
        <div className="drawer-status">正在生成文字版面试题单，请稍候…</div>
      </section>
    );
  }

  if (!data || !activeGroup) return null;
  const { item, degraded, degradeReason } = data;
  const currentGroup = item.groups.find((group) => group.groupType === activeGroup) ?? item.groups[0];

  return (
    <section className="interview-prep">
      {degraded && (
        <div className="degraded-banner" role="status" data-degrade-code={degradeReason ?? undefined}>
          当前为离线题单快照：未接入外部模型，题目与要点由确定性规则生成，题干未经模型润色
        </div>
      )}

      <div className="interview-tabs" role="tablist">
        {item.groups.map((group) => (
          <button
            key={group.groupType}
            type="button"
            role="tab"
            aria-selected={group.groupType === activeGroup}
            className={`interview-tab ${group.groupType === activeGroup ? 'interview-tab-active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setActiveGroup(group.groupType)}
          >
            {group.title}
            <em>{group.questions.length}</em>
          </button>
        ))}
      </div>

      <div className="interview-list">
        {currentGroup.questions.map((question) => (
          <QuestionCard key={question.questionId} question={question} />
        ))}
      </div>
    </section>
  );
}
