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
    private cleared = false;
    private lock = 0;

    constructor(private table: PhysicsTable, readonly pool: WaveManager) {
        this.restart();
        this.lock = 0;
    }

    private restart() {
        this.battle = new Battle(++this.runId, this.table, this.pool);
        this.wave = 0;
        this.cleared = false;
        this.pool.reset();
        this.pool.spawn(0);
        this.phase = 'play';
        this.lock = .28;
    }

    get canAim() { return this.phase === 'play' && !this.battle.moving && !this.lock; }

    fire(impulse: Vec3) {
        if (this.canAim) this.battle.fire(impulse);
    }

    action(id: number) {
        if (this.lock) return;
        if (this.phase === 'choice') {
            if (!this.battle.skills.choose(id)) return;
            this.settle();
        } else if (this.phase === 'play') this.phase = 'pause';
        else if (this.phase === 'pause' && id === 0) this.phase = 'play';
        else this.restart();
        this.lock = .28;
    }

    update(realTime: number, simulationTime: number) {
        this.lock = Math.max(0, this.lock - realTime);
        if (this.phase !== 'play') return;
        const battle = this.battle;
        this.table.advance(simulationTime, battle.before, battle.after);
        if (battle.hp <= 0 || (!battle.moving && (!this.pool.count || battle.skills.pending))) this.settle();
    }

    private settle() {
        const battle = this.battle;
        if (battle.hp <= 0) this.phase = 'loss';
        else if (!this.pool.count && this.wave === waves.length - 1) this.phase = 'win';
        else {
            if (!this.pool.count && !this.cleared) {
                this.cleared = true;
                battle.skills.pending++;
            }
            if (battle.skills.offer()) this.phase = 'choice';
            else {
                if (this.cleared) {
                    battle.hp = Math.min(5, battle.hp + 1);
                    this.pool.spawn(++this.wave);
                }
                this.cleared = false;
                this.phase = 'play';
            }
        }
        this.lock = .28;
    }
}
