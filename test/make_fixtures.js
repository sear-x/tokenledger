// Writes small fake Claude Code logs to test/fixtures/projects/ (run by test/check.js).
// Same structure as the real logs; all text is made up.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, 'fixtures', 'projects');
fs.rmSync(path.join(__dirname, 'fixtures'), { recursive: true, force: true });

const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002';
const usage = (input, output, w5m, w1h, read) => ({
  input_tokens: input, output_tokens: output, cache_creation_input_tokens: w5m + w1h, cache_read_input_tokens: read,
  cache_creation: { ephemeral_5m_input_tokens: w5m, ephemeral_1h_input_tokens: w1h }, service_tier: 'standard', speed: 'standard',
});
const asst = (sid, cwd, ts, id, req, model, u, extra = {}) => ({
  type: 'assistant', sessionId: sid, cwd, timestamp: ts, requestId: req, isSidechain: false, uuid: 'u-' + id + Math.random().toString(16).slice(2, 6),
  message: { id, model, role: 'assistant', content: [{ type: 'text', text: 'FAKE REPLY TEXT' }], usage: u }, ...extra,
});
const user = (sid, cwd, ts, content, extra = {}) => ({ type: 'user', sessionId: sid, cwd, timestamp: ts, isSidechain: false, message: { role: 'user', content }, ...extra });

const cwdA = 'C:\\work\\alpha', cwdB = 'C:\\work\\beta';
const r1u = usage(10, 1000, 2000, 0, 50000);
const files = {
  ['C--work-alpha/' + A + '.jsonl']: [
    { type: 'custom-title', customTitle: 'Old alpha name', sessionId: A },
    user(A, cwdA, '2026-11-10T08:59:00Z', 'FAKE PROMPT ONE' + String.fromCharCode(0x2028) + 'continues after a raw line-separator character'),
    // r1: one reply written as three block lines with the same usage
    asst(A, cwdA, '2026-11-10T09:00:00Z', 'msg_r1', 'req_r1', 'claude-opus-5-5', r1u),
    asst(A, cwdA, '2026-11-10T09:00:01Z', 'msg_r1', 'req_r1', 'claude-opus-5-5', r1u),
    asst(A, cwdA, '2026-11-10T09:00:02Z', 'msg_r1', 'req_r1', 'claude-opus-5-5', r1u),
    user(A, cwdA, '2026-11-10T09:00:03Z', [{ type: 'tool_result', tool_use_id: 't1', content: 'FAKE TOOL OUTPUT' }], { toolUseResult: {} }),
    user(A, cwdA, '2026-11-10T09:00:04Z', 'FAKE META', { isMeta: true }),
    user(A, cwdA, '2026-11-10T09:00:05Z', '<local-command-stdout>FAKE</local-command-stdout>'),
    'this line is {not valid json',
    asst(A, cwdA, '2026-11-10T09:05:00Z', 'msg_r2', 'req_r2', 'claude-opus-5-5', usage(5, 200, 0, 1000, 0)),
    asst(A, cwdA, '2026-11-10T09:06:00Z', 'msg_syn', 'req_syn', '<synthetic>', usage(0, 0, 0, 0, 0)),
    user(A, cwdA, '2026-11-10T09:07:00Z', [{ type: 'text', text: 'FAKE PROMPT TWO' }]),
    { type: 'custom-title', customTitle: 'Alpha work', sessionId: A },
    { type: 'cost-state', sessionId: A, totalCostUSD: 0.05, modelUsage: {} },
    { type: 'cost-state', sessionId: A, totalCostUSD: 0.058, modelUsage: {} },
    { type: 'some-future-type', sessionId: A, whatever: 1 },
  ],
  ['C--work-alpha/' + A + '/subagents/agent-x1.jsonl']: [
    user(A, cwdA, '2026-11-10T09:02:00Z', 'FAKE SUBAGENT PROMPT', { isSidechain: true, agentId: 'x1' }),
    asst(A, cwdA, '2026-11-10T09:03:00Z', 'msg_r3', 'req_r3', 'claude-sonnet-5-5', usage(100, 500, 0, 0, 10000), { isSidechain: true, agentId: 'x1' }),
  ],
  ['C--work-beta/' + B + '.jsonl']: [
    { type: 'derived-from', v: 1, sessionId: B, sessions: [{ type: 'fork', id: A, via: 'test' }] },
    // copied history from session A: one copy with zeroed usage, one full, both later
    asst(B, cwdB, '2026-11-12T13:58:00Z', 'msg_r1', 'req_r1', 'claude-opus-5-5', usage(0, 0, 0, 0, 0)),
    asst(B, cwdB, '2026-11-12T13:59:00Z', 'msg_r1', 'req_r1', 'claude-opus-5-5', r1u),
    user(B, cwdB, '2026-11-12T13:59:30Z', 'FAKE PROMPT THREE'),
    asst(B, cwdB, '2026-11-12T14:00:00Z', 'msg_r4', 'req_r4', 'claude-haiku-5-5', usage(1000, 1000, 0, 0, 0)),
    asst(B, cwdB, '2026-11-12T14:10:00Z', 'msg_r5', 'req_r5', 'claude-haiku-5-5', usage(1000, 2000, 0, 0, 150000)),
    asst(B, cwdB, '2026-12-01T20:00:00Z', 'msg_r6', 'req_r6', 'claude-fable-5-2', usage(3, 100, 300, 100, 1000)),
    asst(B, cwdB, '2026-12-01T20:05:00Z', 'msg_r7', 'req_r7', 'claude-future-9', usage(10, 10, 0, 0, 0)),
    { type: 'ai-title', aiTitle: 'Beta tidy', sessionId: B },
  ],
};
for (const [rel, lines] of Object.entries(files)) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, lines.map(l => typeof l === 'string' ? l : JSON.stringify(l)).join('\n') + '\n');
}
console.log('fixtures written to', root);
