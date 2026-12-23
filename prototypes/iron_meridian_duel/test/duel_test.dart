import 'package:flutter_test/flutter_test.dart';
import 'package:iron_meridian_duel/duel.dart';

void advance(Duel duel, double seconds) {
  for (var i = 0; i < (120 * seconds).round(); i++) {
    duel.tick(1 / 120);
  }
}

void main() {
  test('walking accelerates and does not move the planted foot', () {
    final duel = Duel();
    duel.rival.stagger = 30;
    duel.setAutoFire(false);
    duel.move(const Offset(-2, -2.3));
    final start = duel.player.position;
    advance(duel, .1);
    expect((duel.player.position - start).distance, greaterThan(0));
    expect(duel.player.velocity.distance, lessThan(1));
    for (var tick = 0; tick < 200; tick++) {
      final previous = duel.player.feet
          .map((foot) => (position: foot.position, swinging: foot.swinging))
          .toList();
      duel.tick(1 / 120);
      for (final (index, foot) in duel.player.feet.indexed) {
        if (!foot.swinging && !previous[index].swinging) {
          expect(foot.position, previous[index].position);
          expect(foot.lift, 0);
        }
      }
    }
    final landed = duel.contacts.where((event) => event.cue == Cue.foot).length;
    expect(landed, greaterThanOrEqualTo(3));
    advance(duel, 2.2);
    expect(duel.player.velocity.distance, closeTo(0, .02));
  });

  test('cannon strikes the wall and rockets open the same collision lane', () {
    final duel = Duel();
    duel.rival.stagger = 30;
    final wall = duel.cover[1];
    duel.aimAt(wall: wall);
    advance(duel, .2);
    expect(duel.player.bracing, isTrue);
    expect(wall.health, 82);
    advance(duel, 1.2);
    expect(wall.health, 56);
    expect(duel.rival.health, 140);
    duel.use(Armament.rocket);
    advance(duel, 2.2);
    expect(wall.intact, isFalse);
    expect(duel.cover[0].intact, isTrue);
    expect(duel.contacts.where((event) => event.cue == Cue.breach).length, 1);
  });

  test('two precise cannon hits sever a leg and constrain movement', () {
    final duel = Duel();
    duel.cover.clear();
    duel.rival.stagger = 30;
    duel.aimAt(zone: Zone.leftLeg);
    advance(duel, 1.3);
    expect(duel.rival.integrity[Zone.leftLeg], 14);
    advance(duel, 2);
    expect(duel.rival.alive, isTrue);
    expect(duel.rival.workingLegs, 1);
    expect(duel.rival.has(Zone.rightLeg), isTrue);
    expect(duel.contacts.where((event) => event.cue == Cue.sever).length, 1);
  });

  test('shots take time to arrive and can miss after the aim commits', () {
    final duel = Duel();
    duel.cover.clear();
    duel.rival.stagger = 30;
    duel.aimAt(zone: Zone.hull);
    for (var i = 0; i < 120 && !duel.player.bracing; i++) {
      duel.tick(1 / 120);
    }
    expect(duel.player.bracing, isTrue);
    duel.rival.position += const Offset(0, 2.6);
    advance(duel, 1.6);
    expect(duel.contacts.where((event) => event.cue == Cue.shot).length, 1);
    expect(duel.rival.health, 140);
  });

  test('the rival leaves an obstructed line for a flank and fires', () {
    final duel = Duel();
    final start = duel.rival.position;
    duel.move(duel.player.position);
    advance(duel, 12);
    expect((duel.rival.position - start).distance, greaterThan(2));
    expect(
      duel.contacts.any(
        (event) => event.cue == Cue.shot && event.mech == duel.rival,
      ),
      isTrue,
    );
  });

  test('the player repeats shots until ordered to hold fire', () {
    final duel = Duel();
    duel.cover.clear();
    duel.rival.stagger = 30;
    duel.aimAt(zone: Zone.hull);
    advance(duel, 2.75);
    final shots = duel.contacts.where(
      (event) => event.cue == Cue.shot && event.mech == duel.player,
    );
    expect(shots.length, 2);

    duel.setAutoFire(false);
    duel.move(const Offset(-3, -2));
    duel.aimAt(zone: Zone.mount);
    advance(duel, 2.5);
    expect(shots.length, 2);
    expect(duel.player.position.dx, greaterThan(-4));

    duel.setAutoFire(true);
    advance(duel, 1.4);
    expect(shots.length, 3);
  });

  test('hold fire cancels an unfinished shot', () {
    final duel = Duel();
    duel.cover.clear();
    duel.rival.stagger = 30;
    duel.aimAt(zone: Zone.hull);
    for (var i = 0; i < 120 && !duel.player.bracing; i++) {
      duel.tick(1 / 120);
    }
    expect(duel.player.bracing, isTrue);
    duel.setAutoFire(false);
    expect(duel.player.bracing, isFalse);
    advance(duel, 1.5);
    expect(duel.contacts.where((event) => event.cue == Cue.shot), isEmpty);
    expect(duel.rival.health, 140);
  });

  test('automatic aim waits for cover unless the wall is the target', () {
    final duel = Duel();
    duel.rival.stagger = 30;
    duel.move(duel.player.position);
    advance(duel, 1.4);
    expect(duel.playerShotBlocked, isTrue);
    expect(duel.contacts.where((event) => event.cue == Cue.shot), isEmpty);

    final wall = duel.cover[1];
    duel.use(Armament.rocket);
    duel.aimAt(wall: wall);
    advance(duel, 1.4);
    expect(wall.intact, isFalse);
  });
}
