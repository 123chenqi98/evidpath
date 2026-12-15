// S55 简历解析结果概览：把 ParsedResume 推导为覆盖度 + 关键字段 + 识别置信度。
// 纪律：只做只读展示，推导全部委托 buildResumeCoverage 纯函数；不触网、不碰 storage。
import type { ParsedResume } from '@/types';
import type { FieldEvidence } from '@/types/parsed';
import { buildResumeCoverage } from './resumeInsights';

const CONFIDENCE_LABEL: Record<FieldEvidence['confidence'], string> = { high: '可信度高', medium: '可信度中', low: '未识别' };

export function ResumeOverview({ parsed }: { parsed: ParsedResume }) {
  const coverage = buildResumeCoverage(parsed);
  const basic = parsed.basic;
  const facts: Array<{ label: string; value: string | null }> = [
    { label: '姓名', value: basic.name },
    { label: '学历', value: basic.education },
    { label: '届别', value: basic.cohort },
    { label: '目标方向', value: basic.targetDirections.length > 0 ? basic.targetDirections.join('、') : null },
    { label: '偏好城市', value: basic.preferredCities.length > 0 ? basic.preferredCities.join('、') : null },
  ];

  return (
    <section className="candidate-editor resume-overview" aria-labelledby="resume-overview-title">
      <div className="resume-overview-head">
        <div>
          <h3 id="resume-overview-title">解析结果</h3>
          <p>
            识别到 {coverage.experienceCount} 段经历、{coverage.skillCount} 项技能
            {parsed.contacts?.phone || parsed.contacts?.email ? '，联系方式已提取' : ''}
            ；下方板块可逐段核对修改。
          </p>
        </div>
        <div className="resume-insight-coverage-head">
          <span className="resume-insight-coverage-percent">{coverage.coveragePercent}%</span>
          <span className="resume-insight-coverage-count">
            关键字段 {coverage.recognizedCount}/{coverage.totalCount}
          </span>
        </div>
      </div>

      <div
        className="resume-insight-coverage-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={coverage.coveragePercent}
        aria-label="关键字段覆盖度"
      >
        <div className="resume-insight-coverage-fill" style={{ width: `${coverage.coveragePercent}%` }} />
      </div>

      <dl className="resume-overview-facts">
        {facts.map((fact) => (
          <div className="resume-overview-fact" key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className={fact.value ? undefined : 'resume-overview-fact-missing'}>{fact.value ?? '未识别'}</dd>
          </div>
        ))}
      </dl>

      <div className="resume-insight-badges">
        {coverage.fields.map((field) => (
          <span
            key={field.key}
            className={`resume-insight-badge ${field.recognized ? 'resume-insight-badge-on' : 'resume-insight-badge-off'}`}
            title={field.evidence ? `依据原文：${field.evidence}` : undefined}
          >
            {field.label} · {field.recognized ? CONFIDENCE_LABEL[field.confidence] : '未识别'}
          </span>
        ))}
        <span className={`resume-insight-badge ${coverage.contactReady ? 'resume-insight-badge-on' : 'resume-insight-badge-off'}`}>
          手机 / 邮箱{coverage.contactReady ? '齐备' : '不全'}
        </span>
      </div>

      {coverage.missingLabels.length > 0 && (
        <p className="resume-insight-hint">
          未识别：{coverage.missingLabels.join('、')}。可在下方板块补充后再导出；保存求职档案或生成岗位推荐时可手动填写学历。
        </p>
      )}
    </section>
  );
}
