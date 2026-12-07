import type { Job } from '@/types';

interface JobCardProps {
  job: Job;
}

export function JobCard({ job }: JobCardProps) {
  return (
    <article className="job-card">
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
    </article>
  );
}
