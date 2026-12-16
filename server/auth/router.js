// S54 账号路由：登录注册、个人档案、简历版本、个人投递、仪表盘与 demo/reset 禁用。
// 纪律：
// 1. 所有个人数据路由先过 requireUser；数据归属只取 req.auth.user.id，绝不读前端传的 owner id；
// 2. 认证/私有响应统一 Cache-Control: no-store；
// 3. 复用既有评分/仪表盘引擎与状态机，本文件只做账号维度的取数与组装。
import express from 'express';
import { AuthError, sendAuthError } from './errors.js';
import {
  clearSessionCookie,
  resolveClientIp,
  serializeSessionCookie,
} from './security.js';
import { createBlankCandidate } from './userStore.js';
import { createResumeStore, decodePdfBase64, RESUME_MAX_BYTES } from './resumeStore.js';
import { createUserApplicationStore } from './applicationStore.js';
import { normalizeFileName, normalizeResumeName } from './validation.js';
import {
  CandidateStoreError,
  isCandidateEdited,
  normalizeCandidatePatch,
} from '../candidate/profileRules.js';
import { ApplicationStoreError } from '../applications/store.js';
import { IllegalStatusTransitionError } from '../applications/statusMachine.js';

const APPLICATION_ERROR_STATUS = {
  duplicate_active_application: 409,
  unknown_job: 400,
  unknown_status: 400,
  invalid_request_body: 400,
  application_not_found: 404,
};

function wrap(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function resumeMeta(detail) {
  const { parsed, edited, ...meta } = detail;
  return meta;
}

function jobSnapshotFromHit(hit) {
  return {
    title: typeof hit.title === 'string' ? hit.title : null,
    company: typeof hit.company === 'string' ? hit.company : null,
    city: typeof hit.city === 'string' ? hit.city : null,
    applyUrl: typeof hit.origin?.applyUrl === 'string' ? hit.origin.applyUrl : null,
    source:
      hit.origin?.kind === 'remote'
        ? String(hit.origin?.sourceLabel ?? '真实岗位目录')
        : String(hit.source?.label ?? '岗位目录'),
  };
}

/**
 * @param {object} opts
 * @param {object} opts.auth createAuthRuntime 返回值
 * @param {Array} opts.jobsSeed 仅作为无 jobCatalog 时的岗位兜底，生产恒为空数组
 * @param {object} opts.jobCatalog
 * @param {Function} opts.getMatch
 * @param {Function} opts.parseJobProfile
 * @param {Function} opts.parseResumeFromJson
 * @param {Function} opts.buildOverview
 */
export function createAccountRouter({
  auth,
  jobsSeed,
  jobCatalog,
  getMatch,
  parseJobProfile,
  parseResumeFromJson,
  buildOverview,
}) {
  const router = express.Router();
  const { service, requireUser } = auth;
  const resumes = createResumeStore({ db: auth.db, isoNow: () => new Date().toISOString() });
  const applications = createUserApplicationStore({ db: auth.db, isoNow: () => new Date().toISOString() });

  // 认证与私有数据一律禁止缓存；Set-Cookie 每次响应都由路由显式设置
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  /**
   * S62 仪表盘岗位口径：只取当前账号真实投递过的岗位（去重），逐个经 jobCatalog.findJob 取快照；
   * 不遍历万级目录，也不使用任何本地种子。岗位已下架时跳过，标题回落到投递记录里的快照。
   */
  async function resolveApplicationJobs(applicationItems) {
    const seen = new Set();
    const jobs = [];
    for (const item of applicationItems) {
      if (seen.has(item.jobId)) continue;
      seen.add(item.jobId);
      const job = jobCatalog
        ? await jobCatalog.findJob(item.jobId)
        : jobsSeed.find((seed) => seed.id === item.jobId);
      if (job) jobs.push(job);
    }
    return jobs;
  }

  function setSessionCookie(res, token) {
    res.setHeader(
      'Set-Cookie',
      serializeSessionCookie(token, {
        secure: auth.cookieSecure,
        maxAgeMs: auth.sessionTtlMs,
      }),
    );
  }

  function clearCookie(res) {
    res.setHeader('Set-Cookie', clearSessionCookie({ secure: auth.cookieSecure }));
  }

  // ---- 认证 ----
  router.post(
    '/auth/register',
    express.json({ limit: '16kb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const result = await service.register({
        username: body.username,
        password: body.password,
        nickname: body.nickname,
        // 默认只信 socket；仅显式开启 EVIDPATH_TRUST_PROXY_LOOPBACK 且同机反代时取 XFF 真实 IP
        ip: resolveClientIp(req, { trustProxyLoopback: auth.config.trustProxyLoopback }),
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(res, result.token);
      return res.status(201).json({ authenticated: true, user: result.user });
    }),
  );

  router.post(
    '/auth/login',
    express.json({ limit: '16kb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const result = await service.login({
        username: body.username,
        password: body.password,
        ip: resolveClientIp(req, { trustProxyLoopback: auth.config.trustProxyLoopback }),
        userAgent: req.headers['user-agent'],
      });
      setSessionCookie(res, result.token);
      return res.json({ authenticated: true, user: result.user });
    }),
  );

  router.post('/auth/logout', (req, res) => {
    service.logout(req.auth?.token ?? null);
    clearCookie(res);
    return res.json({ authenticated: false });
  });

  router.get('/auth/me', (req, res) => {
    if (!req.auth?.user) {
      return res.json({ authenticated: false, user: null });
    }
    return res.json({ authenticated: true, user: req.auth.user });
  });

  // ---- 求职档案：服务端为跨设备事实源，id 由账号绑定 ----
  router.get('/candidate', requireUser, (req, res) => {
    const blank = createBlankCandidate(req.auth.user.id);
    const stored = service.users.readProfile(req.auth.user.id);
    const item = stored.candidate ?? blank;
    return res.json({
      source: 'user_store',
      edited: isCandidateEdited(blank, item),
      item,
    });
  });

  router.put(
    '/candidate',
    requireUser,
    express.json({ limit: '256kb' }),
    wrap(async (req, res) => {
      const blank = createBlankCandidate(req.auth.user.id);
      const next = normalizeCandidatePatch(blank, req.body ?? {});
      const stored = service.users.writeProfile(req.auth.user.id, next);
      return res.json({
        source: 'user_store',
        edited: isCandidateEdited(blank, stored.candidate),
        item: stored.candidate,
      });
    }),
  );

  router.post('/candidate/reset', requireUser, (req, res) => {
    const blank = createBlankCandidate(req.auth.user.id);
    service.users.writeProfile(req.auth.user.id, blank);
    return res.json({ reset: true, edited: false, item: blank });
  });

  // ---- 简历版本：原 PDF BLOB + 解析结果 + 编辑稿 ----
  router.get('/account/resumes', requireUser, (req, res) => {
    const items = resumes.listVersions(req.auth.user.id);
    return res.json({ source: 'user_store', count: items.length, items });
  });

  router.post(
    '/account/resumes',
    requireUser,
    express.json({ limit: '8mb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const buffer = decodePdfBase64(body.base64);
      if (buffer.length > RESUME_MAX_BYTES) {
        throw new AuthError('resume_too_large', '简历 PDF 超过 5MB 上限', 413);
      }
      const detail = resumes.createVersion({
        userId: req.auth.user.id,
        name: normalizeResumeName(body.name),
        originalFilename: normalizeFileName(body.originalFilename),
        mimeType: 'application/pdf',
        buffer,
        parsed: body.parsed,
        edited: body.edited,
        isDefault: body.isDefault === true,
      });
      return res.status(201).json({ source: 'user_store', item: resumeMeta(detail) });
    }),
  );

  router.get('/account/resumes/:id', requireUser, (req, res) => {
    return res.json({
      source: 'user_store',
      item: resumes.getVersion(req.auth.user.id, req.params.id),
    });
  });

  router.get('/account/resumes/:id/original', requireUser, (req, res) => {
    const file = resumes.getOriginal(req.auth.user.id, req.params.id);
    const ascii = file.filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    res.setHeader('Content-Type', file.mimeType || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    );
    res.setHeader('Content-Length', String(file.buffer.length));
    return res.send(file.buffer);
  });

  router.patch(
    '/account/resumes/:id',
    requireUser,
    express.json({ limit: '16kb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      if (body.name === undefined) {
        throw new AuthError('invalid_request_body', '缺少要修改的字段 name');
      }
      const name = normalizeResumeName(body.name);
      const detail = resumes.rename(req.auth.user.id, req.params.id, name);
      return res.json({ source: 'user_store', item: resumeMeta(detail) });
    }),
  );

  router.post('/account/resumes/:id/default', requireUser, (req, res) => {
    const detail = resumes.makeDefault(req.auth.user.id, req.params.id);
    return res.json({ source: 'user_store', item: resumeMeta(detail) });
  });

  // ---- 个人投递：按用户隔离 + 岗位快照 + 默认简历版本快照 ----
  router.get('/applications', requireUser, (req, res) => {
    const items = applications.listApplications(req.auth.user.id);
    return res.json({ source: 'user_store', count: items.length, items });
  });

  router.post(
    '/applications',
    requireUser,
    express.json({ limit: '32kb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const jobId = body.jobId;
      if (typeof jobId !== 'string' || jobId.length === 0) {
        throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 jobId');
      }
      const hit = jobCatalog ? await jobCatalog.findJob(jobId) : jobsSeed.find((job) => job.id === jobId);
      if (!hit) {
        throw new ApplicationStoreError('unknown_job', `未知岗位 jobId：${jobId}`);
      }
      const defaultResume = resumes.getDefault(req.auth.user.id);
      const item = applications.createApplication({
        userId: req.auth.user.id,
        jobId,
        jobSnapshot: jobSnapshotFromHit(hit),
        note: body.note,
        resumeVersion: defaultResume ? { id: defaultResume.id, name: defaultResume.name } : null,
      });
      return res.status(201).json({ source: 'user_store', item });
    }),
  );

  router.patch(
    '/applications/:id',
    requireUser,
    express.json({ limit: '32kb' }),
    wrap(async (req, res) => {
      const body = req.body ?? {};
      const item = applications.patchApplication(req.auth.user.id, req.params.id, {
        status: body.status,
        note: body.note,
      });
      return res.json({ source: 'user_store', item });
    }),
  );

  router.delete('/applications/:id', requireUser, (req, res) => {
    const removed = applications.removeApplication(req.auth.user.id, req.params.id);
    return res.json({ source: 'user_store', item: { id: removed.id } });
  });

  // ---- 求职全景仪表盘：只读聚合当前账号的档案与投递 ----
  router.get(
    '/dashboard/overview',
    requireUser,
    wrap(async (req, res) => {
      const userId = req.auth.user.id;
      const stored = service.users.readProfile(userId);
      const candidate = stored.candidate ?? createBlankCandidate(userId);
      const applicationItems = applications.listApplications(userId);
      // 岗位集合与游客模式同口径：只来自当前账号投递过的岗位，去重后逐个取目录快照
      const jobs = await resolveApplicationJobs(applicationItems);
      const profileIncomplete =
        typeof candidate.name !== 'string' || candidate.name.trim().length === 0;

      const matchResults = {};
      const degradedJobIds = [];
      const degradeReasons = new Set();
      if (!profileIncomplete) {
        let parsedResume;
        try {
          parsedResume = parseResumeFromJson(candidate);
        } catch (err) {
          console.error('[account dashboard] parsed resume failed:', err?.name ?? 'error');
          parsedResume = null;
        }
        if (parsedResume) {
          for (const job of jobs) {
            try {
              const parsedJob = parseJobProfile(job);
              const match = await getMatch({ job, candidate, parsedJob, parsedResume });
              matchResults[job.id] = match.result;
              if (match.degraded) {
                degradedJobIds.push(job.id);
                if (match.degradeReason) degradeReasons.add(match.degradeReason);
              }
            } catch (err) {
              console.error('[account dashboard] match failed:', job.id, err?.name ?? 'error');
              degradedJobIds.push(job.id);
              degradeReasons.add('dashboard_match_failed');
            }
          }
        } else {
          degradeReasons.add('profile_parse_failed');
        }
      }

      const overview = buildOverview({
        applications: applicationItems,
        jobs,
        matchResults,
        degradedJobIds,
      });
      const titleById = new Map(applicationItems.map((item) => [item.jobId, item.job?.title ?? null]));
      overview.todos = overview.todos.map((todo) => ({
        ...todo,
        title: todo.title ?? titleById.get(todo.jobId) ?? null,
      }));

      res.json({
        source: 'user_store',
        engineVersion: overview.engineVersion,
        degraded: overview.overallDegraded || profileIncomplete,
        degradeReason: profileIncomplete ? 'profile_incomplete' : ([...degradeReasons][0] ?? null),
        item: overview,
      });
    }),
  );

  // ---- ECS 模式禁止清空共享数据：demo/reset 固定 403 ----
  router.post('/demo/reset', (_req, res) => {
    res.status(403).json({
      error: {
        code: 'demo_reset_disabled',
        message: '账号模式下不提供数据重置，避免清空共享数据',
      },
    });
  });

  // 错误信封：认证/投递/档案/简历错误统一 {error:{code,message}}
  router.use((err, _req, res, next) => {
    if (sendAuthError(res, err)) return;
    if (err instanceof CandidateStoreError) {
      const status = err.code === 'candidate_id_locked' ? 403 : 400;
      return res.status(status).json({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof IllegalStatusTransitionError) {
      return res.status(409).json({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof ApplicationStoreError) {
      const status = APPLICATION_ERROR_STATUS[err.code] ?? 400;
      return res.status(status).json({ error: { code: err.code, message: err.message } });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'payload_too_large', message: '请求体超过大小上限' } });
    }
    return next(err);
  });

  return router;
}
