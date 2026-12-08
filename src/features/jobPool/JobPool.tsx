import { useMemo, useState } from 'react';
import { jobs } from '@/data/seed';
import type { Job } from '@/types';
import { JobCard } from './JobCard';
import { JobDrawer } from './JobDrawer';
import { JobFilterBar } from './JobFilterBar';
import { buildFilterOptions, EMPTY_FILTER, filterJobs, type JobFilterState } from './filters';

interface JobPoolProps {
  onGuestEnter: () => void;
  onLaunchCluster: (jobId: string) => void;
}

export function JobPool({ onGuestEnter, onLaunchCluster }: JobPoolProps) {
  const [filter, setFilter] = useState<JobFilterState>(EMPTY_FILTER);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const options = useMemo(() => buildFilterOptions(jobs), []);
  const visibleJobs = useMemo(() => filterJobs(jobs, filter), [filter]);

  return (
    <section className="job-pool">
      <div className="job-pool-head">
        <h2>岗位池</h2>
        <p>五维本地筛选：关键词 / 城市 / 学历 / 方向 / 校招类型</p>
      </div>

      {/* 游客模式零门槛入口：纯前端会话标记，不涉及任何鉴权 */}
      <div className="guest-entry-bar">
        <div className="guest-entry-copy">
          <strong>游客模式 · 一键体验虚构候选人李明</strong>
          <span>自动准备虚构演示投递数据，并引导至投递看板；全站数据均为虚构</span>
        </div>
        <button type="button" className="guest-entry-btn" onClick={onGuestEnter}>
          游客模式 · 一键体验
        </button>
      </div>

      <JobFilterBar
        filter={filter}
        options={options}
        resultCount={visibleJobs.length}
        totalCount={jobs.length}
        onChange={setFilter}
        onReset={() => setFilter(EMPTY_FILTER)}
      />

      {/* min-height 占位：结果为空时容器高度不塌陷，避免页面滚动跳动 */}
      <div className="job-list" role="list">
        {visibleJobs.length > 0 ? (
          visibleJobs.map((job) => (
            <JobCard key={job.id} job={job} onSelect={setSelectedJob} />
          ))
        ) : (
          <div className="job-empty" role="status">
            <p className="job-empty-title">没有符合当前筛选条件的岗位</p>
            <p className="job-empty-desc">试试放宽条件，或清除全部筛选后重新浏览。</p>
            <button type="button" className="filter-reset" onClick={() => setFilter(EMPTY_FILTER)}>
              清除筛选
            </button>
          </div>
        )}
      </div>

      {/* 就地展开的详情抽屉：fixed 覆盖层，不改变页面布局与滚动条，杜绝跳动 */}
      {selectedJob && (
        <JobDrawer
          job={selectedJob}
          onClose={() => setSelectedJob(null)}
          onLaunchCluster={onLaunchCluster}
        />
      )}
    </section>
  );
}
