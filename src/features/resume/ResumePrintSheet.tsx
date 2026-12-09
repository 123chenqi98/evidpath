// S20 简历打印稿：只读消费已保存 profile（服务端事实源），自身不触网、无按钮、不做任何持久化。
// 屏幕态是白底描边的纸张预览；打印时由 global.css 末尾全仓唯一的 @media print 块定点输出。
import type { Candidate } from '@/types';
import { buildResumeSheet } from './resumeGapModel';

interface ResumePrintSheetProps {
  /** 由 ResumeParser 透传的已保存 profile，禁止传未保存 draft */
  profile: Candidate;
}

export function ResumePrintSheet({ profile }: ResumePrintSheetProps) {
  const sheet = buildResumeSheet(profile);

  return (
    <article className="resume-print-sheet" aria-label="简历打印稿预览">
      <h3 className="resume-print-name">{sheet.name}</h3>

      <div className="resume-print-meta">
        {sheet.metaLines.map((line) => (
          <span key={line} className="resume-print-meta-item">
            {line}
          </span>
        ))}
      </div>

      <section className="resume-print-section">
        <h4 className="resume-print-section-title">技能清单</h4>
        {sheet.skills.length > 0 ? (
          <ul className="resume-print-skills">
            {sheet.skills.map((skill) => (
              <li key={skill} className="resume-print-skill">
                {skill}
              </li>
            ))}
          </ul>
        ) : (
          <p className="resume-print-empty">—</p>
        )}
      </section>

      <section className="resume-print-section">
        <h4 className="resume-print-section-title">经历（{sheet.experiences.length} 段）</h4>
        {sheet.experiences.length > 0 ? (
          sheet.experiences.map((exp, index) => (
            <div key={`${exp.heading}-${index}`} className="resume-print-exp">
              <div className="resume-print-exp-head">
                <span className="resume-print-exp-heading">{exp.heading}</span>
                <span className="resume-print-exp-role">{exp.rolePeriod}</span>
              </div>
              <p className="resume-print-exp-desc">{exp.description}</p>
              {exp.metrics.length > 0 ? (
                <ul className="resume-print-metrics">
                  {exp.metrics.map((metric) => (
                    <li key={metric} className="resume-print-metric">
                      {metric}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="resume-print-empty">—</p>
              )}
            </div>
          ))
        ) : (
          <p className="resume-print-empty">—</p>
        )}
      </section>
    </article>
  );
}
