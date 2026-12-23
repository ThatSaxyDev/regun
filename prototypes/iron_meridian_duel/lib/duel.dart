import 'dart:math' as math;
import 'dart:ui';

import 'package:vector_math/vector_math.dart';

enum Zone { hull, leftLeg, rightLeg, mount }

enum Armament { cannon, rocket }

enum Cue { foot, shot, hit, blast, sever, breach }

const bounds = Rect.fromLTRB(-10.4, -6.35, 10.4, 6.35);
const standingHip = 1.67;
const footHeight = .139;
const upperLength = .81;
const lowerLength = .91;

Offset ground(Vector3 v) => Offset(v.x, v.z);
Vector3 world(Offset p, double height) => Vector3(p.dx, height, p.dy);
Offset heading(double yaw) => Offset(math.sin(yaw), math.cos(yaw));
Offset sideOf(double yaw) => Offset(math.cos(yaw), -math.sin(yaw));
double yawOf(Offset p) => math.atan2(p.dx, p.dy);
double arc(double a, double b) => (b - a + math.pi) % (2 * math.pi) - math.pi;
double approach(double value, double target, double amount) =>
    value + (target - value).clamp(-amount, amount);
Offset towards(Offset delta, double distance) =>
    delta.distance <= distance ? delta : delta / delta.distance * distance;

class Foot {
  Foot(this.contactYaw, this.position);
  Offset position;
  Offset from = Offset.zero;
  Offset to = Offset.zero;
  double contactYaw;
  double startYaw = 0;
  double endYaw = 0;
  double clock = 0;
  double duration = .31;
  double lift = 0;
  bool swinging = false;

  void step(Offset target, double yaw, double seconds) {
    from = position;
    to = target;
    startYaw = contactYaw;
    endYaw = yaw;
    duration = seconds;
    clock = 0;
    swinging = true;
  }

  bool tick(double dt) {
    if (!swinging) return false;
    clock = math.min(duration, clock + dt);
    final t = clock / duration;
    final ease = t * t * (3 - 2 * t);
    position = Offset.lerp(from, to, ease)!;
    lift = math.sin(t * math.pi) * .28;
    contactYaw = startYaw + arc(startYaw, endYaw) * ease;
    if (clock >= duration) {
      lift = 0;
      swinging = false;
      return true;
    }
    return false;
  }
}

class Cover {
  Cover(this.z);
  final double z;
  double health = 82;
  double brokeAt = -1;
  bool get intact => health > 0;
  Rect get footprint =>
      Rect.fromCenter(center: Offset(0, z), width: .82, height: 1.77);
}

class Mech {
  Mech(this.player, this.position, this.yaw) : turretYaw = yaw {
    for (final side in [-1, 1]) {
      feet.add(Foot(yaw, position + sideOf(yaw) * (side * .56)));
    }
  }

  final bool player;
  Offset position;
  double yaw;
  double turretYaw;
  double turretPitch = 0;
  Offset velocity = Offset.zero;
  Offset? goal;
  Vector3? aimPoint;
  Zone aimZone = Zone.hull;
  Cover? aimCover;
  bool lockOpponent = false;
  bool fireQueued = false;
  Armament armament = Armament.cannon;
  Armament? committedWeapon;
  Vector3? committedPoint;
  double windup = 0;
  double cooldown = 0;
  double health = 140;
  final integrity = {Zone.leftLeg: 40.0, Zone.rightLeg: 40.0, Zone.mount: 46.0};
  final feet = <Foot>[];
  int nextFoot = 0;
  double bodyDrop = 0;
  double recoil = 0;
  double reaction = 0;
  double stagger = 0;
  double wreckAge = 0;
  Zone? lastHit;
  Offset hitDirection = Offset.zero;
  final severed = <Zone, double>{};
  bool get alive => health > 0;
  int get workingLegs => [Zone.leftLeg, Zone.rightLeg].where(has).length;
  bool has(Zone zone) => zone == Zone.hull || integrity[zone]! > 0;
  double get hipHeight => standingHip - bodyDrop - (2 - workingLegs) * .18;
  bool get bracing => committedWeapon != null;

  Vector3 point(Zone zone) => switch (zone) {
    Zone.hull => world(position, hipHeight + .32),
    Zone.mount => world(position + sideOf(turretYaw) * .52, hipHeight + .43),
    Zone.leftLeg => world(feet[0].position, .69),
    Zone.rightLeg => world(feet[1].position, .69),
  };

  Vector3 get pivot => world(
    position + sideOf(turretYaw) * .53 + heading(turretYaw) * .14,
    hipHeight + .40,
  );
}

class Projectile {
  Projectile(this.owner, this.weapon, this.position, this.direction);
  final Mech owner;
  final Armament weapon;
  Vector3 position;
  final Vector3 direction;
  double traveled = 0;
}

class CombatEvent {
  CombatEvent(
    this.cue,
    this.point, {
    this.mech,
    this.zone,
    this.weapon,
    Vector3? direction,
  }) : direction = direction ?? Vector3.zero();
  final Cue cue;
  final Vector3 point;
  final Mech? mech;
  final Zone? zone;
  final Armament? weapon;
  final Vector3 direction;
  double age = 0;
}

class Duel {
  final player = Mech(true, const Offset(-5.8, -2.3), 1.15);
  final rival = Mech(false, const Offset(5.8, 2.05), -2.1);
  final cover = [Cover(-1.74), Cover(0), Cover(1.74)];
  final projectiles = <Projectile>[];
  final effects = <CombatEvent>[];
  final contacts = <CombatEvent>[];
  double time = 0;
  double _think = .95;
  bool started = false;
  bool paused = false;
  bool _autoFire = true;
  bool get autoFire => _autoFire;
  bool get finished => !player.alive || !rival.alive;

  void move(Offset destination) {
    if (paused || finished) return;
    started = true;
    player.goal = Offset(
      destination.dx.clamp(bounds.left, bounds.right),
      destination.dy.clamp(bounds.top, bounds.bottom),
    );
  }

  void aimAt({Zone? zone, Cover? wall, Vector3? point}) {
    if (paused || finished) return;
    player.lockOpponent = zone != null;
    player.aimCover = wall;
    player.aimPoint = point;
    player.aimZone = zone ?? Zone.hull;
    if (zone != null || wall != null || point != null) started = true;
  }

  void use(Armament weapon) {
    if (paused || finished) return;
    player.armament = weapon;
  }

  void setAutoFire(bool enabled) {
    if (finished) return;
    _autoFire = enabled;
    if (enabled) {
      started = true;
    } else {
      _cancelBrace(player);
    }
  }

  bool get playerShotBlocked =>
      started && autoFire && !_hasClearShot(player, _aim(player, rival)!);

  void _cancelBrace(Mech mech) {
    mech.committedPoint = null;
    mech.committedWeapon = null;
    mech.windup = 0;
  }

  void tick(double dt) {
    if (paused) return;
    for (final event in effects) {
      event.age += dt;
    }
    effects.removeWhere((event) => event.age >= 2.3);
    if (!started) return;
    if (finished) {
      for (final mech in [player, rival]) {
        if (!mech.alive) mech.wreckAge += dt;
        mech.reaction = math.max(0, mech.reaction - dt);
        mech.recoil = math.max(0, mech.recoil - dt);
      }
      return;
    }
    time += dt;
    _think -= dt;
    if (_think <= 0) {
      _think = .29;
      _ai();
    }
    _mech(player, rival, dt);
    _mech(rival, player, dt);
    _projectiles(dt);
  }

  void _ai() {
    if (rival.bracing) return;
    rival.lockOpponent = true;
    rival.aimZone = player.has(Zone.leftLeg) && (rival.health < 72 || time > 9)
        ? Zone.leftLeg
        : Zone.hull;
    final delta = player.position - rival.position;
    final distance = delta.distance;
    final blocked = _firstCover(rival.pivot, player.point(rival.aimZone));
    if (blocked != null) {
      rival.fireQueued = false;
      final flank = player.position.dy >= .2 ? 4.45 : -4.45;
      rival.goal = Offset(rival.position.dx > 0 ? 2.25 : -2.25, flank);
    } else if (distance > 7.3) {
      rival.fireQueued = false;
      rival.goal = player.position - towards(delta, 5.2);
    } else if (distance < 2.15 &&
        rival.workingLegs > 0 &&
        rival.cooldown > .20) {
      rival.goal = rival.position - towards(delta, 2.1);
    } else {
      rival.goal = null;
      rival.armament = time > 5 && rival.has(Zone.mount) && distance >= 3.1
          ? Armament.rocket
          : Armament.cannon;
      rival.fireQueued = true;
    }
  }

  Vector3? _aim(Mech mech, Mech opponent) {
    final wall = mech.aimCover;
    if (wall != null && wall.intact) return Vector3(0, 1.24, wall.z);
    final point = mech.aimPoint;
    if (point != null) return point;
    if (mech.lockOpponent || mech.player) {
      return opponent.point(
        opponent.has(mech.aimZone) ? mech.aimZone : Zone.hull,
      );
    }
    return null;
  }

  bool _hasClearShot(Mech mech, Vector3 aim) {
    final blocker = _firstCover(mech.pivot, aim);
    return blocker == null || identical(blocker, mech.aimCover);
  }

  void _mech(Mech mech, Mech opponent, double dt) {
    if (!mech.alive) return;
    mech.cooldown = math.max(0, mech.cooldown - dt);
    mech.recoil = math.max(0, mech.recoil - dt);
    mech.reaction = math.max(0, mech.reaction - dt);
    mech.stagger = math.max(0, mech.stagger - dt);
    final aim = mech.committedPoint ?? _aim(mech, opponent);
    if (aim != null) {
      final delta = aim - mech.pivot;
      final targetYaw = yawOf(ground(delta));
      mech.turretYaw += arc(
        mech.turretYaw,
        targetYaw,
      ).clamp(-dt * 2.9, dt * 2.9);
      final pitch = math
          .atan2(delta.y, ground(delta).distance)
          .clamp(-.63, .49);
      mech.turretPitch = approach(mech.turretPitch, pitch, dt * 2.25);
    }

    final goal = mech.goal;
    var desired = Offset.zero;
    if (goal != null &&
        mech.workingLegs > 0 &&
        !mech.bracing &&
        mech.stagger == 0) {
      final delta = goal - mech.position;
      if (delta.distance < .18) {
        mech.goal = null;
      } else {
        final waypoint = _waypoint(mech.position, goal);
        final d = waypoint - mech.position;
        final maxSpeed = mech.workingLegs == 1 ? .93 : 2.55;
        desired = towards(
          d / math.max(d.distance, .001) * maxSpeed,
          math.sqrt(2 * 5.5 * delta.distance),
        );
        final yawError = arc(mech.yaw, yawOf(d));
        mech.yaw += yawError.clamp(-dt * 2.1, dt * 2.1);
        desired *= (.30 + .70 * math.max(0, math.cos(yawError)));
      }
    }
    mech.velocity += towards(
      desired - mech.velocity,
      (desired == Offset.zero ? 7.5 : 4.3) * dt,
    );
    var next = mech.position + mech.velocity * dt;
    for (final obstacle in cover.where((item) => item.intact)) {
      final rect = obstacle.footprint.inflate(.61);
      if (rect.contains(next)) {
        final dx = Offset(next.dx, mech.position.dy);
        final dz = Offset(mech.position.dx, next.dy);
        next = !rect.contains(dx)
            ? dx
            : !rect.contains(dz)
            ? dz
            : mech.position;
      }
    }
    final separation = next - opponent.position;
    if (separation.distance < 1.35 && separation.distance > .001) {
      next = opponent.position + separation / separation.distance * 1.35;
    }
    mech.position = Offset(
      next.dx.clamp(bounds.left, bounds.right),
      next.dy.clamp(bounds.top, bounds.bottom),
    );
    _feet(mech, dt);

    if (mech.bracing) {
      if (mech.stagger > 0) {
        _cancelBrace(mech);
        mech.cooldown = math.max(.32, mech.cooldown);
      } else {
        mech.windup -= dt;
        if (mech.windup <= 0) _launch(mech);
      }
    } else if ((mech.player ? autoFire : mech.fireQueued) &&
        mech.cooldown == 0 &&
        mech.stagger == 0 &&
        aim != null &&
        _hasClearShot(mech, aim)) {
      final delta = aim - mech.pivot;
      if (arc(mech.turretYaw, yawOf(ground(delta))).abs() < .12) {
        mech.fireQueued = false;
        mech.committedWeapon = mech.has(Zone.mount)
            ? mech.armament
            : Armament.cannon;
        mech.committedPoint = aim.clone();
        mech.windup = mech.committedWeapon == Armament.rocket ? .55 : .32;
      }
    }
  }

  Offset _waypoint(Offset from, Offset destination) {
    for (final wall in cover.where((wall) => wall.intact)) {
      if (boxHit(
            world(from, .8),
            world(destination, .8),
            wall.footprint.inflate(.69),
            0,
            2,
          ) ==
          null) {
        continue;
      }
      final intact = cover.where((part) => part.intact);
      final nearSide = from.dx >= 0 ? 1.17 : -1.17;
      final north =
          intact.map((part) => part.footprint.top).reduce(math.min) - .91;
      final south =
          intact.map((part) => part.footprint.bottom).reduce(math.max) + .91;
      final offset =
          (from.dy - north).abs() + (destination.dy - north).abs() <
              (from.dy - south).abs() + (destination.dy - south).abs()
          ? north
          : south;
      return Offset(nearSide, offset);
    }
    return destination;
  }

  void _feet(Mech mech, double dt) {
    var impact = false;
    for (var i = 0; i < 2; i++) {
      final foot = mech.feet[i];
      if (!mech.has(i == 0 ? Zone.leftLeg : Zone.rightLeg)) continue;
      if (foot.tick(dt)) {
        impact = true;
        _event(CombatEvent(Cue.foot, world(foot.position, .02), mech: mech));
      }
    }
    final settling = impact ? .075 : 0.0;
    mech.bodyDrop = impact
        ? settling
        : approach(mech.bodyDrop, mech.bracing ? .078 : 0, dt * .30);
    if (mech.bracing ||
        mech.stagger > 0 ||
        mech.feet.any((foot) => foot.swinging)) {
      return;
    }
    for (final i in [mech.nextFoot, 1 - mech.nextFoot]) {
      final zone = i == 0 ? Zone.leftLeg : Zone.rightLeg;
      if (!mech.has(zone)) continue;
      final rest = mech.position + sideOf(mech.yaw) * (i == 0 ? -.55 : .55);
      final foot = mech.feet[i];
      final moving = mech.velocity.distance > .17;
      if ((rest - foot.position).distance < (moving ? .255 : .205) &&
          arc(foot.contactYaw, mech.yaw).abs() < .36) {
        continue;
      }
      final target = rest + mech.velocity * (mech.workingLegs == 1 ? .49 : .44);
      foot.step(target, mech.yaw, mech.workingLegs == 1 ? .42 : .30);
      mech.nextFoot = 1 - i;
      break;
    }
  }

  Vector3 muzzle(Mech mech, Armament weapon) {
    final pivot = mech.pivot;
    final extension = !mech.has(Zone.mount)
        ? .38
        : weapon == Armament.cannon
        ? 1.24
        : .69;
    return pivot +
        world(
          heading(mech.turretYaw) * (extension * math.cos(mech.turretPitch)),
          extension * math.sin(mech.turretPitch),
        );
  }

  void _launch(Mech mech) {
    final weapon = mech.committedWeapon!;
    final target = mech.committedPoint!;
    final start = muzzle(mech, weapon);
    final direction = (target - start).normalized();
    // Sweep from the receiver as well, so a muzzle inside masonry can't fire through it.
    final pivot = mech.pivot;
    final projectile = Projectile(mech, weapon, pivot, direction);
    _event(
      CombatEvent(
        Cue.shot,
        start,
        mech: mech,
        weapon: weapon,
        direction: direction,
      ),
    );
    final blocked = _firstCover(pivot, start);
    if (blocked != null) {
      _land(projectile, pivot, blocked, null, null);
    } else {
      projectile.position = start;
      projectiles.add(projectile);
    }
    mech.recoil = weapon == Armament.rocket ? .25 : .21;
    mech.cooldown = !mech.has(Zone.mount)
        ? 1.10
        : weapon == Armament.rocket
        ? 2.55
        : 1.38;
    _cancelBrace(mech);
  }

  Cover? _firstCover(Vector3 from, Vector3 to) {
    Cover? result;
    var closest = double.infinity;
    for (final wall in cover.where((wall) => wall.intact)) {
      final hit = boxHit(from, to, wall.footprint, 0, 2.09);
      if (hit != null && hit < closest) {
        result = wall;
        closest = hit;
      }
    }
    return result;
  }

  void _projectiles(double dt) {
    final spent = <Projectile>[];
    for (final projectile in projectiles) {
      final from = projectile.position;
      final distance =
          (projectile.weapon == Armament.cannon ? 34.0 : 13.5) * dt;
      final to = from + projectile.direction * distance;
      double contact = 2;
      Cover? struck;
      Mech? unit;
      Zone? zone;
      for (final wall in cover.where((wall) => wall.intact)) {
        final t = boxHit(from, to, wall.footprint, 0, 2.09);
        if (t != null && t < contact) {
          contact = t;
          struck = wall;
        }
      }
      final opponent = projectile.owner.player ? rival : player;
      for (final part in [Zone.leftLeg, Zone.rightLeg, Zone.mount, Zone.hull]) {
        if (!opponent.alive || !opponent.has(part)) continue;
        final radius = switch (part) {
          Zone.hull => .61,
          Zone.mount => .29,
          _ => .26,
        };
        final t = sphereHit(from, to, opponent.point(part), radius);
        if (t != null &&
            (t < contact ||
                (part == projectile.owner.aimZone &&
                    struck == null &&
                    t < contact + .26))) {
          contact = t;
          struck = null;
          unit = opponent;
          zone = part;
        }
      }
      final groundHit = to.y <= .025 && to.y < from.y
          ? (from.y - .025) / (from.y - to.y)
          : 2.0;
      if (groundHit < contact) {
        contact = groundHit;
        struck = null;
        unit = null;
        zone = null;
      }
      if (contact <= 1) {
        _land(projectile, from + (to - from) * contact, struck, unit, zone);
        spent.add(projectile);
      } else {
        projectile.position = to;
        projectile.traveled += distance;
        if (projectile.traveled >= 33) spent.add(projectile);
      }
    }
    projectiles.removeWhere(spent.contains);
  }

  void _land(
    Projectile projectile,
    Vector3 at,
    Cover? wall,
    Mech? unit,
    Zone? zone,
  ) {
    final rocket = projectile.weapon == Armament.rocket;
    final backup = !projectile.owner.has(Zone.mount);
    if (wall != null) {
      wall.health = math.max(
        0,
        wall.health -
            (rocket
                ? 84
                : backup
                ? 8
                : 26),
      );
      if (!wall.intact) {
        wall.brokeAt = time;
        _event(
          CombatEvent(
            Cue.breach,
            at,
            weapon: projectile.weapon,
            direction: projectile.direction,
          ),
        );
      }
    }
    if (unit != null && zone != null) {
      _damage(
        unit,
        zone,
        rocket
            ? 39
            : backup
            ? 11
            : 26,
        at,
        projectile.direction,
        rocket,
      );
    } else if (rocket) {
      final enemy = projectile.owner.player ? rival : player;
      final distance = (ground(at) - enemy.position).distance;
      if (distance < 1.72 &&
          _firstCover(
                at + projectile.direction * .12,
                enemy.point(Zone.hull),
              ) ==
              null) {
        _damage(
          enemy,
          Zone.hull,
          27 * (1 - distance / 1.9),
          at,
          projectile.direction,
          true,
        );
      }
    }
    _event(
      CombatEvent(
        rocket ? Cue.blast : Cue.hit,
        at,
        mech: unit,
        zone: zone,
        direction: projectile.direction,
        weapon: projectile.weapon,
      ),
    );
  }

  void _damage(
    Mech unit,
    Zone zone,
    double damage,
    Vector3 at,
    Vector3 direction,
    bool rocket,
  ) {
    if (!unit.alive) return;
    unit.health = math.max(
      0,
      unit.health - damage * (zone == Zone.hull ? 1 : .49),
    );
    unit.lastHit = zone;
    unit.hitDirection = ground(direction);
    unit.reaction = rocket ? .36 : .24;
    unit.stagger = rocket ? .34 : .12;
    unit.velocity *= rocket ? .26 : .62;
    if (zone != Zone.hull && unit.has(zone)) {
      unit.integrity[zone] = math.max(0, unit.integrity[zone]! - damage);
      if (!unit.has(zone)) {
        unit.severed[zone] = time;
        _event(
          CombatEvent(
            Cue.sever,
            at,
            mech: unit,
            zone: zone,
            direction: direction,
          ),
        );
      }
    }
    if (!unit.alive) {
      _event(
        CombatEvent(
          Cue.blast,
          unit.point(Zone.hull),
          mech: unit,
          direction: direction,
        ),
      );
    }
  }

  void _event(CombatEvent event) {
    effects.add(event);
    contacts.add(event);
  }
}

double? sphereHit(Vector3 from, Vector3 to, Vector3 center, double radius) {
  final ray = to - from;
  final relative = from - center;
  final a = ray.length2;
  final b = relative.dot(ray);
  final c = relative.length2 - radius * radius;
  if (c <= 0) return 0;
  final discriminant = b * b - a * c;
  if (a <= 0 || discriminant < 0) return null;
  final t = (-b - math.sqrt(discriminant)) / a;
  return t >= 0 && t <= 1 ? t : null;
}

double? boxHit(
  Vector3 from,
  Vector3 to,
  Rect footprint,
  double bottom,
  double top,
) {
  double low = 0;
  double high = 1;
  final delta = to - from;
  for (final (origin, speed, min, max) in [
    (from.x, delta.x, footprint.left, footprint.right),
    (from.y, delta.y, bottom, top),
    (from.z, delta.z, footprint.top, footprint.bottom),
  ]) {
    if (speed.abs() < 1e-8) {
      if (origin < min || origin > max) return null;
      continue;
    }
    final a = (min - origin) / speed;
    final b = (max - origin) / speed;
    low = math.max(low, math.min(a, b));
    high = math.min(high, math.max(a, b));
    if (low > high) return null;
  }
  return low;
}
