/**
 * S58 CSV 导出：内容与页面矩阵同源（buildCompareCsv 纯函数产物），
 * 不再依赖 /api/compare/csv，因此无档案时也能导出完整的基础字段矩阵。
 */
import { useState } from 'react';

interface CsvExportButtonProps {
  /** 由 buildCompareCsv 生成的完整 CSV 文本（已含 UTF-8 BOM） */
  csv: string;
  fileName?: string;
}

type DownloadState = 'idle' | 'error';

export function CsvExportButton({ csv, fileName = 'job-comparison.csv' }: CsvExportButtonProps) {
  const [state, setState] = useState<DownloadState>('idle');
  const [message, setMessage] = useState<string | null>(null);

  function handleDownload() {
    try {
      // buildCompareCsv 已带 UTF-8 BOM，Blob 原样落地即可保证 Excel 中文不乱码
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setState('idle');
      setMessage(null);
    } catch (err: unknown) {
      setState('error');
      setMessage(err instanceof Error ? err.message : 'CSV 导出失败');
    }
  }

  return (
    <div className="compare-export">
      <button
        type="button"
        className="cluster-btn cluster-btn-secondary"
        disabled={csv.length === 0}
        onClick={handleDownload}
      >
        导出 CSV（Excel 兼容，含 UTF-8 BOM）
      </button>
      {state === 'error' && (
        <p className="cluster-agent-error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
