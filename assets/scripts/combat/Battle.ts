import { Vec3 } from 'cc';
import { goods, rage, stats } from '../../config/Rules';
import { Ball, Contact, PhysicsTable } from '../gameplay/PhysicsTable';
import { distance, distanceSquared, STEP } from '../gameplay/TableGeometry';
import { WaveManager } from '../gameplay/WaveManager';
import { Skills } from './Skills';

export type BattleEvent = {
    kind: 'hit' | 'blast' | 'sink' | 'hurt' | 'kill' | 'bank';
    runId: number;
    shotId: number;
    stepId: number;
    source: number;
    target: number;
    point: Vec3;
    value: number;
    number: number;
};

export class Battle {
    readonly skills = new Skills();
    readonly events: BattleEvent[] = [];
    shotId = 0;
    stepId = 0;
    hp = 5;
    xp = 0;
    level = 1;
    combo = 0;
    best = 0;
    killed = 0;
    pocketed = 0;
    coins = 0;
    powerLevel = 0;
    charge = 0;
    rageLeft = 0;
    moving = false;
    private invincible = 0;
    private elapsed = 0;
    private clearTime = 0;
    private purchased = new Set<number>();
    private quiet = 0;
    private steer = new Vec3();
    private deaths = new Set<Ball>();
    private discard = new Set<Ball>();
    private splitPending = false;

    constructor(readonly runId: number, private table: PhysicsTable, private pool: WaveManager) {}

    private event(kind: BattleEvent['kind'], ball: Ball, value = 0, source = ball.id) {
        this.events.push({ kind, runId: this.runId, shotId: this.shotId, stepId: this.stepId,
            source, target: ball.id, point: (ball.pocket || ball.position).clone(), value, number: ball.number });
    }

    get raging() { return this.rageLeft > 0; }
    get canRetake() { return this.moving && this.raging && this.pool.count > 0; }
    get nextLevelXP() { return 16 + (this.level - 1) * 6; }

    private gainCharge(amount: number) {
        if (this.raging) return;
        this.charge += amount;
        if (this.charge >= rage.max) {
            this.charge = 0;
            this.rageLeft = rage.duration;
        }
    }

    openShop() {
        this.purchased.clear();
        this.skills.grant();
        this.skills.offer();
    }

    price(index: number) {
        return goods[index].price + (index === 1 ? this.powerLevel * 6 : 0);
    }

    unavailable(index: number) {
        if (!goods[index]) return '缺货';
        if (this.purchased.has(index)) return '已购买';
        if (index === 0 && this.hp >= 5) return '生命已满';
        if (index === 1 && this.powerLevel >= 3) return '已满级';
        if (index === 2 && this.raging) return '狂暴中';
        const shortage = this.price(index) - this.coins;
        if (shortage > 0) return '差 ' + shortage + ' 金币';
        return '';
    }

    buy(index: number) {
        if (this.unavailable(index)) return false;
        this.coins -= this.price(index);
        this.purchased.add(index);
        if (index === 0) this.hp++;
        else if (index === 1) this.powerLevel++;
        else this.gainCharge(25);
        return true;
    }

    retake() {
        if (!this.canRetake) return false;
        this.stop();
        return true;
    }

    fire(impulse: Vec3) {
        if (this.moving) return;
        this.shotId++;
        this.moving = true;
        this.elapsed = this.quiet = this.clearTime = this.combo = 0;
        this.skills.splitUsed = false;
        this.pool.cue.body.clearState();
        this.pool.cue.body.applyImpulse(impulse);
    }

    before = () => {
        this.stepId++;
        this.invincible = Math.max(0, this.invincible - STEP);
        const cue = this.pool.cue;
        // Brake the tail of a roll in simulation time. Only a settled cue releases the turn.
        if (this.moving && !this.raging) {
            const speed = cue.velocity.length();
            if (speed > 0 && (speed < 4 || this.elapsed > 1.25)) {
                const brake = Math.max(0, 1 - 5 * STEP / speed);
                cue.body.setLinearVelocity(this.steer.set(cue.velocity).multiplyScalar(brake));
            }
        }
        const radius = this.skills.magnet;
        for (const ball of this.table.active) {
            if (ball.role !== 'enemy') continue;
            const p = ball.position;
            ball.flying = ball.velocity.lengthSqr() >= 4;
            if (ball.flying && !radius) continue;
            const v = this.steer.set(ball.velocity);
            if (!ball.flying) {
                const gap = distance(p, cue.position);
                if (gap > 1.16) {
                    v.set(cue.position).subtract(p).multiplyScalar(stats(ball.number).speed / gap);
                } else v.set(0, 0, 0);
            }
            if (radius) {
                let nearest: Vec3 | undefined;
                let nearestSquared = radius * radius;
                for (const h of this.table.geometry.holes) {
                    const d = distanceSquared(p, h);
                    if (d < nearestSquared) {
                        nearestSquared = d;
                        nearest = h;
                    }
                }
                if (nearest && nearestSquared > 0) {
                    const acceleration = (ball.flying ? 22 * STEP : 1.9) / Math.sqrt(nearestSquared);
                    v.x += (nearest.x - p.x) * acceleration;
                    v.z += (nearest.z - p.z) * acceleration;
                }
            }
            ball.body.setLinearVelocity(v);
        }
    };

    private attack(ball: Ball, canAttack: boolean) {
        const cue = this.pool.cue;
        if (!canAttack || ball.flying || ball.velocity.lengthSqr() >= 4 ||
            distanceSquared(ball.position, cue.position) >= 1.5 * 1.5) {
            ball.warning = 0;
            return;
        }
        ball.warning += STEP;
        if (ball.warning + 1e-8 < 1.2) return;
        ball.warning = 0;
        if (this.invincible > 0) return;
        this.invincible = 1;
        this.hp--;
        this.event('hurt', cue, 1, ball.id);
    }

    private damage(source: Ball, target: Ball, amount: number) {
        target.hp -= amount;
        target.warning = 0;
        this.event('hit', target, amount, source.id);
        if (target.hp <= 0) this.deaths.add(target);
    }

    private factor(ball: Ball) {
        if (ball.role === 'cue') return this.skills.bankBonus;
        if (ball.role === 'split') return ball.multiplier;
        return ball.depth >= 0 && ball.depth < 2 && ball.flying ? ball.multiplier * .65 : 0;
    }

    private collide({ a, b, speed, rail }: Contact) {
        if (rail) {
            if (a === this.pool.cue && speed > .2) {
                this.skills.banks = Math.min(4, this.skills.banks + 1);
                this.event('bank', a);
            }
            return;
        }
        if (!b || speed < 2) return;
        // Eligible directions lead to a monster only. PhysicsTable orders pairs by ID.
        const forward = b.role === 'enemy' ? this.factor(a) : 0;
        const reverse = a.role === 'enemy' ? this.factor(b) : 0;
        const scale = Math.max(forward, reverse);
        if (!scale) return;
        const source = forward >= reverse ? a : b;
        const target = source === a ? b : a;
        const base = 10 * Math.min(2, Math.max(.25, speed / 12));
        const damage = Math.round(base * scale * (1 + this.powerLevel * .12));
        if (!damage || target.hp <= 0) return;
        target.depth = source.role === 'enemy' ? source.depth + 1 : 0;
        target.multiplier = scale;
        this.damage(source, target, damage);
        this.combo++;
        this.gainCharge(rage.hit);
        if (target.hp <= 0 && source.role !== 'enemy' && !source.pocket) {
            source.velocity.set(source.incoming).multiplyScalar(.91);
            source.body.setLinearVelocity(source.velocity);
            if (source === this.pool.cue && speed >= 12 && !target.pocket) this.cleave(target);
        }
        this.best = Math.max(this.best, this.combo);
        if (source === this.pool.cue && this.skills.split && !this.skills.splitUsed) {
            this.skills.splitUsed = this.splitPending = true;
        }
    }

    // A fast direct kill splashes once. Splash kills never start another wave.
    private cleave(target: Ball) {
        const radius = this.combo >= 2 ? 2.15 : 1.75;
        const damage = this.combo >= 2 ? 8 : 5;
        this.event('blast', target, radius);
        for (const other of this.table.active) {
            if (other.role !== 'enemy' || other.hp <= 0 || other.pocket) continue;
            if (distance(other.position, target.position) > radius) continue;
            this.damage(target, other, damage);
            if (other.hp <= 0) this.combo++;
        }
    }

    private explosion(ball: Ball) {
        const black = ball.number === 8;
        const damage = this.skills.explosion + (black ? 10 : 0);
        if (!damage) return;
        const radius = black ? 3 : 2;
        this.event('blast', ball, radius);
        for (const other of this.table.active) {
            if (other.role !== 'enemy' || other.pocket || other === ball) continue;
            if (distance(other.position, ball.pocket!) <= radius) this.damage(ball, other, damage);
        }
    }

    private reward(ball: Ball) {
        this.killed++;
        if (ball.pocket) this.pocketed++;
        const amount = (ball.number === 8 ? 3 : 1) * (ball.pocket ? 2 : 1);
        this.coins += 1 + Number(ball.number === 8) + Number(!!ball.pocket);
        this.gainCharge(ball.pocket ? rage.pocket : rage.kill);
        this.xp += amount;
        if (this.xp >= this.nextLevelXP) {
            this.xp -= this.nextLevelXP;
            this.level++;
            this.skills.grant();
        }
        this.event(ball.pocket ? 'sink' : 'kill', ball, amount);
        this.pool.recycle(ball);
    }

    after = () => {
        if (this.moving) for (const contact of this.table.contacts) this.collide(contact);
        const cue = this.pool.cue;
        const foul = !!cue.pocket;
        const cueSpeedSquared = cue.velocity.lengthSqr();
        let quiet = cueSpeedSquared < .2 * .2;
        // Delay removals until all overlaps, deaths and shockwaves share the same snapshot.
        for (const ball of this.table.active) {
            if (ball.role === 'split') {
                ball.lifetime -= STEP;
                if (ball.pocket || ball.lifetime <= 0 || ball.recovered) this.discard.add(ball);
                else if (ball.velocity.length() >= .2) quiet = false;
            } else if (ball.role === 'enemy' && ball.pocket) {
                this.deaths.add(ball);
                this.explosion(ball);
            }
        }
        if (this.deaths.size) {
            for (const ball of this.deaths) this.reward(ball);
            this.deaths.clear();
        }
        if (this.discard.size) {
            for (const ball of this.discard) this.pool.recycle(ball);
            this.discard.clear();
        }
        const canAttack = !foul && cueSpeedSquared < 36;
        for (const ball of this.table.active) if (ball.role === 'enemy') this.attack(ball, canAttack);
        if (this.splitPending) {
            if (!foul) this.pool.split(this.skills.split);
            this.splitPending = false;
            quiet = false;
        }
        if (foul) {
            this.hp--;
            this.event('hurt', cue, 1);
            if (this.hp > 0) this.table.respawn(cue);
        }
        if (this.moving) {
            this.elapsed += STEP;
            this.quiet = quiet ? this.quiet + STEP : 0;
            if (!this.pool.count) this.clearTime += STEP;
            if (this.quiet + 1e-8 >= .14 || this.elapsed + 1e-8 >= 3 || this.clearTime >= .42 ||
                foul || cue.recovered || this.hp <= 0) this.stop();
        }
        return this.hp > 0 && (this.moving || this.pool.count > 0);
    };

    private stop() {
        this.moving = false;
        this.skills.banks = 0;
        this.pool.cue.body.clearState();
        this.pool.cue.velocity.set(0,0,0);
        for (let i = this.table.active.length - 1; i >= 0; i--) {
            const b = this.table.active[i];
            if (b.role === 'split') this.pool.recycle(b);
            if (b.role === 'enemy') b.depth = -1;
        }
    }
}
