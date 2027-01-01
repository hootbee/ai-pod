import { JWT } from 'google-auth-library';
import { EpisodesService } from '../episodes/episodes.service';
import { CommutePushService } from './commute-push.service';
import { PipelineNotifier } from './pipeline-notifier.service';

const serviceAccount = Buffer.from(
  JSON.stringify({ project_id: 'test-project', client_email: 'a@test', private_key: 'test-key' }),
).toString('base64');

describe('CommutePushService', () => {
  const originalKey = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  const originalBaseUrl = process.env.PUBLIC_BASE_URL;
  const findTodayEpisode = jest.fn();
  const findOne = jest.fn();
  const notify = jest.fn();
  let request: jest.SpyInstance;
  let service: CommutePushService;

  beforeEach(() => {
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = serviceAccount;
    delete process.env.PUBLIC_BASE_URL;
    findTodayEpisode.mockReset().mockResolvedValue({
      id: 'ep-1',
      title: '제목',
      headline: '헤드라인',
      headlineSubtitle: null,
      audioStatus: 'done',
    });
    findOne.mockReset().mockResolvedValue({ thumbnailPath: '/thumbnails/a.png' });
    notify.mockReset().mockResolvedValue({ attempted: true, ok: true });
    request = jest.spyOn(JWT.prototype, 'request').mockResolvedValue({} as never);
    service = new CommutePushService(
      { findTodayEpisode, findOne } as unknown as EpisodesService,
      { send: notify, today: () => '2027. 1. 1.' } as unknown as PipelineNotifier,
    );
  });

  afterEach(() => {
    request.mockRestore();
    if (originalKey === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    else process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = originalKey;
    if (originalBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = originalBaseUrl;
  });

  it.each([
    ['sendMorning', 'commute-morning', '출근길에 듣는 오늘의 테크 뉴스'],
    ['sendEvening', 'commute-evening', '퇴근길에 듣는 오늘의 테크 뉴스'],
  ] as const)('%s는 %s topic으로 오늘 헤드라인을 보낸다', async (method, topic, body) => {
    await service[method]();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://fcm.googleapis.com/v1/projects/test-project/messages:send',
        data: {
          message: expect.objectContaining({
            topic,
            notification: { title: '헤드라인', body },
          }) as unknown,
        },
      }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  const sentImage = () =>
    (request.mock.calls[0][0] as { data: { message: { android: { notification: object } } } }).data
      .message.android.notification;

  it('썸네일을 공개 주소로 함께 보낸다', async () => {
    await service.sendMorning();
    expect(sentImage()).toMatchObject({ image: 'http://168.138.214.118:3000/thumbnails/a.png' });

    request.mockClear();
    process.env.PUBLIC_BASE_URL = 'https://example.com';
    await service.sendMorning();
    expect(sentImage()).toMatchObject({ image: 'https://example.com/thumbnails/a.png' });
  });

  it.each([
    ['없으면', () => findOne.mockResolvedValue({ thumbnailPath: null })],
    ['조회에 실패하면', () => findOne.mockRejectedValue(new Error('db'))],
  ])('썸네일이 %s 글자만 보낸다', async (_, arrange) => {
    arrange();
    await service.sendMorning();
    expect(sentImage()).not.toHaveProperty('image');
    expect(notify).not.toHaveBeenCalled();
  });

  it.each([null, { id: 'ep-1', audioStatus: 'failed' }])(
    '들을 수 있는 에피소드가 없으면 보내지 않는다',
    async (episode) => {
      findTodayEpisode.mockResolvedValue(episode);
      await service.sendMorning();
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('서비스 계정 키가 없으면 보내지 않는다', async () => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    await service.sendMorning();
    expect(request).not.toHaveBeenCalled();
  });

  it('전송에 실패하면 예외 없이 Discord로 알린다', async () => {
    request.mockRejectedValue(new Error('403 Forbidden'));
    await service.sendEvening();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('퇴근길 푸시 실패: 403 Forbidden'));
  });

  it('키 형식이 잘못돼도 키 내용을 알림에 싣지 않는다', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = Buffer.from('secret-text').toString('base64');
    await service.sendMorning();
    expect(request).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('형식이 올바르지 않습니다'));
    expect(notify).not.toHaveBeenCalledWith(expect.stringContaining('secret'));
  });
});
