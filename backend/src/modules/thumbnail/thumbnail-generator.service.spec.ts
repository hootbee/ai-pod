import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

type RequestHandler = (request: {
  url: () => string;
  continue: jest.Mock;
  abort: jest.Mock;
}) => void;

let requestHandler: RequestHandler | undefined;
const page = {
  setJavaScriptEnabled: jest.fn(),
  setRequestInterception: jest.fn(),
  on: jest.fn((event: string, handler: RequestHandler) => {
    if (event === 'request') requestHandler = handler;
  }),
  setViewport: jest.fn(),
  setContent: jest.fn(),
  screenshot: jest.fn(),
};
const browser = { newPage: jest.fn().mockResolvedValue(page), close: jest.fn() };
jest.mock('puppeteer', () => ({ launch: jest.fn(() => Promise.resolve(browser)) }));

import { ThumbnailGeneratorService } from './thumbnail-generator.service';

describe('ThumbnailGeneratorService', () => {
  it('LLM이 쓴 SVG는 스크립트와 외부 요청을 막고 렌더링한다', async () => {
    const outputPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'thumb-')), 'a.png');

    await new ThumbnailGeneratorService().generate('<svg></svg>', outputPath);

    expect(page.setJavaScriptEnabled).toHaveBeenCalledWith(false);
    expect(page.setRequestInterception).toHaveBeenCalledWith(true);
    expect(browser.close).toHaveBeenCalled();

    const request = (url: string) => ({ url: () => url, continue: jest.fn(), abort: jest.fn() });
    for (const url of ['https://example.com/x.png', 'file:///etc/passwd']) {
      const blocked = request(url);
      requestHandler!(blocked);
      expect(blocked.abort).toHaveBeenCalled();
      expect(blocked.continue).not.toHaveBeenCalled();
    }
    const inline = request('data:image/png;base64,AAAA');
    requestHandler!(inline);
    expect(inline.continue).toHaveBeenCalled();
  });
});
