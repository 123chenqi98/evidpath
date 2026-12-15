/**
 * S57 岗位池统计四卡面板。
 * 数字全部来自 GET /api/jobs/stats；失败时四卡显「—」并提供重试，
 * 绝不用 0 冒充。口径说明可聚焦/可展开，文案直接使用接口 definitions。
 * 公司/岗位两卡额外写明数据来源、北京时间快照与当前可浏览记录数。
 */
import { useState } from 'react';
import type { JobStatsResponse } from '@/types';
import {
  buildPoolStatCards,
  buildStatsSourceMeta,
} from './jobPoolStatsModel';

interface JobStatsPanelProps {
  stats: JobStatsResponse | null;
  failed: boolean;
  onRetry: () => void;
}

export function JobStatsPanel({ stats, failed, onRetry }: JobStatsPanelProps) {
  const cards = buildPoolStatCards(stats);
  const meta = buildStatsSourceMeta(stats);
  const [openKey, setOpenKey] = useState<string | null>(null);

  return (
    <div className="s57-stats-panel">
      {failed && (
        <div className="s57-stats-error" role="alert">
          <span>统计口径暂时加载失败，四卡数字暂不可用。</span>
          <button type="button" className="s57-stats-retry" onClick={onRetry}>
            重新加载统计
          </button>
        </div>
      )}
      <div className="job-stat-strip">
        {cards.map((card) => {
          const expanded = openKey === card.key;
          const showSource = meta && (card.key === 'companies' || card.key === 'positions');
          return (
            <article className="job-stat-card s57-stat-card" key={card.key}>
              <div className="s57-stat-top">
                <span className="job-stat-value" aria-live="polite">
                  {card.value}
                </span>
                <button
                  type="button"
                  className="s57-stat-info"
                  aria-expanded={expanded}
                  aria-controls={`s57-stat-def-${card.key}`}
                  onClick={() => setOpenKey(expanded ? null : card.key)}
                >
                  口径
                </button>
              </div>
              <span className="job-stat-label">{card.label}</span>
              {expanded && (
                <p className="s57-stat-def" id={`s57-stat-def-${card.key}`}>
                  {card.definition}
                </p>
              )}
              {showSource && meta && (
                <span className="s57-stat-source">
                  数据来源：{meta.sourceLabel} · 同步于 {meta.snapshotBeijing || meta.snapshotAtRaw || '时间未注明'}
                  （北京时间）
                </span>
              )}
              {showSource && meta && (
                <span className="s57-stat-source">当前可浏览 {meta.browsableRecords} 条招聘记录</span>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
