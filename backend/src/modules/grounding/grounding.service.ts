import { Injectable, Logger } from '@nestjs/common';
import type { BriefingArticle } from '../ai-processor/interfaces/ai-provider.interface';
import { callClaude, type ClaudeSource } from '../../common/llm/claude';

export interface GroundingResult {
  articles: BriefingArticle[];
  sources: Array<{ title: string; source: string; link: string }>;
}

@Injectable()
export class GroundingService {
  private readonly logger = new Logger(GroundingService.name);

  async fetchLatestTechArticles(): Promise<GroundingResult> {
    const dateKst = new Date().toLocaleDateString('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const prompt = `오늘(${dateKst}) 기준 최신 IT/테크 뉴스를 웹 검색으로 찾아서 가장 중요한 기사 5~7개를 선별해줘.

선별 기준:
- 발행일: 오늘 또는 어제 (${dateKst})
- 선호 출처: TechCrunch, The Verge, Ars Technica, WIRED, VentureBeat, MIT Technology Review
- 주제: AI, 반도체, 빅테크, 스타트업 펀딩, 사이버보안
- LINK는 카테고리·홈·모음 페이지가 아닌 개별 기사 URL을 우선한다. 개별 URL이 없는 기사는 다른 기사로 바꾸되, 대체할 기사가 없으면 찾은 URL 중 가장 구체적인 것으로 남긴다. 기사는 최소 5개를 유지한다.
- SUMMARY는 검색 결과에 나온 사실(누가, 무엇을, 수치, 이유)만으로 쓴다. 추측, 지어낸 내용, 확인 여부나 검색 과정에 대한 언급은 쓰지 않는다.

각 기사를 아래 형식으로 정확히 출력해줘. 형식 외 다른 텍스트 없이:

ARTICLE_START
TITLE: <기사 제목 (원문 그대로)>
SOURCE: <출처 사이트명>
LINK: <기사 URL>
SUMMARY: <핵심 내용 요약 3~5문장 (한국어)>
ARTICLE_END`;

    const { text, sources } = await callClaude(prompt, { webSearchMaxUses: 8 });
    this.logger.log(`[Grounding] 검색 완료 — 결과 ${sources.length}개, 텍스트 ${text.length}자`);

    return this.parseArticles(text, sources);
  }

  private parseArticles(text: string, searchResults: ClaudeSource[]): GroundingResult {
    const articles: BriefingArticle[] = [];
    const sources: Array<{ title: string; source: string; link: string }> = [];

    // 검색 결과에서 URL 맵 구성 (title → url)
    const chunkUriMap = new Map<string, string>();
    for (const result of searchResults) {
      if (result.title && result.url) chunkUriMap.set(result.title.toLowerCase(), result.url);
    }

    const blocks = text.split('ARTICLE_START').slice(1);
    for (const block of blocks) {
      const end = block.indexOf('ARTICLE_END');
      const content = end !== -1 ? block.slice(0, end) : block;

      const title = this.extractField(content, 'TITLE');
      const source = this.extractField(content, 'SOURCE');
      const link = this.extractField(content, 'LINK') || this.findUriFromChunks(title, chunkUriMap);
      const summary = this.extractField(content, 'SUMMARY');

      if (!title || !summary) continue;

      articles.push({ title, content: summary, source: source || undefined });
      sources.push({ title, source: source || 'Unknown', link: link || '' });
    }

    this.logger.log(`[Grounding] 파싱 완료 — 기사 ${articles.length}건`);
    return { articles, sources };
  }

  private extractField(block: string, field: string): string {
    // FIELD: 다음 줄까지 멀티라인 포함 추출 (다음 FIELD 전까지)
    const regex = new RegExp(`${field}:\\s*([\\s\\S]*?)(?=\\n[A-Z]+:|$)`, 'i');
    return block.match(regex)?.[1]?.trim() ?? '';
  }

  private findUriFromChunks(title: string, map: Map<string, string>): string {
    if (!title) return '';
    const lower = title.toLowerCase();
    for (const [key, uri] of map) {
      if (key.includes(lower.slice(0, 20)) || lower.includes(key.slice(0, 20))) {
        return uri;
      }
    }
    return '';
  }
}
