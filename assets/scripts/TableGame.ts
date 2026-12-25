import { _decorator, Camera, Component, director, Director, game, Game, profiler, sys, Vec2 } from 'cc';
import { PhysicsTable, Ball } from './gameplay/PhysicsTable';
import { ShotController } from './gameplay/ShotController';
import { GameManager } from './core/GameManager';
import { WaveManager } from './gameplay/WaveManager';
import { Panels } from './ui/Panels';
import { DressingRoom } from './ui/DressingRoom';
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
    private room!: DressingRoom;
    private feedback!: Feedback;

    onLoad() {
        const scene = this.node.scene;
        const camera = scene.getComponentInChildren(Camera)!;
        this.table = new PhysicsTable(scene.children);
        this.rig = new TableCamera(camera);
        this.hud = new Hud(scene, camera);
        this.art = new TableArt(this.node);
        this.shot = new ShotController(camera, () => this.cue.position, () => this.ready && !this.hidden && this.session.canAim,
            () => {
                const battle = this.session.battle;
                battle.retake();
                // Keep this gesture's camera mode even if rage expires mid-drag.
                return battle.raging;
            }, impulse => this.session.fire(impulse), p => this.action(p));
    }

    async start() {
        profiler.hideStats();
        try {
            await this.art.init();
        } catch (error) {
            this.notifyPage('error');
            throw error;
        }
        if (!this.isValid) return;
        this.hud.mount(this.art.atlas);
        const pool = new WaveManager(this.table, this.art, this.node);
        this.cue = pool.cue;
        this.session = new GameManager(this.table, pool);
        this.rig.reset(this.cue);
        this.map = new MiniMap(this.hud, this.table.geometry);
        this.art.dress(this.session.style.equipped);
        this.room = new DressingRoom(this.hud, this.rig.camera, this.art, this.session, play => {
            if (play) {
                this.session.restart();
                this.art.reset();
                this.rig.reset(this.cue);
            } else if (this.session.phase === 'menu') this.notifyPage('menu');
        });
        this.panels = new Panels(this.hud, this.art, () => this.room.open());
        this.feedback = new Feedback(this.hud);
        if (sys.isBrowser && window.parent !== window && window.name === 'ragebreak:style') {
            this.session.phase = 'menu';
            this.room.open();
        }
        this.ready = true;
        director.once(Director.EVENT_AFTER_DRAW, () => this.notifyPage('ready'));
        console.log('RageBreak ready', this.table.active.length, this.table.geometry.holes.length);
    }

    private notifyPage(state: 'ready' | 'error' | 'menu') {
        if (sys.isBrowser && window.parent !== window) {
            window.parent.postMessage('ragebreak:' + state, window.origin);
        }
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
        if (this.room.active) {
            this.room.tap(point);
            return true;
        }
        if (this.session.phase === 'play') {
            const target = this.map.locate(this.hud.local(point));
            if (target) {
                if (this.session.canAim) this.rig.face(this.cue, target.x, target.z);
                return true;
            }
        }
        const previousPhase = this.session.phase;
        const previous = this.session.battle;
        const consumed = this.panels.tap(point, this.session);
        if (previousPhase !== 'menu' && this.session.phase === 'menu') this.notifyPage('menu');
        if (previous !== this.session.battle) {
            this.art.reset();
            this.rig.reset(this.cue);
        }
        return consumed;
    }

    update(dt: number) {
        if (!this.ready || this.hidden) return;
        const resized = this.hud.resize();
        if (resized) this.shot.reset();
        if (this.room.active) {
            this.room.update(dt, resized);
            return;
        }

        const session = this.session;
        this.clock += dt;
        const previousPhase = session.phase;
        session.update(dt, this.shot.finger !== null);
        const battle = session.battle;
        if (session.phase === previousPhase && (session.phase === 'shop' || session.phase === 'pause' || session.phase === 'menu')) {
            this.shot.reset();
            this.panels.draw(session);
            return;
        }
        if (session.phase !== 'play') this.shot.reset();
        else this.shot.updateStroke(dt);
        const touching = this.shot.finger !== null;
        const locked = touching || this.shot.striking || this.shot.contact || session.phase !== 'play';
        const rageView = session.phase === 'play' && (battle.raging || this.shot.orbit);
        const aim = rageView && touching && this.shot.power > 0 ? this.shot.direction : undefined;
        this.rig.update(dt, this.cue, battle.moving, locked, aim, rageView);
        const path = session.canAim && !this.shot.striking && this.shot.power ? predict(this.table.geometry, this.cue.position,
            this.shot.direction, this.table.active.filter(b => b !== this.cue).map(b => b.position)) : [];
        if (session.canAim && !this.shot.striking) this.hud.guide(path, this.cue, this.clock);
        else this.hud.clearAim();
        this.map.draw(this.table.active, this.cue, this.rig.forward, path);
        this.hud.status(session, this.shot);
        for (const event of battle.events) {
            if (event.kind === 'hit' || event.kind === 'hurt') this.art.flash(event.target);
            if (event.kind === 'sink') this.art.sink(event.point, event.number, event.target);
        }
        this.feedback.draw(dt, session, this.table.active);
        this.art.update(dt, this.cue, this.shot, this.table.active);
        this.panels.draw(session);
    }
}
