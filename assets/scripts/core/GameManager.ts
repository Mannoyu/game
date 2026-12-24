import { Vec3 } from 'cc';
import { waves } from '../../config/Rules';
import { Battle } from '../combat/Battle';
import { PhysicsTable } from '../gameplay/PhysicsTable';
import { WaveManager } from '../gameplay/WaveManager';

export type Phase = 'play' | 'pause' | 'choice' | 'win' | 'loss';

export class GameManager {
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

    private restart() {
        this.battle = new Battle(++this.runId, this.table, this.pool);
        this.wave = 0;
        this.impact = 0;
        this.pool.reset();
        this.pool.spawn(0);
        this.phase = 'play';
        this.lock = .28;
    }

    get canAim() {
        return this.phase === 'play' && !this.lock && (!this.battle.moving || this.battle.canRetake);
    }

    fire(impulse: Vec3) {
        if (!this.canAim) return;
        this.battle.retake();
        this.impact = 0;
        this.battle.fire(impulse);
    }

    openSkills() {
        if (this.phase !== 'play' || this.lock || !this.battle.skills.offer()) return;
        this.phase = 'choice';
        this.lock = .18;
    }

    action(id: number) {
        if (this.lock) return;
        if (this.phase === 'choice') {
            if (id !== -1 && !this.battle.skills.choose(id)) return;
            this.phase = 'play';
        } else if (this.phase === 'play') this.phase = 'pause';
        else if (this.phase === 'pause' && id === 0) this.phase = 'play';
        else this.restart();
        this.lock = .18;
    }

    update(realTime: number, simulationTime: number) {
        this.lock = Math.max(0, this.lock - realTime);
        if (this.phase !== 'play') return;
        const battle = this.battle;
        const firstEvent = battle.events.length;
        const slow = Math.min(this.impact, realTime);
        this.impact -= slow;
        this.table.advance(Math.max(simulationTime - .78 * slow, simulationTime * .22), battle.before, battle.after);
        for (let i = firstEvent; i < battle.events.length; i++) {
            const kind = battle.events[i].kind;
            if (kind === 'kill' || kind === 'sink') this.impact = .065;
        }
        if (battle.hp <= 0) this.phase = 'loss';
        else if (!battle.moving && !this.pool.count) {
            if (this.wave === waves.length - 1) this.phase = 'win';
            else {
                battle.skills.grant();
                battle.hp = Math.min(5, battle.hp + 1);
                this.pool.spawn(++this.wave);
            }
        }
        if (this.phase !== 'play') this.lock = .28;
    }
}
