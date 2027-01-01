import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// topic 이름은 서버(backend/src/modules/pipeline/commute-push.service.ts)와 같아야 한다.
enum CommuteSlot {
  morning('commute-morning', 'push_commute_morning'),
  evening('commute-evening', 'push_commute_evening');

  const CommuteSlot(this.topic, this.prefKey);

  final String topic;
  final String prefKey;
}

/// 테스트에서 바꿔 끼우는 FCM 호출.
class CommutePushMessaging {
  const CommutePushMessaging();

  Future<FirebaseMessaging> _messaging() async {
    await Firebase.initializeApp();
    return FirebaseMessaging.instance;
  }

  Future<bool> requestPermission() async =>
      _isGranted(await (await _messaging()).requestPermission());

  Future<bool> hasPermission() async =>
      _isGranted(await (await _messaging()).getNotificationSettings());

  Future<void> subscribe(String topic) async =>
      (await _messaging()).subscribeToTopic(topic);

  Future<void> unsubscribe(String topic) async =>
      (await _messaging()).unsubscribeFromTopic(topic);

  bool _isGranted(NotificationSettings settings) =>
      settings.authorizationStatus == AuthorizationStatus.authorized;
}

/// 출근길·퇴근길 푸시 구독 상태를 기기에 저장하고 FCM topic에 반영한다.
class CommutePushService {
  CommutePushService({
    CommutePushMessaging messaging = const CommutePushMessaging(),
  }) : _messaging = messaging;

  static CommutePushService instance = CommutePushService();

  final CommutePushMessaging _messaging;

  /// iOS는 APNs 설정이 끝날 때까지 지원하지 않는다.
  static bool get isSupported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  /// 처음 실행할 때만 권한을 묻고, 허용하면 두 알림을 모두 켠다.
  Future<void> syncOnLaunch() async {
    if (!isSupported) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final unset = CommuteSlot.values
          .where((slot) => !prefs.containsKey(slot.prefKey))
          .toList();
      if (unset.isNotEmpty) {
        final granted = await _messaging.requestPermission();
        for (final slot in unset) {
          await prefs.setBool(slot.prefKey, granted);
        }
      }
      for (final slot in CommuteSlot.values) {
        _applyTopic(slot, prefs.getBool(slot.prefKey) ?? false);
      }
    } catch (error) {
      debugPrint('Commute push sync failed: $error');
    }
  }

  /// 휴대폰 설정에서 알림을 막았다면 꺼진 것으로 본다.
  Future<bool> isEnabled(CommuteSlot slot) async {
    final prefs = await SharedPreferences.getInstance();
    return (prefs.getBool(slot.prefKey) ?? false) &&
        await _messaging.hasPermission();
  }

  /// 알림 권한이 없어 켜지 못하면 false를 돌려준다.
  Future<bool> setEnabled(CommuteSlot slot, bool enabled) async {
    if (enabled && !await _messaging.requestPermission()) return false;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(slot.prefKey, enabled);
    _applyTopic(slot, enabled);
    return true;
  }

  /// 회원탈퇴한 기기에는 더 이상 보내지 않는다.
  Future<void> reset() async {
    if (!isSupported) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      for (final slot in CommuteSlot.values) {
        await prefs.remove(slot.prefKey);
        _applyTopic(slot, false);
      }
    } catch (error) {
      debugPrint('Commute push reset failed: $error');
    }
  }

  // 오프라인이면 연결될 때까지 끝나지 않으므로 기다리지 않는다. 실패해도 다음 실행 때 다시 맞춘다.
  void _applyTopic(CommuteSlot slot, bool enabled) {
    final request = enabled
        ? _messaging.subscribe(slot.topic)
        : _messaging.unsubscribe(slot.topic);
    unawaited(
      request.catchError((Object error) {
        debugPrint('Commute push topic update failed: $error');
      }),
    );
  }
}
