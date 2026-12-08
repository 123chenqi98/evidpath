import { useState } from 'react';
import { exportComparisonCsv } from '@/lib/api';

interface CsvExportButtonProps {
  jobIds: string[];
}

type DownloadState = 'idle' | 'downloading' | 'error';

export function CsvExportButton({ jobIds }: CsvExportButtonProps) {
  const [state, setState] = useState<DownloadState>('idle');
  const [message, setMessage] = useState<string | null>(null);

  async function handleDownload() {
    setState('downloading');
    setMessage(null);
    try {
      // 后端返回的文本已含 UTF-8 BOM，Blob 原样落地即可保证 Excel 中文不乱码
      const text = await exportComparisonCsv(jobIds);
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'job-comparison.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setState('idle');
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
        disabled={state === 'downloading'}
        onClick={handleDownload}
      >
        {state === 'downloading' ? '正在导出…' : '导出 CSV（Excel 兼容，含 UTF-8 BOM）'}
      </button>
      {state === 'error' && (
        <p className="cluster-agent-error" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
