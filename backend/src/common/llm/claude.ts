import Anthropic from '@anthropic-ai/sdk';

export interface ClaudeSource {
  title: string;
  url: string;
}

export interface ClaudeResult {
  text: string;
  /** web_search 결과로 받은 페이지 목록. webSearch를 켠 요청에서만 채워진다. */
  sources: ClaudeSource[];
}

export interface ClaudeOptions {
  /** 서버 측 web_search 도구를 켜고, 한 요청에서 검색할 최대 횟수를 정한다. */
  webSearchMaxUses?: number;
  maxTokens?: number;
}

// 서버 도구 턴이 길어지면 pause_turn으로 끊겨 돌아오므로 이어서 보낼 횟수를 제한한다.
const MAX_CONTINUATIONS = 3;

let client: Anthropic | undefined;

// 첫 호출 때 만든다. ANTHROPIC_API_KEY가 없으면 앱 기동이 아니라 해당 단계가 실패하도록 하기 위해서다.
function getClient(): Anthropic {
  return (client ??= new Anthropic());
}

export async function callClaude(
  prompt: string,
  options: ClaudeOptions = {},
): Promise<ClaudeResult> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: prompt }];
  const texts: string[] = [];
  const sources: ClaudeSource[] = [];

  for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt++) {
    const response = await getClient().beta.messages.create({
      model: process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5',
      max_tokens: options.maxTokens ?? 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      // 20260209(dynamic filtering)는 결과 확인용 code execution에 검색 한도를 써 버려 기사 0건이 나왔다.
      tools: options.webSearchMaxUses
        ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: options.webSearchMaxUses }]
        : undefined,
      messages,
    });

    for (const block of response.content) {
      if (block.type === 'text') texts.push(block.text);
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        for (const result of block.content) sources.push({ title: result.title, url: result.url });
      }
    }

    if (response.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: response.content });
      continue;
    }
    if (response.stop_reason === 'refusal') {
      throw new Error(`Claude 응답 거부: ${response.stop_details?.category ?? 'unknown'}`);
    }
    if (response.stop_reason !== 'end_turn' && response.stop_reason !== 'stop_sequence') {
      throw new Error(`Claude 응답 비정상 종료: ${response.stop_reason}`);
    }

    const text = texts.join('').trim();
    if (!text) throw new Error('Claude 응답에 텍스트 없음');
    return { text, sources };
  }

  throw new Error(`Claude 응답이 pause_turn을 ${MAX_CONTINUATIONS}회 넘겨 끝나지 않음`);
}

/** 응답 앞뒤에 붙은 안내 문장이나 코드 펜스를 빼고 가장 바깥 JSON 객체만 남긴다. */
export function extractJsonObject(text: string): string {
  return text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
}
