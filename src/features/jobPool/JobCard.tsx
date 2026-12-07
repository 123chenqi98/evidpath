import type { Job } from '@/types';

interface JobCardProps {
  job: Job;
  onSelect?: (job: Job) => void;
}

export function JobCard({ job, onSelect }: JobCardProps) {
  const clickable = typeof onSelect === 'function';
  return (
    <article
      className={clickable ? 'job-card job-card-clickable' : 'job-card'}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `查看 ${job.title} 解析详情` : undefined}
      onClick={clickable ? () => onSelect(job) : undefined}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(job);
              }
            }
          : undefined
      }
    >
      <div className="job-card-head">
        <div>
          <h3 className="job-title">{job.title}</h3>
          <p className="job-company">{job.company}</p>
        </div>
        <span className="job-type-badge">{job.recruitType}</span>
      </div>

      <div className="job-meta">
        <span>{job.city}</span>
        <span aria-hidden="true">·</span>
        <span>{job.educationRequired}</span>
        <span aria-hidden="true">·</span>
        <span>{job.cohortRequired}</span>
        <span aria-hidden="true">·</span>
        <span className="job-direction">{job.direction}</span>
      </div>

      <div className="job-skill-row">
        {job.requiredSkills.map((skill) => (
          <span key={skill} className="skill-tag">
            {skill}
          </span>
        ))}
      </div>

      {clickable && <p className="job-card-cta">点击查看 JD 解析详情</p>}
    </article>
  );
}
