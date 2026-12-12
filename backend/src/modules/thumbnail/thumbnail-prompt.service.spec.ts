const callClaude = jest.fn();
jest.mock('../../common/llm/claude', () => ({ callClaude }));

import { ThumbnailPromptService } from './thumbnail-prompt.service';

describe('ThumbnailPromptService', () => {
  const service = new ThumbnailPromptService();

  it('응답 앞뒤 문장을 빼고 <svg> 요소만 돌려준다', async () => {
    callClaude.mockResolvedValue({
      text: 'Here is the thumbnail:\n```svg\n<svg viewBox="0 0 1024 1024"><rect/></svg>\n```',
      sources: [],
    });

    await expect(service.buildPrompt('헤드라인', '부제')).resolves.toBe(
      '<svg viewBox="0 0 1024 1024"><rect/></svg>',
    );
  });

  it('<svg>가 없으면 오류로 처리한다', async () => {
    callClaude.mockResolvedValue({ text: '그릴 수 없습니다.', sources: [] });

    await expect(service.buildPrompt('헤드라인', '부제')).rejects.toThrow('<svg>');
  });
});
