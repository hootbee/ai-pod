export interface IThumbnailGeneratorService {
  /**
   * 썸네일 SVG를 PNG로 렌더링하고 파일 경로 반환
   * @param svg 썸네일 SVG 마크업
   * @param outputPath 저장할 파일 경로
   */
  generate(svg: string, outputPath: string): Promise<string>;
}
