import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as puppeteer from 'puppeteer';
import type { IThumbnailGeneratorService } from './interfaces/thumbnail-generator.service.interface';

const THUMBNAIL_SIZE = 1024;

/**
 * 책임: 썸네일 SVG → Puppeteer 렌더링 → PNG 파일 저장 (SRP)
 */
@Injectable()
export class ThumbnailGeneratorService implements IThumbnailGeneratorService {
  private readonly logger = new Logger(ThumbnailGeneratorService.name);

  async generate(svg: string, outputPath: string): Promise<string> {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const browser = await puppeteer.launch({
      headless: true,
      // 운영 서버(RAM 1GB)는 첫 실행에 30초(기본 제한)를 넘기기도 한다.
      timeout: 120_000,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    try {
      const page = await browser.newPage();
      // LLM이 쓴 마크업이므로 스크립트 실행과 외부 요청을 막고 그린다.
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (request.url().startsWith('data:') || request.url() === 'about:blank') {
          void request.continue();
        } else {
          void request.abort();
        }
      });
      await page.setViewport({ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE });
      await page.setContent(
        `<!doctype html><html><head><style>body{margin:0;background:#000}svg{display:block;width:${THUMBNAIL_SIZE}px;height:${THUMBNAIL_SIZE}px}</style></head><body>${svg}</body></html>`,
        { waitUntil: 'load' },
      );
      await page.screenshot({ path: outputPath as `${string}.png`, type: 'png' });
    } finally {
      await browser.close();
    }

    this.logger.log(`[Generator] 썸네일 PNG 저장: ${outputPath}`);
    return outputPath;
  }
}
