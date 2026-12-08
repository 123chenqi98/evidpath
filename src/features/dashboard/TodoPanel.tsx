import type { DashboardTodo } from '@/types';

interface TodoPanelProps {
  todos: DashboardTodo[];
  /** S10 空状态 CTA：跳转到投递看板执行真实操作，未传时不渲染按钮 */
  onGoApplications?: () => void;
}

export function TodoPanel({ todos, onGoApplications }: TodoPanelProps) {
  return (
    <section className="dashboard-panel" aria-labelledby="dashboard-todo-title">
      <div className="dashboard-panel-head">
        <div>
          <h3 id="dashboard-todo-title" className="dashboard-panel-title">
            待办清单
          </h3>
          <p className="dashboard-panel-source">
            数据来源：投递看板非终态记录 + 状态机 nextStatuses（合法下一步，只读不可在此变更状态）
          </p>
        </div>
      </div>

      {todos.length === 0 ? (
        <div className="dashboard-empty" role="status">
          <p className="dashboard-empty-text">暂无待推进的非终态投递记录，所有投递均已进入终态。</p>
          {onGoApplications && (
            <button type="button" className="filter-reset dashboard-empty-cta" onClick={onGoApplications}>
              前往投递看板
            </button>
          )}
        </div>
      ) : (
        <div className="dashboard-table-wrap">
          <table className="compare-table dashboard-table">
            <thead>
              <tr>
                <th scope="col" className="compare-table-index">
                  记录 ID
                </th>
                <th scope="col">岗位</th>
                <th scope="col">当前态</th>
                <th scope="col">合法下一步</th>
                <th scope="col">备注</th>
              </tr>
            </thead>
            <tbody>
              {todos.map((todo) => (
                <tr key={todo.applicationId}>
                  <th scope="row" className="dashboard-cell-token">
                    {todo.applicationId}
                  </th>
                  <td>
                    <span className="dashboard-todo-title">{todo.title ?? todo.jobId}</span>
                    <span className="compare-table-sub dashboard-cell-token">{todo.jobId}</span>
                  </td>
                  <td>
                    <span className="verdict-pill verdict-partial">{todo.status}</span>
                  </td>
                  <td className="dashboard-cell-next">
                    {todo.nextStatuses.length === 0 ? (
                      <span className="compare-cell-empty">无</span>
                    ) : (
                      todo.nextStatuses.map((next) => (
                        <span key={next} className="dashboard-next-tag">
                          {next}
                        </span>
                      ))
                    )}
                  </td>
                  <td className="dashboard-cell-note">{todo.note || <span className="compare-cell-empty">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="dashboard-footnote">本面板只读：状态推进、备注编辑与建单请前往「投递看板」操作，仪表盘不做任何写入。</p>
    </section>
  );
}

export default TodoPanel;
