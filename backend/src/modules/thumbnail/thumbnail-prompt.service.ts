import { Injectable, Logger } from '@nestjs/common';
import type { IThumbnailPromptService } from './interfaces/thumbnail-prompt.service.interface';
import { callClaude } from '../../common/llm/claude';

/**
 * 책임: 헤드라인 + 부제 → 썸네일 SVG 마크업 생성 (SRP)
 * Claude는 이미지를 생성하지 못하므로 SVG를 쓰게 하고, 렌더링은 ThumbnailGeneratorService가 맡는다.
 */
@Injectable()
export class ThumbnailPromptService implements IThumbnailPromptService {
  private readonly logger = new Logger(ThumbnailPromptService.name);

  async buildPrompt(headline: string, subtitle: string): Promise<string> {
    const prompt = `
You are an illustrator who draws tech podcast thumbnails as hand-written SVG.
Read the podcast headline and subtitle below and draw one thumbnail that symbolizes the topic.

Headline: ${headline}
Subtitle: ${subtitle}

[Style]
- Square 1024x1024 canvas: <svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
- Clean isometric / stylized 3D illustration: one central object that symbolizes the headline,
  2~3 floating symbolic icons around it, depth from gradients and soft shadows, neon glow accents.
- Dark radial-gradient background with a clean 2-color palette chosen for the topic.
- Strictly NO TEXT: no letters, numbers, words or logos anywhere.

[Technical rules]
- Use only SVG shapes, paths, gradients, patterns and filters (feGaussianBlur, feMerge, etc.).
- No <script>, no <foreignObject>, no <image>, no external URLs or fonts.
- Respond with ONLY the SVG markup, starting with <svg and ending with </svg>.
`.trim();

    const { text } = await callClaude(prompt);
    const start = text.indexOf('<svg');
    const end = text.lastIndexOf('</svg>');
    if (start === -1 || end === -1) throw new Error('썸네일 SVG 응답에 <svg> 요소 없음');

    const svg = text.slice(start, end + '</svg>'.length);
    this.logger.log(`[Prompt] SVG 생성 완료 (${svg.length}자)`);
    return svg;
  }
}
