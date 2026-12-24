import { _decorator, Camera, Component, game, Game, profiler, Vec2, Vec3 } from 'cc';
import { PhysicsTable, Ball } from './gameplay/PhysicsTable';
import { ShotController } from './gameplay/ShotController';
import { GameManager } from './core/GameManager';
import { WaveManager } from './gameplay/WaveManager';
import { Panels } from './ui/Panels';
import { Feedback } from './ui/Feedback';
import { predict } from './gameplay/AimPredictor';
import { Hud } from './ui/Hud';
import { TableCamera } from './ui/TableCamera';
import { MiniMap } from './ui/MiniMap';
import { TableArt } from './ui/TableArt';

const { ccclass } = _decorator;

@ccclass('TableGame')
export class TableGame extends Component {
    private table!: PhysicsTable;
    private art!: TableArt;
    private cue!: Ball;
    private shot!: ShotController;
    private hud!: Hud;
    private rig!: TableCamera;
    private map!: MiniMap;
    private ready = false;
    private hidden = false;
    private clock = 0;
    private session!: GameManager;
    private panels!: Panels;
    private feedback!: Feedback;

    onLoad() {
        const scene = this.node.scene;
        const camera = scene.getComponentInChildren(Camera)!;
        this.table = new PhysicsTable(scene.children);
        this.rig = new TableCamera(camera);
        this.hud = new Hud(scene, camera);
        this.art = new TableArt(this.node);
        this.shot = new ShotController(camera, () => this.cue.position, () => this.ready && !this.hidden && this.session.canAim,
            impulse => this.session.fire(impulse), p => this.action(p));
    }

    async start() {
        profiler.hideStats();
        await this.art.init();
        if (!this.isValid) return;
        this.hud.mount(this.art.atlas);
        const pool = new WaveManager(this.table, this.art, this.node);
        this.cue = pool.cue;
        this.session = new GameManager(this.table, pool);
        this.rig.reset(this.cue);
        this.map = new MiniMap(this.hud, this.table.geometry);
        this.panels = new Panels(this.hud, this.art.detail);
        this.feedback = new Feedback(this.hud);
        this.ready = true;
        console.log('RageBreak ready', this.table.active.length, this.table.geometry.holes.length);
    }

    onEnable() {
        this.shot.enable();
        game.on(Game.EVENT_HIDE, this.hide, this);
        game.on(Game.EVENT_SHOW, this.show, this);
    }

    onDisable() {
        this.shot.disable();
        game.off(Game.EVENT_HIDE, this.hide, this);
        game.off(Game.EVENT_SHOW, this.show, this);
    }

    onDestroy() {
        this.table.dispose();
        this.panels?.dispose();
        this.hud.dispose();
        this.art.dispose();
    }

    private hide() {
        this.hidden = true;
        this.shot.reset();
        this.hud.clearAim();
    }

    private show() { this.hidden = false; }

    private action(point: Vec2) {
        if (!this.ready || this.hidden) return true;
        if (this.session.phase === 'play') {
            const target = this.map.locate(this.hud.local(point));
            if (target) {
                if (this.session.canAim) this.rig.face(this.cue, target.x, target.z);
                return true;
            }
        }
        const previous = this.session.battle;
        const consumed = this.panels.tap(point, this.session);
        if (previous !== this.session.battle) {
            this.art.reset();
            this.rig.reset(this.cue);
        }
        return consumed;
    }

    update(dt: number) {
        if (!this.ready || this.hidden) return;
        if (this.hud.resize()) this.shot.reset();
        const session = this.session;
        this.clock += dt;
        session.update(dt, this.shot.simulationTime(dt));
        const battle = session.battle;
        if (session.phase !== 'play') this.shot.reset();
        const locked = this.shot.finger !== null || session.phase !== 'play';
        this.rig.update(dt, this.cue, battle.moving, locked);
        const path = session.canAim && this.shot.power ? predict(this.table.geometry, this.cue.position,
            this.shot.direction, this.table.active.filter(b => b !== this.cue).map(b => b.position)) : [];
        if (session.canAim) this.hud.guide(path, this.cue, this.clock);
        else this.hud.clearAim();
        this.map.draw(this.table.active, this.cue, this.rig.forward, path);
        const tip = !battle.shotId && session.phase === 'play' ? '向后拖动击球  ·  点小地图转向' : '';
        this.hud.status(battle.hp, session.wave + 1, battle.level, battle.xp, battle.combo, tip,
            this.shot.power, session.pool.count, battle.skills.levels);
        for (const event of battle.events) {
            if (event.kind === 'hit' || event.kind === 'hurt') this.art.flash(event.target);
            if (event.kind === 'sink') this.art.sink(event.point, event.number);
        }
        const visualDt = session.phase === 'pause' ? 0 : dt;
        this.feedback.draw(visualDt, session, this.table.active);
        this.art.update(visualDt, this.cue, this.shot, battle.moving, this.rig.camera);
        this.panels.draw(session);
    }
}
