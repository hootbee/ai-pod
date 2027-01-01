import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { JWT } from 'google-auth-library';
import { EpisodesService } from '../episodes/episodes.service';
import { PipelineNotifier } from './pipeline-notifier.service';

type CommuteSlot = 'morning' | 'evening';

// topic 이름은 앱(frontend/lib/services/commute_push_service.dart)이 구독하는 이름과 같아야 한다.
const SLOTS: Record<CommuteSlot, { topic: string; label: string; fallbackBody: string }> = {
  morning: {
    topic: 'commute-morning',
    label: '출근길',
    fallbackBody: '출근길에 듣는 오늘의 테크 뉴스',
  },
  evening: {
    topic: 'commute-evening',
    label: '퇴근길',
    fallbackBody: '퇴근길에 듣는 오늘의 테크 뉴스',
  },
};

// 휴대폰이 썸네일을 직접 내려받으므로 외부에서 열리는 주소여야 한다.
const DEFAULT_PUBLIC_BASE_URL = 'http://168.138.214.118:3000';

@Injectable()
export class CommutePushService {
  private readonly logger = new Logger(CommutePushService.name);

  constructor(
    private readonly episodesService: EpisodesService,
    private readonly notifier: PipelineNotifier,
  ) {}

  @Cron('0 8 * * 1-5', { timeZone: 'Asia/Seoul' })
  async sendMorning(): Promise<void> {
    await this.send('morning');
  }

  @Cron('30 18 * * 1-5', { timeZone: 'Asia/Seoul' })
  async sendEvening(): Promise<void> {
    await this.send('evening');
  }

  private async send(slot: CommuteSlot): Promise<void> {
    const { topic, label, fallbackBody } = SLOTS[slot];
    // JSON의 private key에 줄바꿈이 있어 .env에는 base64 한 줄로 넣는다.
    const encodedKey = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    if (!encodedKey) {
      this.logger.warn(`[Push] FIREBASE_SERVICE_ACCOUNT_BASE64 없음 → ${label} 알림 skip`);
      return;
    }

    try {
      const episode = await this.episodesService.findTodayEpisode();
      if (!episode || episode.audioStatus !== 'done') {
        this.logger.warn(`[Push] 오늘 들을 수 있는 에피소드 없음 → ${label} 알림 skip`);
        return;
      }

      const image = await this.findThumbnailUrl(episode.id);
      const account = this.parseServiceAccount(encodedKey);
      const client = new JWT({
        email: account.client_email,
        key: account.private_key,
        scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
        // 토큰 발급과 FCM 호출 모두에 적용된다.
        transporterOptions: { timeout: 10_000 },
      });
      await client.request({
        url: `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
        method: 'POST',
        data: {
          message: {
            topic,
            notification: {
              title: episode.headline ?? episode.title,
              body: episode.headlineSubtitle ?? fallbackBody,
            },
            android: {
              priority: 'HIGH',
              // 전원이 꺼져 있던 휴대폰에 몇 시간 뒤늦게 도착하지 않게 한다.
              ttl: '10800s',
              // 퇴근길 알림은 아직 남아 있는 출근길 알림을 대체한다.
              notification: { channel_id: 'commute', tag: 'commute', ...(image && { image }) },
            },
          },
        },
      });
      this.logger.log(`[Push] ${label} 알림 전송 완료: episodeId=${episode.id}`);
    } catch (err) {
      // HTML 오류 응답이 통째로 들어와도 Discord 길이 제한(2000자)을 넘지 않게 자른다.
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      this.logger.error(`[Push] ${label} 알림 전송 실패: ${message}`);
      await this.notifier.send(
        `❌ [${this.notifier.today()}] AiPod ${label} 푸시 실패: ${message}`,
      );
    }
  }

  /** 썸네일은 부가 요소라 조회에 실패해도 글자만으로 보낸다. */
  private async findThumbnailUrl(episodeId: string): Promise<string | null> {
    try {
      const { thumbnailPath } = await this.episodesService.findOne(episodeId);
      if (!thumbnailPath) return null;
      return new URL(thumbnailPath, process.env.PUBLIC_BASE_URL || DEFAULT_PUBLIC_BASE_URL).href;
    } catch (err) {
      this.logger.warn(`[Push] 썸네일 조회 실패 → 이미지 없이 전송: ${String(err)}`);
      return null;
    }
  }

  private parseServiceAccount(encoded: string): {
    project_id: string;
    client_email: string;
    private_key: string;
  } {
    try {
      const { project_id, client_email, private_key } = JSON.parse(
        Buffer.from(encoded, 'base64').toString('utf8'),
      ) as Record<string, string | undefined>;
      if (project_id && client_email && private_key) {
        return { project_id, client_email, private_key };
      }
    } catch {
      // JSON.parse 오류 메시지에는 키 일부가 섞일 수 있어 아래의 고정 문구만 쓴다.
    }
    throw new Error('FIREBASE_SERVICE_ACCOUNT_BASE64 형식이 올바르지 않습니다');
  }
}
