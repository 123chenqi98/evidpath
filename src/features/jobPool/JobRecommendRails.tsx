/**
 * S57 首屏通用推荐区：四组横向卡片轨道（最新上线 / 本科可投 / 热门城市 / 实习专区）。
 * 纯展示组件，数据来自 jobRecommend.buildGeneralRecommendations；
 * 无数据的整组不渲染。点击卡片由父组件打开既有 JobDrawer。
 */
import type { RecommendationModel, RecommendCardModel } from './jobRecommend';

interface JobRecommendRailsProps {
  model: RecommendationModel;
  onSelect: (jobId: string) => void;
}

function RecommendCard({ card, onSelect }: { card: RecommendCardModel; onSelect: (id: string) => void }) {
  return (
    <button type="button" className="s57-rec-card" onClick={() => onSelect(card.id)}>
      <span className="s57-rec-company" title={card.company}>
        {card.company}
      </span>
      <span className="s57-rec-title" title={`${card.headline}${card.titleCount > 1 ? ` 等 ${card.titleCount} 项` : ''}`}>
        {card.headline}
        {card.titleCount > 1 && <em className="s57-rec-more">等 {card.titleCount} 项</em>}
      </span>
      <span className="s57-rec-meta">
        <span className="s57-rec-city">{card.city}</span>
        <span className="s57-rec-dot" aria-hidden="true">·</span>
        <span>{card.education}</span>
      </span>
      <span className="s57-rec-deadline">截止：{card.deadline}</span>
    </button>
  );
}

function Rail({
  title,
  cards,
  onSelect,
}: {
  title: string;
  cards: RecommendCardModel[];
  onSelect: (id: string) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <section className="s57-rec-group" aria-label={title}>
      <h3 className="s57-rec-group-title">{title}</h3>
      <div className="s57-rec-lane">
        {cards.map((card) => (
          <RecommendCard key={card.id} card={card} onSelect={onSelect} />
        ))}
      </div>
    </section>
  );
}

export function JobRecommendRails({ model, onSelect }: JobRecommendRailsProps) {
  const hasAny =
    model.latest.length > 0 ||
    model.bachelor.length > 0 ||
    model.internship.length > 0 ||
    model.hotCityLanes.length > 0;
  if (!hasAny) return null;

  return (
    <section className="s57-rec-section" aria-label="通用推荐">
      <header className="s57-rec-head">
        <h2 className="s57-rec-heading">通用推荐</h2>
        <p className="s57-rec-sub">基于当前可浏览岗位的客观口径生成，不按你的档案方向过滤</p>
      </header>
      <Rail title="最新上线" cards={model.latest} onSelect={onSelect} />
      <Rail title="本科可投" cards={model.bachelor} onSelect={onSelect} />
      {model.hotCityLanes.map((lane) => (
        <Rail key={lane.city} title={`热门城市 · ${lane.city}`} cards={lane.cards} onSelect={onSelect} />
      ))}
      <Rail title="实习专区" cards={model.internship} onSelect={onSelect} />
    </section>
  );
}
