export interface IThumbnailPromptService {
  /**
   * 헤드라인 + 부제를 받아 썸네일 SVG 마크업을 반환
   * (DB의 prompt 컬럼에 그대로 저장된다)
   */
  buildPrompt(headline: string, subtitle: string): Promise<string>;
}
