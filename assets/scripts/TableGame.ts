import { _decorator, Camera, Component, game, Game, profiler, Vec2, Vec3 } from 'cc';
import { PhysicsTable, Ball } from './gameplay/PhysicsTable';
import { ShotController } from './gameplay/ShotController';
import { STEP } from './gameplay/TableGeometry';
import { predict } from './gameplay/AimPredictor';
import { Hud } from './ui/Hud';
import { TableArt } from './ui/TableArt';

const { ccclass } = _decorator;

@ccclass('TableGame')
export class TableGame extends Component {
    private table!: PhysicsTable;
    private art!: TableArt;
    private cue!: Ball;
    private shot!: ShotController;
    private hud!: Hud;
    private ready = false;
    private hidden = false;
    private paused = false;
    private moving = false;
    private elapsed = 0;
    private quiet = 0;
    private clock = 0;
    private hp = 5;
    private xp = 0;
    private shotId = 0;

    onLoad() {
        const scene = this.node.scene;
        const camera = scene.getComponentInChildren(Camera)!;
        this.table = new PhysicsTable(scene.children);
        this.hud = new Hud(scene, camera);
        this.art = new TableArt(this.node);
        this.shot = new ShotController(camera, () => this.ready && !this.moving && !this.paused && !this.hidden,
            impulse => this.fire(impulse), p => this.action(p));
    }

    async start() {
        profiler.hideStats();
        await this.art.init();
        if (!this.isValid) return;
        for (const [i, name] of ['Cue', 'Yellow', 'Blue', 'Red', 'Violet', 'Orange', 'Black8'].entries()) {
            const node = this.node.scene.getChildByName(name)!;
            const ball = this.table.create(node, i ? 'enemy' : 'cue');
            if (!i) this.cue = ball;
            this.table.spawn(ball, i === 6 ? 8 : i, node.position, 10);
            this.art.show(ball);
        }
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
        this.art.dispose();
    }

    private hide() {
        this.hidden = true;
        this.shot.reset();
        this.hud.clearAim();
    }

    private show() { this.hidden = false; }

    private action(point: Vec2) {
        if (this.hud.isPause(this.hud.local(point))) {
            this.paused = !this.paused;
            return true;
        }
        return false;
    }

    private fire(impulse: Vec3) {
        this.cue.body.applyImpulse(impulse);
        this.shotId++;
        this.moving = true;
        this.elapsed = this.quiet = 0;
    }

    private after = () => {
        this.elapsed += STEP;
        const foul = !!this.cue.pocket;
        for (const ball of this.table.active.slice()) {
            if (ball === this.cue || !ball.pocket) continue;
            this.xp += ball.number === 8 ? 6 : 2;
            this.table.remove(ball);
        }
        if (foul) {
            this.hp--;
            this.table.respawn(this.cue);
        }
        this.quiet = this.cue.velocity.length() < .2 ? this.quiet + STEP : 0;
        if (this.elapsed + 1e-8 >= 4 || this.quiet + 1e-8 >= .2 || foul) {
            for (const ball of this.table.active) ball.body.clearState();
            this.moving = false;
        }
        return this.moving;
    };

    update(dt: number) {
        if (!this.ready || this.hidden) return;
        if (this.hud.resize()) this.shot.reset();
        this.clock += dt;
        if (!this.paused && this.moving) this.table.advance(this.shot.simulationTime(dt), () => {}, this.after);
        if (!this.moving && !this.paused) {
            const path = this.shot.power ? predict(this.table.geometry, this.cue.position, this.shot.direction,
                this.table.active.filter(b => b !== this.cue).map(b => b.position)) : [];
            this.hud.guide(path, this.cue, this.clock);
        } else this.hud.clearAim();
        this.hud.status(this.hp, 1, 1, this.xp, 0, this.paused ? '已暂停' : '向后拖动，松手击球', this.shot.power);
        this.art.update(dt, this.cue, this.shot, this.moving);
    }
}
