// S51 助手快捷指令按钮测试：node 环境，只读常量与纯路由，不触网、不碰 DOM/存储。
import { describe, expect, it } from 'vitest';
import { ASSISTANT_COMMAND_EXAMPLES, ASSISTANT_QUICK_COMMANDS } from '../assistantActions';
import { routeIntent } from '../intentRouter';

describe('S51 快捷指令按钮与帮助文本六种能力一致（Q5）', () => {
  it('六个按钮，标签覆盖找岗位/匹配评分/对比/查进度/解析简历/帮助', () => {
    expect(ASSISTANT_QUICK_COMMANDS.map((item) => item.label)).toEqual([
      '找岗位',
      '匹配评分',
      '对比',
      '查进度',
      '解析简历',
      '帮助',
    ]);
  });

  it('每个按钮的命令原文复用 ASSISTANT_COMMAND_EXAMPLES，不散播第二份文案', () => {
    expect(ASSISTANT_COMMAND_EXAMPLES).toHaveLength(6);
    expect(ASSISTANT_QUICK_COMMANDS.map((item) => item.command)).toEqual(ASSISTANT_COMMAND_EXAMPLES);
  });

  it('六个按钮点下去都能落到对应意图且 reason=ok，不出现澄清或兜底', () => {
    const routes = ASSISTANT_QUICK_COMMANDS.map((item) => routeIntent(item.command));
    expect(routes.map((route) => route.intent)).toEqual([
      'find_jobs',
      'match',
      'compare',
      'progress',
      'resume',
      'help',
    ]);
    expect(routes.every((route) => route.reason === 'ok')).toBe(true);
  });
});
