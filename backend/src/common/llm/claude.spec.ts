const create = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ beta: { messages: { create } } })),
}));

import { callClaude, extractJsonObject } from './claude';

describe('callClaude', () => {
  beforeEach(() => create.mockReset());

  it('pause_turn이면 이어서 보내고 텍스트와 검색 결과를 모은다', async () => {
    create
      .mockResolvedValueOnce({
        stop_reason: 'pause_turn',
        content: [
          { type: 'text', text: 'ARTICLE_START\nTITLE: A' },
          {
            type: 'web_search_tool_result',
            content: [{ type: 'web_search_result', title: 'A', url: 'https://a.example' }],
          },
        ],
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [
          { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error' } },
          { type: 'text', text: '\nARTICLE_END' },
        ],
      });

    const result = await callClaude('prompt', { webSearchMaxUses: 5 });

    expect(result).toEqual({
      text: 'ARTICLE_START\nTITLE: A\nARTICLE_END',
      sources: [{ title: 'A', url: 'https://a.example' }],
    });
    expect(create).toHaveBeenCalledTimes(2);
    const [first] = create.mock.calls[0] as [{ tools: unknown[]; fallbacks: string }];
    expect(first.tools).toEqual([{ type: 'web_search_20260209', name: 'web_search', max_uses: 5 }]);
    expect(first.fallbacks).toBe('default');
  });

  it('refusal과 max_tokens는 오류로 처리한다', async () => {
    create.mockResolvedValueOnce({
      stop_reason: 'refusal',
      stop_details: { category: 'cyber' },
      content: [],
    });
    await expect(callClaude('prompt')).rejects.toThrow('Claude 응답 거부: cyber');

    create.mockResolvedValueOnce({
      stop_reason: 'max_tokens',
      content: [{ type: 'text', text: 'x' }],
    });
    await expect(callClaude('prompt')).rejects.toThrow('max_tokens');
  });

  it('응답 앞뒤 문장과 코드 펜스를 빼고 JSON 객체만 남긴다', () => {
    expect(extractJsonObject('검색해 보겠습니다.\n```json\n{"a": {"b": 1}}\n```')).toBe(
      '{"a": {"b": 1}}',
    );
  });
});
