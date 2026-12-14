// S43 账号与数据自主权：顶栏「我的数据」入口 + 本机数据清单 / 导出 / 迁移码 / 清除面板。
// 纪律：
// 1. 不做注册登录；面板分别说明浏览器存储和服务端处理的范围。
// 2. 不新增存储 key、不新增后端路由：清单与导出全部读既有 evidpath: 键；投递记录走 src/lib/api.ts 既有接口。
// 3. 清除只删 evidpath: 前缀键，且要过两道确认（展开确认区 + 系统对话框）才真正执行。
// 4. 导出与迁移码不含任何密钥：助手模型 Key 与未识别键的内容一律不导出。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createApplication, fetchApplications } from '@/lib/api';
import { browserProfileStore } from '@/features/profile/profileStore';
import {
  ACCOUNT_MODE_STATEMENT,
  LOCAL_MODE_STATEMENT,
  buildExportPayload,
  buildInventory,
  buildRestoreWrites,
  exportFileName,
  hasLocalData,
  readLocalData,
  serializeExport,
  toExportApplication,
  type ExportApplications,
  type LocalDataSnapshot,
} from './accountModel';
import { applyKeyWrites, clearEvidpathKeys, createBrowserAccountStorage } from './accountStorage';
import { buildMigrationPayload, decodeMigrationCode, encodeMigrationCode } from './migrationCode';
import { fetchResumeVersions } from '@/features/auth/authClient';
import {
  getAuthSnapshot,
  importGuestProfileToAccount,
  openAuthOverlay,
  pullAccountProfile,
  saveAccountProfile,
  useAuthSnapshot,
} from '@/features/auth/authStore';
import { buildProfilePatch } from '@/features/auth/authModel';
import {
  ImportContextChangedError,
  captureImportContext,
  isImportContextCurrent,
  restoreApplicationsGuarded,
} from './importGuard';

/** 组件层时钟：profileStore 与本目录模型层都不引用 Date，时间戳统一从这里注入 */
const defaultClock = () => new Date().toISOString();

/** 迁移码失败原因 → 用户能看懂的一句话 */
const DECODE_ERROR_TEXT: Record<string, string> = {
  empty: '迁移码为空：请把完整迁移码粘贴到输入框',
  format: '迁移码格式不正确：应以 EVIDPATH1. 开头，且没有被截断',
  checksum: '迁移码校验失败：内容可能被截断或改动，请重新复制完整迁移码',
  payload: '迁移码内容不兼容：版本或字段与本机不一致，请在原浏览器重新生成',
};

interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

export function MyDataPanel() {
  // 存储适配器只在挂载时构造一次；构造期不读 localStorage
  const [storage] = useState(() => createBrowserAccountStorage());
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<LocalDataSnapshot | null>(null);
  const [applications, setApplications] = useState<ExportApplications | null>(null);
  const [loadingApplications, setLoadingApplications] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [migrationCode, setMigrationCode] = useState('');
  const [importDraft, setImportDraft] = useState('');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [resumeCount, setResumeCount] = useState<number | null>(null);
  // S54：账号模式下档案键按用户隔离，投递/简历备份走账号接口
  const auth = useAuthSnapshot();
  const signedIn = auth.enabled && auth.user !== null;

  const refreshSnapshot = useCallback(() => {
    const store = browserProfileStore.init(defaultClock);
    setSnapshot(readLocalData(storage, store.getStorageKey()));
  }, [storage]);

  // 投递记录：账号模式走当前账号；未登录不请求私有接口，明确标注需要登录
  const loadApplications = useCallback(async () => {
    if (auth.enabled && !auth.user) {
      setApplications({ source: 'unavailable', count: 0, items: [] });
      setLoadingApplications(false);
      return;
    }
    setLoadingApplications(true);
    try {
      const body = await fetchApplications();
      const items = body.items.map((item) => toExportApplication(item));
      setApplications({ source: 'server_memory', count: items.length, items });
    } catch {
      setApplications({ source: 'unavailable', count: 0, items: [] });
    } finally {
      setLoadingApplications(false);
    }
  }, [auth.enabled, auth.user]);

  const loadResumeCount = useCallback(async () => {
    if (!signedIn) {
      setResumeCount(null);
      return;
    }
    try {
      setResumeCount((await fetchResumeVersions()).length);
    } catch {
      setResumeCount(null);
    }
  }, [signedIn]);

  useEffect(() => {
    if (!open) return;
    refreshSnapshot();
    void loadApplications();
    void loadResumeCount();
  }, [open, auth.epoch, refreshSnapshot, loadApplications, loadResumeCount]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const applicationSnapshot: ExportApplications = applications ?? {
    source: 'unavailable',
    count: 0,
    items: [],
  };

  const inventory = useMemo(
    () =>
      snapshot
        ? buildInventory(
            snapshot,
            {
              count: applicationSnapshot.count,
              available: applicationSnapshot.source === 'server_memory',
            },
            auth.enabled
              ? {
                  applicationScopeLabel: '账号数据库',
                  applicationDetail: signedIn
                    ? '投递记录保存在你的账号中，换设备登录同一账号可见。'
                    : '登录后可查看账号内的投递记录。',
                }
              : {},
          )
        : [],
    [snapshot, applicationSnapshot.count, applicationSnapshot.source, auth.enabled, signedIn],
  );

  const localHasData = snapshot ? hasLocalData(snapshot) : false;

  function handleExport() {
    if (!snapshot) return;
    const exportedAt = defaultClock();
    const payload = buildExportPayload({
      snapshot,
      applications: applicationSnapshot,
      exportedAt,
      statement: auth.enabled ? ACCOUNT_MODE_STATEMENT : LOCAL_MODE_STATEMENT,
    });
    const fileName = exportFileName(exportedAt);
    try {
      const blob = new Blob([serializeExport(payload)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // 下载触发后回收对象 URL，避免长驻内存
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setNotice({
        kind: 'ok',
        text:
          `已导出 ${fileName}：本机 ${payload.localKeys.length} 个键 + ${payload.applications.count} 条投递快照` +
          (payload.applications.source === 'unavailable' ? '（投递服务本次不可用，文件中已标注）' : ''),
      });
    } catch {
      setNotice({
        kind: 'error',
        text: '导出失败：当前浏览器不支持文件下载，请改用下方迁移码复制备份',
      });
    }
  }

  function handleGenerateCode() {
    if (!snapshot) return;
    try {
      const payload = buildMigrationPayload({
        snapshot,
        applications: applicationSnapshot.items,
        createdAt: defaultClock(),
      });
      setMigrationCode(encodeMigrationCode(payload));
      setNotice({
        kind: 'ok',
        text: '迁移码已生成：只含档案、投递与偏好，不含任何 Key；复制到另一浏览器粘贴导入即可恢复',
      });
    } catch {
      setNotice({ kind: 'error', text: '迁移码生成失败：请刷新页面后重试' });
    }
  }

  async function handleCopyCode() {
    if (!migrationCode) return;
    try {
      await navigator.clipboard.writeText(migrationCode);
      setNotice({ kind: 'ok', text: '迁移码已复制到剪贴板，请妥善保管（含你的档案内容）' });
    } catch {
      setNotice({ kind: 'error', text: '复制失败：请手动全选上方迁移码复制' });
    }
  }

  async function handleImport() {
    const decoded = decodeMigrationCode(importDraft);
    if (!decoded.ok) {
      setNotice({ kind: 'error', text: DECODE_ERROR_TEXT[decoded.reason] ?? '迁移码无法解析' });
      return;
    }
    const payload = decoded.payload;
    if (
      snapshot &&
      hasLocalData(snapshot) &&
      !window.confirm('导入会用迁移码内容覆盖本机现有档案、通知与偏好，确认继续？')
    ) {
      return;
    }

    // 关键：在第一个 await 之前捕获账号身份与 epoch。React 重建组件不会取消已启动的异步函数，
    // 后续 fetch/create 会使用“当前” Cookie；若期间退出/换号，必须立即停止而不是写入新账号。
    const startSnapshot = getAuthSnapshot();
    const importContext = captureImportContext(startSnapshot);
    const startedSignedIn = startSnapshot.user !== null;
    const assertSameAccount = () => {
      if (!isImportContextCurrent(getAuthSnapshot(), importContext)) {
        throw new ImportContextChangedError();
      }
    };

    // 账号模式：服务端档案是跨设备事实源，迁移码必须带档案才能写入账号
    if (startedSignedIn && !payload.profile) {
      setNotice({
        kind: 'error',
        text: '账号模式导入需要包含求职档案：当前迁移码没有档案内容，请先在原设备生成含档案的迁移码',
      });
      return;
    }

    setBusy(true);
    try {
      assertSameAccount();
      if (startedSignedIn && payload.profile) {
        // 服务端归一化后回写当前账号的浏览器缓存，保证本机与服务端一致
        await saveAccountProfile(buildProfilePatch(payload.profile));
        assertSameAccount();
      } else if (payload.profile) {
        // 游客模式：档案走 profileStore 写入，通知既有订阅者立即刷新
        assertSameAccount();
        browserProfileStore.init(defaultClock).saveProfile(payload.profile);
      } else {
        // 迁移码里没有档案时本机档案一并清空：导入以迁移码为准，不做半覆盖
        assertSameAccount();
        browserProfileStore.init(defaultClock).clearProfile();
      }
      // 本机键写入也是导入的一部分：账号已切换时不再落盘
      assertSameAccount();
      applyKeyWrites(storage, buildRestoreWrites(payload));

      // 投递恢复逐条带门禁：fetch 后、每次 create 前后都校验，失配立即抛错停止
      const result = await restoreApplicationsGuarded({
        applications: payload.applications,
        fetchCurrent: async () => fetchApplications(),
        create: (jobId, note) => createApplication(jobId, note),
        isCurrent: () => isImportContextCurrent(getAuthSnapshot(), importContext),
      });
      assertSameAccount();

      refreshSnapshot();
      setMigrationCode('');
      setImportDraft('');
      setNeedsReload(true);
      setNotice({
        kind: 'ok',
        text:
          `导入完成：档案${payload.profile ? '已恢复' : '为空'}，投递恢复 ${result.restored} 条` +
          (result.skipped > 0 ? `，同岗位已存在跳过 ${result.skipped} 条` : '') +
          (result.failed > 0 ? `，服务端拒绝 ${result.failed} 条` : '') +
          '。投递状态由服务端状态机从「待投递」重新开始。',
      });
    } catch (err: unknown) {
      const contextChanged =
        err instanceof ImportContextChangedError ||
        (err instanceof Error && err.name === 'AuthStaleOperationError');
      if (contextChanged) {
        setNotice({
          kind: 'error',
          text: '导入已停止：账号已切换或退出，后续投递未再写入。已写入的服务端数据不会自动回滚，请确认当前账号后重新导入。',
        });
      } else {
        setNotice({
          kind: 'error',
          text: '导入失败：本机存储可能不可写，请检查浏览器隐私模式后重试',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePullServerProfile() {
    setBusy(true);
    try {
      await pullAccountProfile();
      refreshSnapshot();
      setNotice({ kind: 'ok', text: '已从账号刷新求职档案，跨设备修改同步到当前浏览器缓存' });
    } catch (err: unknown) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '从账号刷新档案失败，请稍后重试',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleImportGuestProfile() {
    if (
      !window.confirm(
        '将本机游客档案写入当前账号？这会覆盖账号内已有的求职档案；建议先确认账号档案不需要保留。',
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await importGuestProfileToAccount();
      refreshSnapshot();
      setNotice({ kind: 'ok', text: '已将本机游客档案显式导入当前账号，投递记录不会自动导入' });
    } catch (err: unknown) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : '导入本机档案失败，请稍后重试',
      });
    } finally {
      setBusy(false);
    }
  }

  function handleClear() {
    // 第二道确认：确认区已展开，这里是系统对话框级别的最终确认
    if (!window.confirm('最终确认：删除本机全部 evidpath 数据且不可恢复，是否继续？')) return;
    const removed = clearEvidpathKeys(storage);
    // 通知档案订阅者：简历解析 / 网申助手立刻回到空态，不必等刷新
    browserProfileStore.init(defaultClock).clearProfile();
    refreshSnapshot();
    setConfirmingClear(false);
    setMigrationCode('');
    setNeedsReload(true);
    setNotice({
      kind: 'ok',
      text: `已清除本机 ${removed.length} 个键：档案、通知、引导进度与助手偏好全部归零。刷新页面后各页面回到空态。`,
    });
  }

  const triggerLabel = localHasData ? '我的数据，含本机数据清单与导出清除' : '我的数据';

  return (
    <div className="account-center">
      <button
        type="button"
        className="account-trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        title={triggerLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          className="account-trigger-icon"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M8 1.8 3.4 3.6v4c0 3 1.9 5.2 4.6 6.6 2.7-1.4 4.6-3.6 4.6-6.6v-4L8 1.8Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M6.1 7.9 7.5 9.3l2.6-2.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="account-trigger-label">我的数据</span>
      </button>

      <div
        className={['account-backdrop', open ? 'account-backdrop-open' : ''].join(' ').trim()}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      <section
        className={['account-panel', open ? 'account-panel-open' : ''].join(' ').trim()}
        role="dialog"
        aria-label="我的数据"
        aria-hidden={!open}
      >
        <header className="account-panel-head">
          <div>
            <h2>我的数据</h2>
            <p>本机清单 / 导出 JSON / 迁移码 / 一键清除</p>
          </div>
          <button
            type="button"
            className="account-panel-close"
            aria-label="关闭我的数据"
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </header>

        <div className="account-body">
          <div className="account-mode">
            <p className="account-mode-title">数据如何保存与处理</p>
            <p className="account-mode-text">
              {auth.enabled ? ACCOUNT_MODE_STATEMENT : LOCAL_MODE_STATEMENT}
            </p>
          </div>

          {auth.enabled && (
            <section className="account-section" aria-labelledby="account-auth-title">
              <h3 className="account-section-title" id="account-auth-title">
                账号与在线备份
              </h3>
              {signedIn ? (
                <>
                  <p className="account-section-hint">
                    已登录 <strong>{auth.user?.nickname || auth.user?.username}</strong>（@{auth.user?.username}）。
                    简历版本 {resumeCount === null ? '暂不可读' : `${resumeCount} 个`}
                    {resumeCount !== null && resumeCount > 0 ? '，默认版本会在创建投递时快照关联。' : '。'}
                  </p>
                  <div className="account-actions">
                    <button
                      type="button"
                      className="account-btn account-btn-secondary"
                      disabled={busy}
                      onClick={() => void handlePullServerProfile()}
                    >
                      从账号刷新档案
                    </button>
                    {browserProfileStore.readGuestProfile() !== null && (
                      <button
                        type="button"
                        className="account-btn account-btn-secondary"
                        disabled={busy}
                        onClick={() => void handleImportGuestProfile()}
                      >
                        导入本机游客档案到账号
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p className="account-section-hint">
                    当前未登录：个人投递与简历备份保存在账号中，需登录后使用；本机游客档案仍可导出或生成迁移码。
                  </p>
                  <div className="account-actions">
                    <button
                      type="button"
                      className="account-btn"
                      onClick={() => openAuthOverlay('login')}
                    >
                      登录 / 注册
                    </button>
                  </div>
                </>
              )}
            </section>
          )}

          {notice && (
            <div
              className={['account-notice', `account-notice-${notice.kind}`].join(' ')}
              role={notice.kind === 'error' ? 'alert' : 'status'}
            >
              <span>{notice.text}</span>
              {needsReload && (
                <button
                  type="button"
                  className="account-btn account-btn-secondary"
                  onClick={() => window.location.reload()}
                >
                  刷新页面查看效果
                </button>
              )}
            </div>
          )}

          <section className="account-section" aria-labelledby="account-inventory-title">
            <h3 className="account-section-title" id="account-inventory-title">
              数据清单
            </h3>
            <p className="account-section-hint">
              {auth.enabled
                ? '档案缓存、偏好和通知来自当前浏览器；投递记录来自你的账号，可随 JSON 导出，但清除本机数据不会删除服务端数据。'
                : '档案、偏好和通知来自当前浏览器；投递记录来自演示服务，可随 JSON 导出，但清除本机数据不会删除它们。'}
            </p>
            {!snapshot ? (
              <p className="account-empty">正在读取本机数据…</p>
            ) : (
              <ul className="account-inventory">
                {inventory.map((row) => (
                  <li className="account-inventory-item" key={row.key}>
                    <div className="account-inventory-main">
                      <p className="account-inventory-label">
                        {row.label}
                        <span className="account-inventory-scope">{row.scopeLabel}</span>
                      </p>
                      <p className="account-inventory-detail">{row.detail}</p>
                    </div>
                    <span className="account-inventory-count">
                      {row.count} {row.unit}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {snapshot && !localHasData && (
              <p className="account-empty">
                本机暂无数据：完成简历解析或使用功能后才会写入本机。
              </p>
            )}
          </section>

          <section className="account-section" aria-labelledby="account-export-title">
            <h3 className="account-section-title" id="account-export-title">
              导出数据备份
            </h3>
            <p className="account-section-hint">
              JSON 包含当前浏览器的档案、通知、偏好，以及可读到的演示投递快照；不包含 API 密钥。
            </p>
            <div className="account-actions">
              <button type="button" className="account-btn" disabled={!snapshot} onClick={handleExport}>
                导出 JSON
              </button>
              <span className="account-inline-hint">
                {loadingApplications
                  ? '正在读取投递快照…'
                  : applicationSnapshot.source === 'server_memory'
                    ? `投递快照 ${applicationSnapshot.count} 条`
                    : '投递快照暂不可读'}
              </span>
            </div>
          </section>

          <section className="account-section" aria-labelledby="account-migration-title">
            <h3 className="account-section-title" id="account-migration-title">
              迁移码：换浏览器恢复
            </h3>
            <p className="account-section-hint">
              迁移码只含档案、投递与偏好，不含任何 Key；在另一浏览器的同一位置粘贴导入即可恢复。
            </p>
            <div className="account-actions">
              <button
                type="button"
                className="account-btn account-btn-secondary"
                disabled={!snapshot}
                onClick={handleGenerateCode}
              >
                生成迁移码
              </button>
              <button
                type="button"
                className="account-btn account-btn-secondary"
                disabled={!migrationCode}
                onClick={() => void handleCopyCode()}
              >
                复制迁移码
              </button>
            </div>
            {migrationCode && (
              <textarea
                className="account-code"
                aria-label="已生成的迁移码"
                rows={4}
                readOnly
                spellCheck={false}
                value={migrationCode}
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
            <label className="account-import-label" htmlFor="account-import-code">
              导入迁移码
            </label>
            <textarea
              id="account-import-code"
              className="account-code"
              aria-label="粘贴待导入的迁移码"
              rows={3}
              spellCheck={false}
              placeholder="粘贴 EVIDPATH1. 开头的迁移码"
              value={importDraft}
              onChange={(event) => setImportDraft(event.target.value)}
            />
            <div className="account-actions">
              <button
                type="button"
                className="account-btn"
                disabled={busy || importDraft.trim().length === 0}
                onClick={() => void handleImport()}
              >
                {busy ? '导入中…' : '导入并恢复'}
              </button>
              <button
                type="button"
                className="account-btn account-btn-secondary"
                disabled={importDraft.length === 0}
                onClick={() => setImportDraft('')}
              >
                清空输入
              </button>
            </div>
          </section>

          <section className="account-section" aria-labelledby="account-clear-title">
            <h3 className="account-section-title" id="account-clear-title">
              清除本机数据
            </h3>
            <p className="account-section-hint">
              只删除本机浏览器中以 evidpath: 开头的键；同一浏览器的其它站点数据与投递记录都不受影响。
            </p>
            {!confirmingClear ? (
              <div className="account-actions">
                <button
                  type="button"
                  className="account-btn account-btn-danger"
                  disabled={!localHasData}
                  onClick={() => setConfirmingClear(true)}
                >
                  清除本机全部数据
                </button>
              </div>
            ) : (
              <div className="account-confirm" role="group" aria-label="确认清除本机数据">
                <p className="account-confirm-title">确认清除？此操作不可恢复</p>
                <ul className="account-confirm-list">
                  <li>将删除本机 {snapshot?.presentKeys.length ?? 0} 个键：档案、通知、引导进度、助手偏好</li>
                  <li>不删除投递记录（存于本机演示服务内存）与其它站点数据</li>
                  <li>建议先导出 JSON 或生成迁移码备份</li>
                </ul>
                <div className="account-actions">
                  <button
                    type="button"
                    className="account-btn account-btn-danger"
                    onClick={handleClear}
                  >
                    确认清除（不可恢复）
                  </button>
                  <button
                    type="button"
                    className="account-btn account-btn-secondary"
                    onClick={() => setConfirmingClear(false)}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
