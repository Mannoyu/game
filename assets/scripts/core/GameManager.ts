import { Vec3 } from 'cc';
import { rage, waves } from '../../config/Rules';
import { ClubStyle } from './ClubStyle';
import { Battle } from '../combat/Battle';
import { PhysicsTable } from '../gameplay/PhysicsTable';
import { WaveManager } from '../gameplay/WaveManager';

export type Phase = 'menu' | 'play' | 'pause' | 'shop' | 'win' | 'loss';

export type ShopAction = 'skill' | 'buy' | 'next';

export class GameManager {
    readonly style = new ClubStyle();
    phase: Phase = 'play';
    wave = 0;
    battle!: Battle;
    private runId = 0;
    private impact = 0;
    private lock = 0;

    constructor(private table: PhysicsTable, readonly pool: WaveManager) {
        this.restart();
        this.lock = 0;
    }

    restart() {
        this.battle = new Battle(++this.runId, this.table, this.pool);
        this.wave = 0;
        this.impact = 0;
        this.pool.reset();
        this.pool.spawn(0);
        this.phase = 'play';
        this.lock = .28;
    }

    get canAim() {
        return this.phase === 'play' && !this.lock && this.pool.count > 0 &&
            (!this.battle.moving || this.battle.canRetake);
    }

    fire(impulse: Vec3) {
        if (!this.canAim) return;
        this.battle.retake();
        this.impact = 0;
        this.battle.fire(impulse);
    }

    shop(action: ShopAction, id: number) {
        if (this.lock || this.phase !== 'shop') return;
        const skills = this.battle.skills;
        if (action === 'skill') {
            if (!skills.choose(id)) return;
            skills.offer();
        } else if (action === 'buy') {
            if (!this.battle.buy(id)) return;
        } else {
            if (skills.pending || this.wave >= waves.length - 1) return;
            this.pool.spawn(++this.wave);
            this.phase = 'play';
        }
        this.lock = .2;
    }

    action(id: number) {
        if (this.lock || this.phase === 'shop') return;
        if (this.phase === 'play') this.phase = 'pause';
        else if (this.phase === 'pause' && id === 0) this.phase = 'play';
        else if (id === 2) this.phase = 'menu';
        else if (id === 1) this.restart();
        this.lock = .18;
    }

    update(realTime: number, aiming: boolean) {
        this.lock = Math.max(0, this.lock - realTime);
        if (this.phase !== 'play') return;
        const battle = this.battle;
        const firstEvent = battle.events.length;
        // Consume real seconds once per frame, independent of drag, cancel and release.
        const burst = this.pool.count ? Math.min(realTime, battle.rageLeft) : 0;
        battle.rageLeft -= burst;
        const rate = aiming || !battle.moving ? rage.aimRate : rage.flightRate;
        const impact = Math.min(this.impact, realTime - burst);
        this.impact = Math.max(0, this.impact - realTime);
        const simulationTime = realTime - burst * (1 - rate) - impact * .78;
        // Only rewards occur inside the physics step. Shop spending never reduces career gold.
        const coins = battle.coins;
        const pockets = battle.pocketed;
        this.table.advance(simulationTime, battle.before, battle.after);
        for (let i = firstEvent; i < battle.events.length; i++) {
            const kind = battle.events[i].kind;
            if (kind === 'kill' || kind === 'sink') this.impact = .065;
        }
        if (battle.hp <= 0) this.phase = 'loss';
        else if (!battle.moving && !this.pool.count) {
            if (this.wave === waves.length - 1) this.phase = 'win';
            else {
                battle.openShop();
                this.impact = 0;
                this.phase = 'shop';
            }
        }
        this.style.record(battle.coins - coins, battle.pocketed - pockets, battle.best, this.phase === 'win');
        if (this.phase !== 'play') this.lock = .28;
    }
}
