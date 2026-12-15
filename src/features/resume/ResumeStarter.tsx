// S60 简历新手闭环：无简历时的双入口（我有简历 / 我没有简历），互斥展开、默认收起。
// 纪律：
// 1. 上传仍走 ResumeParser 既有输入与解析链路，这里只回调触发文件选择，不自己发请求、不碰 storage；
// 2. 模板与工具全部来自 src/data/resumeTemplates 纯数据，缩略图只用 CSS 盒模型，不引入任何图片文件；
// 3. 外链只在本组件打开，统一 target=_blank + rel=noopener noreferrer。
import { useState } from 'react';
import { browserProfileStore } from '@/features/profile/profileStore';
import {
  RESUME_TEMPLATES,
  RESUME_TOOLS,
  filterResumeTemplates,
} from '@/data/resumeTemplates';
import type { ResumeTemplate } from '@/data/resumeTemplates';

type StarterBranch = 'closed' | 'have' | 'make';

interface Props {
  /** 触发 ResumeParser 的文件选择输入（沿用既有上传与解析链路） */
  onPickResume: () => void;
  disabled?: boolean;
}

/** 模板缩略预览：纯 CSS 骨架，方向差异只靠 data-variant 切换类名 */
function TemplateThumb({ template }: { template: ResumeTemplate }) {
  return (
    <span className="resume-template-thumb" data-variant={template.direction} aria-hidden="true">
      <span className="resume-template-thumb-head" />
      <span className="resume-template-thumb-line" />
      <span className="resume-template-thumb-line resume-template-thumb-line-short" />
      <span className="resume-template-thumb-block" />
    </span>
  );
}

export function ResumeStarter({ onPickResume, disabled = false }: Props) {
  const [branch, setBranch] = useState<StarterBranch>('closed');
  // 目标方向只用于给模板排序提示：读一次本地档案，不订阅、不写回
  const [profileDirection] = useState(() => {
    const profile = browserProfileStore.init(() => new Date().toISOString()).getProfile();
    return profile?.targetDirections?.[0] ?? '';
  });

  const matched = profileDirection ? filterResumeTemplates(profileDirection) : [];
  const suggested =
    matched.length > 0 && matched.length < RESUME_TEMPLATES.length ? matched[0] : null;

  /** 两个分支互斥：点开一个自动收起另一个，再点自己收起 */
  function toggle(next: Exclude<StarterBranch, 'closed'>) {
    setBranch((current) => (current === next ? 'closed' : next));
  }

  return (
    <section className="resume-starter" aria-labelledby="resume-starter-title">
      <div className="resume-starter-head">
        <h3 id="resume-starter-title">还没有可解析的简历？</h3>
        <p>有 PDF 直接解析；没有就按三步做一份能解析的，再回来上传。</p>
      </div>

      <div className="resume-starter-choices">
        <button
          type="button"
          aria-expanded={branch === 'have'}
          className={`resume-starter-choice${branch === 'have' ? ' resume-starter-choice-active' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggle('have')}
        >
          <span className="resume-starter-choice-title">我有简历</span>
          <span className="resume-starter-choice-desc">上传 PDF，解析成可逐字段校正的档案</span>
        </button>
        <button
          type="button"
          aria-expanded={branch === 'make'}
          className={`resume-starter-choice${branch === 'make' ? ' resume-starter-choice-active' : ''}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggle('make')}
        >
          <span className="resume-starter-choice-title">我没有简历</span>
          <span className="resume-starter-choice-desc">选模板 → 在线制作 → 导出 PDF 回来上传</span>
        </button>
      </div>

      {branch === 'have' && (
        <div className="resume-starter-panel">
          <ul className="resume-starter-facts">
            <li>
              <strong>格式</strong>PDF，且能选中文字；扫描件、图片版读不出内容
            </li>
            <li>
              <strong>大小</strong>不超过 5MB，超了先压缩再传
            </li>
            <li>
              <strong>解析位置</strong>上传到本站服务端提取文字，不发送给任何第三方；解析结果只留在当前浏览器与本次会话
            </li>
          </ul>
          <div className="resume-starter-actions">
            <button
              type="button"
              className="resume-upload-btn"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onPickResume}
            >
              选择 PDF 文件
            </button>
            <button type="button" className="filter-reset" onClick={() => setBranch('make')}>
              没有 PDF，先做一份
            </button>
          </div>
        </div>
      )}

      {branch === 'make' && (
        <div className="resume-starter-panel">
          <ol className="resume-starter-steps">
            <li>
              <span className="resume-starter-step-index" aria-hidden="true">1</span>
              选模板：按目标方向挑一份模块齐全的单页模板
            </li>
            <li>
              <span className="resume-starter-step-index" aria-hidden="true">2</span>
              在线制作：用下方工具逐块填教育、实习、项目与技能
            </li>
            <li>
              <span className="resume-starter-step-index" aria-hidden="true">3</span>
              导出 PDF：回到这里上传，解析后即可逐字段校正
            </li>
          </ol>

          <h4 className="resume-starter-subtitle">模板推荐</h4>
          {suggested && (
            <p className="resume-starter-hint">
              你档案里的方向是「{profileDirection}」，可先照「{suggested.name}」的模块顺序写。
            </p>
          )}
          <ul className="resume-template-grid">
            {RESUME_TEMPLATES.map((template) => (
              <li className="resume-template-card" key={template.id}>
                <TemplateThumb template={template} />
                <div className="resume-template-body">
                  <div className="resume-template-title-row">
                    <h5>{template.name}</h5>
                    <span className="resume-template-direction">{template.directionLabel}</span>
                    {suggested?.id === template.id && (
                      <span className="resume-template-fit">贴合你的方向</span>
                    )}
                  </div>
                  <p className="resume-template-audience">{template.audience}</p>
                  <p className="resume-template-modules">
                    {template.modules.map((module) => (
                      <span className="resume-template-module" key={module}>
                        {module}
                      </span>
                    ))}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <h4 className="resume-starter-subtitle">新手制作工具</h4>
          <ul className="resume-tool-grid">
            {RESUME_TOOLS.map((tool) => (
              <li key={tool.id}>
                <a
                  className="resume-tool-card"
                  href={tool.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span className="resume-tool-name">{tool.name}</span>
                  <span className="resume-tool-note">{tool.note}</span>
                  <span className="resume-tool-go">打开官网 ↗</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="resume-starter-note">
            第三方工具，请自行评估隐私与收费；本站只提供入口，不上传你的简历。
          </p>

          <div className="resume-starter-actions">
            <button
              type="button"
              className="resume-upload-btn"
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onPickResume}
            >
              已导出 PDF，去上传
            </button>
            <button type="button" className="filter-reset" onClick={() => setBranch('have')}>
              我有现成 PDF
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
