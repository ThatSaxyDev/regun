import 'dart:async';
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_scene/scene.dart';

import 'duel.dart';
import 'yard.dart';

const base = Color(0xff191c19);
const iron = Color(0xff252822);
const seam = Color(0xff454a3e);
const parchment = Color(0xfff3ebd4);
const muted = Color(0xffaeb2a3);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (kIsWeb) await BrowserContextMenu.disableContextMenu();
  runApp(
    MaterialApp(
      title: 'Iron Meridian · Duel',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: base,
        colorScheme: const ColorScheme.dark(
          primary: brass,
          surface: iron,
          onSurface: parchment,
        ),
      ),
      home: const DuelScreen(),
    ),
  );
}

/// Cheap cinematic grade: dust haze from the light side plus a vignette.
class _Grade extends CustomPainter {
  const _Grade();

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.drawRect(
      rect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0x1a46543f), Color(0x00000000), Color(0x2a100f08)],
          stops: [0, .42, 1],
        ).createShader(rect),
    );
    canvas.drawRect(
      rect,
      Paint()
        ..shader = const RadialGradient(
          radius: .92,
          colors: [Color(0x00000000), Color(0x3a0b0c08)],
          stops: [.48, 1],
        ).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(covariant _Grade oldDelegate) => false;
}

class DuelScreen extends StatefulWidget {
  const DuelScreen({super.key});

  @override
  State<DuelScreen> createState() => _DuelScreenState();
}

class _DuelScreenState extends State<DuelScreen> with WidgetsBindingObserver {
  final yard = Yard();
  Duel duel = Duel();
  final paint = ValueNotifier<double>(0);
  final focus = FocusNode();
  final effectsAudio = DuelAudio();
  late final Future<void> load;
  late final Widget sceneView;
  late final BattleMarks marks;
  double accumulator = 0;
  double hudTick = 0;
  double clock = 0;
  bool showControls = false;
  bool ready = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load = _load();
    sceneView = SceneView(
      yard.scene,
      camera: yard.camera,
      onTick: _tick,
      maxFrameRate: 60,
    );
    marks = BattleMarks(yard, () => duel, () => clock, repaint: paint);
  }

  Future<void> _load() async {
    await yard.load();
    if (!mounted) {
      yard.scene.dispose();
      return;
    }
    yard.frame(duel);
    ready = true;
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.hidden ||
        state == AppLifecycleState.paused) {
      if (duel.started && !duel.finished) setState(() => duel.paused = true);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    focus.dispose();
    paint.dispose();
    unawaited(effectsAudio.dispose());
    if (ready) yard.scene.dispose();
    super.dispose();
  }

  void _tick(Duration elapsed, double delta) {
    if (!mounted || !ready) return;
    clock = elapsed.inMilliseconds / 1000;
    accumulator += math.min(.067, delta);
    while (accumulator >= 1 / 120) {
      if (!showControls) duel.tick(1 / 120);
      accumulator -= 1 / 120;
    }
    for (final event in duel.contacts) {
      effectsAudio.play(event);
    }
    duel.contacts.clear();
    yard.frame(duel);
    paint.value = clock;
    hudTick += delta;
    if (hudTick >= .085) {
      hudTick = 0;
      setState(() {});
    }
  }

  void _act(VoidCallback change) {
    if (!ready) return;
    focus.requestFocus();
    unawaited(effectsAudio.prepare());
    setState(change);
  }

  void _reset() {
    duel = Duel();
    accumulator = 0;
    showControls = false;
    yard.setZoom(1);
    yard.frame(duel);
  }

  void _pointer(PointerDownEvent event, Size viewport) {
    if (event.buttons != kPrimaryMouseButton &&
        event.buttons != kSecondaryMouseButton) {
      return;
    }
    _act(() {
      if (event.buttons == kPrimaryMouseButton) {
        final target = yard.pick(event.localPosition, viewport, duel);
        if (target.zone != null || target.wall != null) {
          duel.aimAt(zone: target.zone, wall: target.wall);
          return;
        }
      }
      final position = yard.groundAt(event.localPosition, viewport);
      if (position != null) duel.move(ground(position));
    });
  }

  void _cycleZone() {
    final available = Zone.values.where(duel.rival.has).toList();
    final current = duel.player.lockOpponent
        ? available.indexOf(duel.player.aimZone)
        : -1;
    duel.aimAt(zone: available[(current + 1) % available.length]);
  }

  KeyEventResult _key(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent || !ready) return KeyEventResult.ignored;
    final key = event.logicalKey;
    if (key == LogicalKeyboardKey.escape) {
      if (showControls) {
        _act(() => showControls = false);
      } else if (!duel.finished) {
        _act(() => duel.paused = !duel.paused);
      }
    } else if (key == LogicalKeyboardKey.keyR) {
      _act(_reset);
    } else if (showControls) {
      return KeyEventResult.ignored;
    } else if (key == LogicalKeyboardKey.space ||
        key == LogicalKeyboardKey.keyF) {
      _act(() => duel.setAutoFire(true));
    } else if (key == LogicalKeyboardKey.keyH) {
      _act(() => duel.setAutoFire(false));
    } else if (key == LogicalKeyboardKey.digit1) {
      _act(() => duel.use(Armament.cannon));
    } else if (key == LogicalKeyboardKey.digit2) {
      _act(() => duel.use(Armament.rocket));
    } else if (key == LogicalKeyboardKey.tab) {
      _act(_cycleZone);
    } else {
      return KeyEventResult.ignored;
    }
    return KeyEventResult.handled;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Focus(
          autofocus: true,
          focusNode: focus,
          onKeyEvent: _key,
          child: FutureBuilder<void>(
            future: load,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(
                      'The 3D yard could not load.\n${snapshot.error}',
                      textAlign: TextAlign.center,
                    ),
                  ),
                );
              }
              if (!ready) {
                return const Center(child: Text('Loading Saltline rail yard…'));
              }
              return Column(
                children: [
                  _header(),
                  Expanded(
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final size = constraints.biggest;
                        return Stack(
                          fit: StackFit.expand,
                          children: [
                            sceneView,
                            const IgnorePointer(
                              child: CustomPaint(painter: _Grade()),
                            ),
                            IgnorePointer(child: CustomPaint(painter: marks)),
                            MouseRegion(
                              cursor: SystemMouseCursors.precise,
                              child: Listener(
                                behavior: HitTestBehavior.opaque,
                                onPointerDown: (event) => _pointer(event, size),
                                onPointerSignal: (event) {
                                  if (event is PointerScrollEvent &&
                                      !showControls) {
                                    yard.setZoom(
                                      yard.zoom *
                                          math.exp(-event.scrollDelta.dy / 590),
                                    );
                                  }
                                },
                              ),
                            ),
                            if (!duel.started && !showControls && !duel.paused)
                              const Positioned(
                                bottom: 18,
                                left: 18,
                                right: 18,
                                child: IgnorePointer(
                                  child: Align(
                                    alignment: Alignment.bottomCenter,
                                    child: _FieldNote(
                                      'Click ground to move. Click a target to aim.',
                                    ),
                                  ),
                                ),
                              ),
                            if (showControls || duel.paused || duel.finished)
                              _overlay(),
                          ],
                        );
                      },
                    ),
                  ),
                  _deck(),
                ],
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _header() => Container(
    padding: const EdgeInsets.symmetric(horizontal: 16),
    height: 61,
    decoration: const BoxDecoration(
      color: iron,
      border: Border(bottom: BorderSide(color: seam)),
    ),
    child: Row(
      children: [
        Container(
          width: 24,
          height: 25,
          decoration: BoxDecoration(border: Border.all(color: brass)),
          child: const Icon(Icons.change_history, size: 17, color: brass),
        ),
        const SizedBox(width: 11),
        const Expanded(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _Small('IRON MERIDIAN', color: parchment, size: 15, spacing: 2.5),
              SizedBox(height: 3),
              _Small('SALTLINE RAIL YARD', spacing: 1.9, size: 9),
            ],
          ),
        ),
        if (MediaQuery.sizeOf(context).width > 590) ...[
          _Small(duel.started ? _clockLabel() : 'STANDBY', color: brass),
          const SizedBox(width: 15),
        ],
        _Command(effectsAudio.muted ? 'Sound off' : 'Sound on', () {
          _act(() => effectsAudio.muted = !effectsAudio.muted);
        }),
        const SizedBox(width: 6),
        _Command('Controls', () => _act(() => showControls = !showControls)),
        const SizedBox(width: 6),
        _Command('Reset', () => _act(_reset)),
      ],
    ),
  );

  String _clockLabel() {
    final seconds = duel.time.floor();
    return '${(seconds ~/ 60).toString().padLeft(2, '0')}:${(seconds % 60).toString().padLeft(2, '0')}';
  }

  Widget _deck() {
    final player = duel.player;
    final wall = player.aimCover;
    final status = !duel.autoFire
        ? 'HOLDING FIRE'
        : player.bracing
        ? 'BRACING'
        : player.stagger > 0
        ? 'STAGGERED'
        : player.cooldown > 0
        ? 'CYCLE  ${player.cooldown.toStringAsFixed(1)}S'
        : duel.playerShotBlocked
        ? 'BLOCKED BY COVER'
        : 'READY';
    final aimZone = duel.rival.has(player.aimZone) ? player.aimZone : Zone.hull;
    final aim = wall != null && wall.intact
        ? 'Cover · ${wall.health.ceil()} integrity'
        : player.lockOpponent
        ? 'Target · ${_zone(aimZone)}'
        : 'Auto target · Hull';
    final weapons = Column(
      mainAxisAlignment: MainAxisAlignment.center,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(child: _Small(aim.toUpperCase(), color: brass, size: 9)),
            _Small(status, color: player.bracing ? brass : muted, size: 8),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 5,
          runSpacing: 4,
          children: [
            _Command(
              'Cannon  1',
              () => _act(() => duel.use(Armament.cannon)),
              selected: player.armament == Armament.cannon,
            ),
            _Command(
              'Rockets  2',
              player.has(Zone.mount)
                  ? () => _act(() => duel.use(Armament.rocket))
                  : null,
              selected:
                  player.armament == Armament.rocket && player.has(Zone.mount),
            ),
            _Command(
              duel.autoFire ? 'Hold fire  H' : 'Resume fire  F',
              duel.finished || duel.paused || showControls
                  ? null
                  : () => _act(() => duel.setAutoFire(!duel.autoFire)),
              selected: !duel.autoFire,
            ),
          ],
        ),
      ],
    );
    final narrow = MediaQuery.sizeOf(context).width < 755;
    final teams = [
      Expanded(child: _MechStatus('YOUR WALKER', player, friendly)),
      Expanded(child: _MechStatus('AI WALKER', duel.rival, hostile)),
    ];
    return Container(
      decoration: const BoxDecoration(
        color: iron,
        border: Border(top: BorderSide(color: seam)),
      ),
      padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
      child: narrow
          ? Column(
              children: [
                Row(children: [teams[0], const SizedBox(width: 16), teams[1]]),
                const SizedBox(height: 13),
                weapons,
              ],
            )
          : Row(
              children: [
                teams[0],
                const SizedBox(width: 30),
                Expanded(flex: 2, child: weapons),
                const SizedBox(width: 30),
                teams[1],
              ],
            ),
    );
  }

  Widget _overlay() {
    final result = duel.finished;
    final title = showControls
        ? 'FIELD CONTROLS'
        : result
        ? (duel.player.alive ? 'RIVAL DISABLED' : 'WALKER LOST')
        : 'DUEL PAUSED';
    return ColoredBox(
      color: const Color(0xb7161814),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: SingleChildScrollView(
            child: Container(
              width: 382,
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: iron,
                border: Border.all(color: seam),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _Small(title, color: brass, size: 17, spacing: 2.2),
                  if (showControls) ...[
                    const SizedBox(height: 12),
                    const Text(
                      'Click open ground to move. Right-click always moves. Click an enemy part or wall to aim. Tab cycles through enemy parts.\n\n'
                      'The walker fires automatically when it has a clear shot. H holds fire. F or Space resumes. 1 selects the cannon, 2 selects rockets.\n\n'
                      'Scroll to zoom. Esc pauses. R resets.',
                      style: TextStyle(
                        color: parchment,
                        fontSize: 13,
                        height: 1.45,
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  _Command(
                    showControls
                        ? 'Close'
                        : result
                        ? 'Rematch'
                        : 'Resume',
                    () => _act(
                      showControls
                          ? () => showControls = false
                          : result
                          ? _reset
                          : () => duel.paused = false,
                    ),
                    selected: true,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

String _zone(Zone zone) => switch (zone) {
  Zone.hull => 'Hull',
  Zone.leftLeg => 'Left leg',
  Zone.rightLeg => 'Right leg',
  Zone.mount => 'Weapon mount',
};

class _MechStatus extends StatelessWidget {
  const _MechStatus(this.title, this.mech, this.color);
  final String title;
  final Mech mech;
  final Color color;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Row(
        children: [
          _Small(title, size: 10, color: color),
          const Spacer(),
          _Small('${mech.health.ceil()} / 140', size: 9, color: parchment),
        ],
      ),
      const SizedBox(height: 6),
      LinearProgressIndicator(
        value: mech.health / 140,
        minHeight: 4,
        color: color,
        backgroundColor: seam,
      ),
      const SizedBox(height: 7),
      Row(
        children: [
          for (final (zone, text) in [
            (Zone.leftLeg, 'L LEG'),
            (Zone.rightLeg, 'R LEG'),
            (Zone.mount, 'MOUNT'),
          ])
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: _Small(
                mech.has(zone) ? text : '$text ×',
                color: !mech.has(zone)
                    ? hostile
                    : mech.integrity[zone]! < 24
                    ? brass
                    : muted,
                size: 8,
              ),
            ),
        ],
      ),
    ],
  );
}

class _FieldNote extends StatelessWidget {
  const _FieldNote(this.copy);
  final String copy;
  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      color: const Color(0xe7242921),
      border: Border.all(color: seam),
    ),
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    child: Text(
      copy,
      textAlign: TextAlign.center,
      style: const TextStyle(fontSize: 12, color: parchment),
    ),
  );
}

class _Small extends StatelessWidget {
  const _Small(
    this.copy, {
    this.color = muted,
    this.size = 11,
    this.spacing = 1.2,
  });
  final String copy;
  final Color color;
  final double size, spacing;
  @override
  Widget build(BuildContext context) => Text(
    copy,
    overflow: TextOverflow.ellipsis,
    style: TextStyle(
      fontSize: size,
      color: color,
      fontWeight: FontWeight.w800,
      letterSpacing: spacing,
    ),
  );
}

class _Command extends StatelessWidget {
  const _Command(this.label, this.onPressed, {this.selected = false});
  final String label;
  final VoidCallback? onPressed;
  final bool selected;
  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: onPressed,
    style: TextButton.styleFrom(
      foregroundColor: selected ? brass : parchment,
      backgroundColor: selected ? const Color(0xff393125) : base,
      disabledForegroundColor: const Color(0xff707267),
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      minimumSize: const Size(0, 30),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      shape: const RoundedRectangleBorder(),
      side: BorderSide(color: selected ? const Color(0xff806747) : seam),
      textStyle: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
    ),
    child: Text(label),
  );
}

class DuelAudio {
  bool muted = false;
  bool _closed = false;
  Future<void>? _warm;
  final _pools = <String, AudioPool>{};
  int _foot = 0;

  Future<void> prepare() => _warm ??= Future.wait([
    for (final name in [
      'foot-a',
      'foot-b',
      'cannon',
      'rocket',
      'steel',
      'blast',
    ])
      _preload(name),
  ]);

  Future<void> _preload(String name) async {
    try {
      final pool = await AudioPool.createFromAsset(
        path: 'audio/$name.wav',
        maxPlayers: 3,
      );
      if (_closed) {
        await pool.dispose();
      } else {
        _pools[name] = pool;
      }
    } catch (error) {
      debugPrint('Duel audio unavailable for $name: $error');
    }
  }

  void play(CombatEvent event) {
    if (muted) return;
    final (name, volume) = switch (event.cue) {
      Cue.foot => (_foot++ % 2 == 0 ? 'foot-a' : 'foot-b', .23),
      Cue.shot => (event.weapon == Armament.rocket ? 'rocket' : 'cannon', .66),
      Cue.hit => ('steel', .42),
      Cue.blast => ('blast', .62),
      Cue.sever => ('steel', .55),
      Cue.breach => ('blast', .33),
    };
    final pool = _pools[name];
    if (pool != null) {
      unawaited(
        pool
            .start(volume: volume)
            .then<void>(
              (_) {},
              onError: (Object error) {
                debugPrint('Duel audio playback failed: $error');
              },
            ),
      );
    }
  }

  Future<void> dispose() async {
    _closed = true;
    await Future.wait(_pools.values.map((pool) => pool.dispose()));
    _pools.clear();
  }
}
