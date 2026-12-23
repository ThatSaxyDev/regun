import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_scene/scene.dart';
import 'package:vector_math/vector_math.dart' as vm;

import 'duel.dart';

const brass = Color(0xffe3b879);
const friendly = Color(0xffa1cebf);
const hostile = Color(0xffe89b78);

class Yard {
  final Scene scene = Scene();
  final camera = OrthographicCamera(
    position: vm.Vector3(-4.6, 14.2, -18.4),
    target: vm.Vector3(0, .92, 0),
    projection: OrthographicProjection(
      size: const OrthographicSize.contain(19.2, 9.9),
      far: 85,
    ),
  );

  late final Node _assets;
  late final WalkerRig player;
  late final WalkerRig rival;
  final _walls = <Node>[];
  final _wreckage = <Node>[];
  final _wallFragments = <List<Node>>[];
  double zoom = 1;

  Future<void> load() async {
    await Scene.initializeStaticResources();
    _assets = await Node.fromGlbAsset(
      'assets/scene/saltline.glb',
      maxTextureSize: 1536,
    );
    scene.environmentIntensity = .92;
    scene.exposure = 1.74;
    scene.directionalLight = DirectionalLight(
      direction: vm.Vector3(-.48, -1.0, .34),
      color: vm.Vector3(1.0, .82, .60),
      intensity: 3.9,
      castsShadow: true,
      shadowCascadeCount: 2,
      shadowMapResolution: 1536,
      shadowMaxDistance: 53,
      shadowDepthBias: .008,
      shadowNormalBias: .016,
      shadowSoftness: .055,
      contactShadows: true,
      contactShadowDistance: .34,
      shadowAmbientStrength: .62,
    );
    instance('Surface', stationary: true);
    instance('Yard', stationary: true);
    player = WalkerRig(this, 'Player');
    rival = WalkerRig(this, 'Rival');
    for (var i = 0; i < 3; i++) {
      _walls.add(instance('Wall'));
      _wreckage.add(instance('Rubble'));
      _wallFragments.add(List.generate(5, (_) => instance('Rubble')));
    }
  }

  Node instance(String name, {bool stationary = false}) {
    final template = _assets.getChildByName(name)!;
    final model = template.clone()
      ..localTransform = template.globalTransform.clone();
    final socket = Node(name: name);
    if (stationary) {
      for (final child in model.children) {
        child.shadowStatic = true;
      }
    }
    socket.add(model);
    scene.add(socket);
    return socket;
  }

  void frame(Duel duel) {
    player.pose(duel.player, duel.time);
    rival.pose(duel.rival, duel.time);
    for (final (i, cover) in duel.cover.indexed) {
      final position = vm.Vector3(0, 0, cover.z);
      _walls[i]
        ..position = position
        ..visible = cover.intact;
      _wreckage[i]
        ..position = position
        ..visible = !cover.intact;
      for (final (j, chip) in _wallFragments[i].indexed) {
        final age = duel.time - cover.brokeAt;
        chip.visible = !cover.intact && age < .73;
        if (!chip.visible) continue;
        final t = age / .73;
        final angle = 2.4 * j + i;
        final spread = t * (.7 + j * .16);
        chip
          ..scale = vm.Vector3.all(.095 + j * .016)
          ..position =
              position +
              vm.Vector3(
                math.cos(angle) * spread,
                .12 + math.sin(t * math.pi) * (1.4 + j * .09),
                math.sin(angle) * spread,
              )
          ..rotation = vm.Quaternion.euler(j + t * 7, t * (j + 3), j * t);
      }
    }
  }

  void setZoom(double value) {
    zoom = value.clamp(.86, 1.46);
    camera.projection.size = OrthographicSize.contain(19.2 / zoom, 9.9 / zoom);
  }

  vm.Vector3? groundAt(Offset point, Size viewport) {
    final ray = camera.screenPointToRay(point, viewport);
    if (ray.direction.y.abs() < .0001) return null;
    final t = -ray.origin.y / ray.direction.y;
    return t < 0 ? null : ray.origin + ray.direction * t;
  }

  ({Zone? zone, Cover? wall}) pick(Offset point, Size viewport, Duel duel) {
    final ray = camera.screenPointToRay(point, viewport);
    final end = ray.origin + ray.direction * 87;
    double near = 2;
    Cover? obstacle;
    Zone? zone;
    for (final cover in duel.cover.where((cover) => cover.intact)) {
      final t = boxHit(ray.origin, end, cover.footprint, 0, 2.11);
      if (t != null && t < near) {
        obstacle = cover;
        near = t;
      }
    }
    for (final part in Zone.values.where(duel.rival.has)) {
      final t = sphereHit(
        ray.origin,
        end,
        duel.rival.point(part),
        part == Zone.hull
            ? .77
            : part == Zone.mount
            ? .32
            : .35,
      );
      if (t != null && t < near) {
        obstacle = null;
        zone = part;
        near = t;
      }
    }
    return (zone: zone, wall: obstacle);
  }
}

class WalkerRig {
  WalkerRig(Yard yard, String team) {
    hull = yard.instance('${team}Hull');
    waist = yard.instance('Pelvis');
    cannon = yard.instance('Cannon');
    rockets = yard.instance('Rocket');
    fallenMount = yard.instance('Cannon')..visible = false;
    for (var i = 0; i < 2; i++) {
      thighs.add(yard.instance('${team}Upper'));
      shins.add(yard.instance('${team}Lower'));
      soles.add(yard.instance('${team}Foot'));
    }
  }

  late final Node hull, waist, cannon, rockets, fallenMount;
  final thighs = <Node>[];
  final shins = <Node>[];
  final soles = <Node>[];

  vm.Quaternion yaw(double angle) =>
      vm.Quaternion.axisAngle(vm.Vector3(0, 1, 0), angle);

  void pose(Mech mech, double clock) {
    final fallen = mech.alive ? 0.0 : (mech.wreckAge / .85).clamp(0.0, 1.0);
    final fall = fallen * (2 - fallen);
    final jolt = mech.reaction * math.sin(mech.reaction * 10);
    final recoil = mech.recoil;
    final limp =
        (mech.has(Zone.leftLeg) ? 0.0 : .17) -
        (mech.has(Zone.rightLeg) ? 0.0 : .17);
    final chest =
        mech.position +
        mech.hitDirection * (jolt * .61) -
        heading(mech.turretYaw) * (recoil * .34);
    final elevation = mech.hipHeight * (1 - fall * .77);
    final stepBob = mech.feet.fold(0.0, (sum, foot) => sum + foot.lift);
    final spine = vm.Quaternion.euler(
      mech.turretYaw + jolt * .24,
      -.14 * recoil + fall * 1.02,
      limp + jolt * .61 + fall * .19,
    );
    waist
      ..position = world(mech.position, elevation)
      ..rotation = vm.Quaternion.euler(mech.yaw, fall * .85, limp);
    hull
      ..position = world(chest, elevation + .21 + stepBob * .18)
      ..rotation = spine;
    final weapon = mech.committedWeapon ?? mech.armament;
    final pivot =
        mech.pivot - world(heading(mech.turretYaw) * (recoil * .61), 0);
    pivot.y *= 1 - fall * .77;
    final gunRotation =
        yaw(mech.turretYaw) *
        vm.Quaternion.axisAngle(
          vm.Vector3(1, 0, 0),
          -mech.turretPitch - recoil * .20 + fall * .84,
        );
    cannon
      ..visible = weapon == Armament.cannon || !mech.has(Zone.mount)
      ..position = pivot
      ..rotation = gunRotation
      ..scale = vm.Vector3.all(mech.has(Zone.mount) ? 1.0 : .31);
    rockets
      ..visible = weapon == Armament.rocket && mech.has(Zone.mount)
      ..position = pivot
      ..rotation = gunRotation;
    fallenMount.visible = !mech.has(Zone.mount);
    if (fallenMount.visible) {
      final t = ((clock - mech.severed[Zone.mount]!) / .62).clamp(0.0, 1.0);
      final at = mech.point(Zone.mount);
      final origin = _detachmentOrigin(mech, Zone.mount, at);
      fallenMount
        ..position =
            origin +
            vm.Vector3(
              mech.hitDirection.dx * t * .92,
              -origin.y * t + .12 * t + math.sin(t * math.pi) * .7,
              mech.hitDirection.dy * t * .92,
            )
        ..rotation = vm.Quaternion.euler(
          mech.turretYaw + t * 2.6,
          t * .72,
          t * 1.14,
        );
    }
    for (var i = 0; i < 2; i++) {
      final side = i == 0 ? -1.0 : 1.0;
      final zone = i == 0 ? Zone.leftLeg : Zone.rightLeg;
      final foot = mech.feet[i];
      final hip = world(
        mech.position + sideOf(mech.yaw) * (side * .49),
        elevation - .07,
      );
      final ankle = world(foot.position, footHeight + foot.lift);
      if (mech.has(zone)) {
        final knee = _knee(
          hip,
          ankle,
          heading(mech.yaw),
          sideOf(mech.yaw) * side,
        );
        _segment(thighs[i], hip, knee, upperLength, mech.yaw);
        _segment(shins[i], knee, ankle, lowerLength, mech.yaw);
        soles[i]
          ..position = ankle
          ..rotation = yaw(foot.contactYaw);
      } else {
        final t = ((clock - mech.severed[zone]!) / .55).clamp(0.0, 1.0);
        final stump = hip + world(sideOf(mech.yaw) * (side * .14), -.49);
        _segment(thighs[i], hip, stump, upperLength, mech.yaw);
        final origin = _detachmentOrigin(mech, zone, ankle);
        final eject =
            mech.hitDirection * (t * .68) + sideOf(mech.yaw) * (side * t * .58);
        final landed = origin + world(eject, math.sin(t * math.pi) * .58);
        shins[i]
          ..position = landed + vm.Vector3(0, .57 - t * .44, 0)
          ..scale = vm.Vector3.all(1)
          ..rotation = vm.Quaternion.euler(
            foot.contactYaw + t * 1.2,
            t * 1.92,
            t * 1.1,
          );
        soles[i]
          ..position = landed + world(eject * .40, 0)
          ..rotation = vm.Quaternion.euler(
            foot.contactYaw - t * 1.6,
            t * .23,
            t * .46,
          );
      }
    }
  }

  Mech? _last;
  final _origins = <Zone, vm.Vector3>{};

  vm.Vector3 _detachmentOrigin(Mech mech, Zone zone, vm.Vector3 point) {
    if (!identical(_last, mech)) {
      _last = mech;
      _origins.clear();
    }
    return _origins.putIfAbsent(zone, point.clone);
  }

  vm.Vector3 _knee(
    vm.Vector3 hip,
    vm.Vector3 foot,
    Offset facing,
    Offset outside,
  ) {
    final delta = foot - hip;
    final length = delta.length.clamp(.23, upperLength + lowerLength - .0001);
    final axis = delta.normalized();
    final guide = world(facing + outside * .17, 0);
    final plane = (guide - axis * guide.dot(axis)).normalized();
    final along =
        (upperLength * upperLength -
            lowerLength * lowerLength +
            length * length) /
        (2 * length);
    final depth = math.sqrt(
      math.max(0, upperLength * upperLength - along * along),
    );
    return hip + axis * along + plane * depth;
  }

  void _segment(
    Node part,
    vm.Vector3 from,
    vm.Vector3 to,
    double length,
    double direction,
  ) {
    final localDown = vm.Vector3(0, -1, 0);
    final bodyYaw = yaw(direction);
    final delta = to - from;
    final rotate = vm.Quaternion.fromTwoVectors(localDown, delta.normalized());
    part
      ..position = from
      ..rotation = rotate * bodyYaw
      ..scale = vm.Vector3(1, (delta.length / length).clamp(.56, 1.12), 1);
  }
}

class BattleMarks extends CustomPainter {
  BattleMarks(this.yard, this.duel, this.clock, {required Listenable repaint})
    : super(repaint: repaint);
  final Yard yard;
  final Duel Function() duel;
  final double Function() clock;

  @override
  void paint(Canvas canvas, Size size) {
    final battle = duel();
    Offset? at(vm.Vector3 point) => yard.camera.worldToScreen(point, size);
    for (final mech in [battle.player, battle.rival]) {
      if (!mech.alive) continue;
      final anchor = at(world(mech.position, mech.hipHeight + 1.21));
      if (anchor == null) continue;
      final color = mech.player ? friendly : hostile;
      final gauge = Rect.fromCenter(center: anchor, width: 38, height: 3);
      canvas.drawRect(
        gauge.inflate(1.4),
        Paint()..color = const Color(0xde191a17),
      );
      canvas.drawRect(
        Rect.fromLTWH(
          gauge.left,
          gauge.top,
          gauge.width * mech.health / 140,
          3,
        ),
        Paint()..color = color,
      );
      if (mech.bracing) {
        final cue = anchor + const Offset(0, -10);
        canvas.drawCircle(cue, 4, Paint()..color = const Color(0xFF2C231B));
        canvas.drawCircle(
          cue,
          2.4,
          Paint()
            ..color = brass.withValues(
              alpha: .69 + .3 * math.sin(mech.windup * 13).abs(),
            ),
        );
      }
    }
    final wall = battle.player.aimCover;
    final aimZone = battle.player.aimZone;
    final target = battle.player.lockOpponent
        ? battle.rival.point(battle.rival.has(aimZone) ? aimZone : Zone.hull)
        : wall != null && wall.intact
        ? vm.Vector3(0, 1.24, wall.z)
        : null;
    final targetScreen = target == null ? null : at(target);
    if (targetScreen case final center?) {
      final color = battle.player.lockOpponent ? hostile : brass;
      final d = 9.0;
      final paint = Paint()
        ..color = color
        ..strokeWidth = 1.2;
      for (final x in [-1, 1]) {
        for (final y in [-1, 1]) {
          final corner = center + Offset(x * d, y * d);
          canvas.drawLine(corner, corner - Offset(x * 4, 0), paint);
          canvas.drawLine(corner, corner - Offset(0, y * 4), paint);
        }
      }
    }
    final goal = battle.player.goal;
    final goalScreen = goal == null ? null : at(world(goal, .04));
    if (goalScreen case final marker?) {
      final pulse = 1 + math.sin(clock() * 4) * .1;
      canvas.drawOval(
        Rect.fromCenter(center: marker, width: 20 * pulse, height: 10 * pulse),
        Paint()
          ..color = friendly.withValues(alpha: .73)
          ..strokeWidth = 1.4
          ..style = PaintingStyle.stroke,
      );
      canvas.drawCircle(marker, 1.8, Paint()..color = friendly);
    }

    for (final projectile in battle.projectiles) {
      final position = at(projectile.position);
      final start = at(
        projectile.position -
            projectile.direction *
                (projectile.weapon == Armament.rocket ? .45 : 1.26),
      );
      if (position == null || start == null) continue;
      final rocket = projectile.weapon == Armament.rocket;
      if (rocket) {
        for (var i = 8; i > 0; i--) {
          final w = math.min(i * .32, projectile.traveled);
          final puff = at(
            projectile.position -
                projectile.direction * w +
                vm.Vector3(0, i * .028, 0),
          );
          if (puff != null) {
            _smoke(canvas, puff, 2 + i * .8, (.38 - i * .035).clamp(.05, .38));
          }
        }
      }
      canvas.drawLine(
        start,
        position,
        Paint()
          ..color = const Color(0xfff4b56b)
          ..strokeWidth = rocket ? 6 : 3.3
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3),
      );
      canvas.drawLine(
        start,
        position,
        Paint()
          ..color = const Color(0xffffe1a3)
          ..strokeWidth = rocket ? 3.3 : 1.5
          ..strokeCap = StrokeCap.round,
      );
    }
    for (final event in battle.effects) {
      final mark = at(event.point);
      if (mark == null) continue;
      switch (event.cue) {
        case Cue.foot:
          if (event.age >= .60) continue;
          for (var i = 0; i < 4; i++) {
            final theta = i * 2.4 + event.point.x;
            final t = event.age / .60;
            final drift = Offset(
              math.cos(theta) * 13 * t,
              math.sin(theta) * 6 * t - 3 * t,
            );
            _smoke(
              canvas,
              mark + drift,
              3 + t * 5,
              (1 - t) * .19,
              color: const Color(0xffaa9676),
            );
          }
        case Cue.shot:
          if (event.age >= .15) continue;
          final fade = 1 - event.age / .15;
          final rocket = event.weapon == Armament.rocket;
          final tip =
              at(event.point + event.direction * (rocket ? .44 : .65)) ?? mark;
          canvas.drawLine(
            mark,
            tip,
            Paint()
              ..color = const Color(0xffffb550).withValues(alpha: fade)
              ..strokeWidth = 14 * fade
              ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6),
          );
          canvas.drawCircle(
            mark,
            5.5 * fade,
            Paint()..color = const Color(0xffffeca7).withValues(alpha: fade),
          );
        case Cue.hit:
        case Cue.blast:
        case Cue.breach:
        case Cue.sever:
          final heavy = event.cue != Cue.hit;
          final t = event.age;
          final radius = heavy ? 35.0 : 16.0;
          if (t < .11) {
            final fade = 1 - t / .11;
            canvas.drawCircle(
              mark,
              radius * .50 * fade,
              Paint()
                ..color = const Color(0xffffc575).withValues(alpha: fade * .9)
                ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
            );
          }
          if (t < .43) {
            final fade = 1 - t / .43;
            for (var n = 0; n < (heavy ? 15 : 8); n++) {
              final angle = 2.4 * n + event.point.z * 4;
              final vector = Offset(math.cos(angle), math.sin(angle) * .65);
              final travel = (1 - fade) * radius * (.53 + .23 * (n % 5));
              final drop = Offset(0, travel * travel * .011);
              canvas.drawLine(
                mark + vector * travel + drop,
                mark + vector * (travel + fade * 7) + drop,
                Paint()
                  ..color = const Color(0xffffbd75).withValues(alpha: fade)
                  ..strokeWidth = n.isEven ? 1.8 : 1,
              );
            }
          }
          if (heavy || t < .36) {
            final life = heavy ? 2.19 : .38;
            final smoke = (t / life).clamp(0.0, 1.0);
            for (var i = 0; i < (heavy ? 7 : 3); i++) {
              final angle = 2.4 * i + event.point.x;
              final point =
                  mark +
                  Offset(
                    math.cos(angle) * radius * smoke * .63 - smoke * 19,
                    math.sin(angle) * radius * smoke * .52 -
                        smoke * (33 + i * 2),
                  );
              _smoke(
                canvas,
                point,
                radius * (.19 + smoke * .43),
                (1 - smoke) * (heavy ? .62 : .28),
              );
            }
          }
      }
    }
  }

  void _smoke(
    Canvas canvas,
    Offset point,
    double radius,
    double opacity, {
    Color color = const Color(0xff4b4237),
  }) {
    final shader = RadialGradient(
      colors: [
        color.withValues(alpha: opacity),
        color.withValues(alpha: opacity * .62),
        color.withValues(alpha: 0),
      ],
      stops: const [0, .47, 1],
    ).createShader(Rect.fromCircle(center: point, radius: radius));
    canvas.drawCircle(point, radius, Paint()..shader = shader);
  }

  @override
  bool shouldRepaint(BattleMarks oldDelegate) => false;
}
