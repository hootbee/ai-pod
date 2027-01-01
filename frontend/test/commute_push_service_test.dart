import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/podcast/settings_screen.dart';
import 'package:frontend/services/commute_push_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeMessaging extends CommutePushMessaging {
  bool granted = true;
  int permissionRequests = 0;
  final Set<String> topics = {};

  @override
  Future<bool> requestPermission() async {
    permissionRequests++;
    return granted;
  }

  @override
  Future<bool> hasPermission() async => granted;

  @override
  Future<void> subscribe(String topic) async => topics.add(topic);

  @override
  Future<void> unsubscribe(String topic) async => topics.remove(topic);
}

void main() {
  late _FakeMessaging messaging;
  late CommutePushService service;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    messaging = _FakeMessaging();
    service = CommutePushService(messaging: messaging);
  });

  test('첫 실행에 권한을 허용하면 두 알림을 모두 켠다', () async {
    await service.syncOnLaunch();

    expect(messaging.topics, {'commute-morning', 'commute-evening'});
    expect(await service.isEnabled(CommuteSlot.morning), isTrue);
    expect(await service.isEnabled(CommuteSlot.evening), isTrue);
  });

  test('권한을 거부하면 구독하지 않고 다음 실행에 다시 묻지 않는다', () async {
    messaging.granted = false;
    await service.syncOnLaunch();
    await service.syncOnLaunch();

    expect(messaging.topics, isEmpty);
    expect(messaging.permissionRequests, 1);
    expect(await service.setEnabled(CommuteSlot.morning, true), isFalse);
    expect(messaging.topics, isEmpty);
  });

  test('하나만 꺼도 다른 알림과 다음 실행 상태가 유지된다', () async {
    await service.syncOnLaunch();
    await service.setEnabled(CommuteSlot.evening, false);
    await service.syncOnLaunch();

    expect(messaging.topics, {'commute-morning'});
    expect(await service.isEnabled(CommuteSlot.evening), isFalse);
  });

  test('회원탈퇴하면 모두 구독 해지한다', () async {
    await service.syncOnLaunch();
    await service.reset();

    expect(messaging.topics, isEmpty);
  });

  testWidgets('설정 화면에서 출근길·퇴근길 알림을 따로 끈다', (tester) async {
    await service.syncOnLaunch();
    final original = CommutePushService.instance;
    CommutePushService.instance = service;
    addTearDown(() => CommutePushService.instance = original);

    await tester.pumpWidget(
      MaterialApp(
        home: SettingsScreen(
          onLogout: () async {},
          onDeleteAccount: () async {},
          onAccountDeleted: () async {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('출근길 알림'), findsOneWidget);
    expect(find.text('퇴근길 알림'), findsOneWidget);

    // 순서: 라이트 모드, 출근길, 퇴근길
    await tester.tap(find.byType(Switch).at(2));
    await tester.pumpAndSettle();

    expect(messaging.topics, {'commute-morning'});
    expect(tester.widget<Switch>(find.byType(Switch).at(1)).value, isTrue);
    expect(tester.widget<Switch>(find.byType(Switch).at(2)).value, isFalse);
  });

  testWidgets('권한을 다시 허용하고 하나를 켜면 실제로 켜진 다른 알림도 표시한다', (tester) async {
    await service.syncOnLaunch();
    messaging.granted = false;
    final original = CommutePushService.instance;
    CommutePushService.instance = service;
    addTearDown(() => CommutePushService.instance = original);

    await tester.pumpWidget(
      MaterialApp(
        home: SettingsScreen(
          onLogout: () async {},
          onDeleteAccount: () async {},
          onAccountDeleted: () async {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(find.byType(Switch).at(2)).value, isFalse);

    messaging.granted = true;
    await tester.tap(find.byType(Switch).at(1));
    await tester.pumpAndSettle();

    expect(tester.widget<Switch>(find.byType(Switch).at(1)).value, isTrue);
    expect(tester.widget<Switch>(find.byType(Switch).at(2)).value, isTrue);
  });
}
