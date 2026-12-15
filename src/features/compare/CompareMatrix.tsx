/**
 * S58 对比矩阵渲染：数据全部来自 buildCompareMatrixModel 纯函数投影，
 * 组件只负责表格结构与链接渲染，不再内联任何打分或字段推导逻辑。
 */
import type { CompareMatrixModel } from './compareMatrixModel';
import { formatJobTitleSummary } from '@/components/jobPicker/jobPickerModel';

interface CompareMatrixProps {
  model: CompareMatrixModel;
  /** 匹配分是否在途：用于顶部状态说明，不影响基础字段展示 */
  loading: boolean;
}

export function CompareMatrix({ model, loading }: CompareMatrixProps) {
  return (
    <div className="compare-matrix-block">
      <h3 className="parsed-subhead">
        对比矩阵（岗位为列、指标为行；窄屏可在表内横向滑动，首列吸附）
      </h3>
      {loading && (
        <p className="compare-matrix-status" role="status">
          正在按已保存档案计算匹配分与硬门槛结论，基础字段已可先行核对…
        </p>
      )}
      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col" className="compare-table-index">
                指标
              </th>
              {model.columns.map((column) => (
                <th key={column.jobId} scope="col" className="compare-table-col-head">
                  <span className="compare-table-job">{column.company}</span>
                  <span className="compare-table-sub">
                    {formatJobTitleSummary(column.titleHeadline, column.titleCount)}
                  </span>
                  <span className="compare-table-sub">
                    {column.city} · <span className="compare-table-jobid">{column.jobId}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.fields.map((field) => (
              <tr key={field.key}>
                <th scope="row">{field.label}</th>
                {field.cells.map((cell, index) => (
                  <td
                    key={model.columns[index]?.jobId ?? `${field.key}-${index}`}
                    className={cell.muted ? 'compare-cell-empty' : undefined}
                  >
                    {cell.href ? (
                      <a
                        className="compare-cell-link"
                        href={cell.href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {cell.text}
                      </a>
                    ) : (
                      cell.text
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
