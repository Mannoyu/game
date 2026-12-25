import { Graphics, Label, Vec3 } from 'cc';
import { BattleEvent } from '../combat/Battle';
import { GameManager } from '../core/GameManager';
import { Ball } from '../gameplay/PhysicsTable';
import { color, disc, Hud, label, rect, warmGlyphs } from './Hud';

type Burst = { event: BattleEvent, age: number, text: Label };

export class Feedback {
    private bursts: Burst[] = [];
    private free: Label[] = [];
    private trail: { point: Vec3, age: number }[] = [];
    private readonly trailEnd = new Vec3();
    private readonly centre = new Vec3();
    private readonly surface = new Vec3();
    private run = -1;
    private shot = 0;
    private point = new Vec3();

    constructor(private hud: Hud) {
        // The opening cluster can generate three damage and three award labels
        // on a single frame. Prime the pool and the two common glyph styles.
        for (let i = 0; i < 6; i++) {
            const text = this.makeLabel();
            if (i === 0) warmGlyphs(text, '#fffaf0', '−0123456789');
            if (i === 1) warmGlyphs(text, '#ffd072', '+1236处决');
            text.node.active = false;
            this.free.push(text);
        }
    }

    private makeLabel() {
        const text = label(this.hud.root, 'Damage', 26);
        text.enableOutline = true;
        text.outlineColor = color('#102126');
        text.outlineWidth = 2;
        return text;
    }

    private release(i: number) {
        const { text } = this.bursts.splice(i,1)[0];
        text.node.active = false;
        this.free.push(text);
    }

    private drawTrail(dt: number, cue: Ball, moving: boolean, bright: boolean) {
        const trail = this.trail;
        if (!moving || !cue.node.active || cue.velocity.length() < 3) {
            trail.length = 0;
            return;
        }
        // A real-time shutter interval keeps the tail short at every frame rate.
        const duration = bright ? .15 : .103;
        for (const sample of trail) sample.age += dt;
        const next = trail.length && trail[0].age >= duration ? trail.shift()! : { point: new Vec3(), age: 0 };
        while (trail.length && trail[0].age >= duration) trail.shift();
        next.point.set(cue.position);
        next.age = 0;
        trail.push(next);
        const g = this.hud.effects;
        const centre = this.centre;
        const radius = this.hud.diameter(centre.z) * .52;
        const outer = color(bright ? '#ff9f3529' : '#9cecd61c');
        const inner = color(bright ? '#ffe19b9e' : '#effff77d');
        for (let i = 1; i < trail.length; i++) {
            const a = this.hud.project(trail[i-1].point, this.point);
            const b = this.hud.project(trail[i].point, this.trailEnd);
            if (!this.hud.visible(a) || !this.hud.visible(b)) continue;
            const dx = a.x - centre.x, dy = a.y - centre.y;
            const gap = Math.hypot(dx, dy);
            if (gap <= radius) continue;
            if (Math.hypot(b.x - centre.x, b.y - centre.y) < radius) {
                b.x = centre.x + dx * radius / gap;
                b.y = centre.y + dy * radius / gap;
            }
            const width = this.hud.diameter(a.z) * (1 - trail[i].age / duration);
            g.strokeColor = outer;
            g.lineWidth = width * .28;
            g.moveTo(a.x, a.y);
            g.lineTo(b.x, b.y);
            g.stroke();
            g.strokeColor = inner;
            g.lineWidth = width * .068;
            g.moveTo(a.x, a.y);
            g.lineTo(b.x, b.y);
            g.stroke();
        }
    }

    private shockwave(g: Graphics, origin: Readonly<Vec3>, radius: number, t: number) {
        // Project the spreading ring onto the cloth, including at low camera angles.
        g.strokeColor = color('#ffda8db8');
        g.lineWidth = 4.5 * (1 - t);
        const clearance = this.hud.diameter(this.centre.z) * .54;
        let drawing = false;
        for (let i = 0; i <= 48; i++) {
            const a = i * Math.PI / 24;
            const world = this.surface.set(origin.x + Math.cos(a) * radius, -.48, origin.z + Math.sin(a) * radius);
            const p = this.hud.project(world, this.trailEnd);
            if (p.z < 1 || Math.hypot(p.x-this.centre.x, p.y-this.centre.y) < clearance) {
                drawing = false;
                continue;
            }
            if (!drawing) g.moveTo(p.x, p.y);
            else g.lineTo(p.x, p.y);
            drawing = true;
        }
        g.stroke();
    }

    draw(dt: number, game: GameManager, active: Ball[]) {
        const battle = game.battle;
        if (battle.runId !== this.run) {
            this.run = battle.runId;
            while (this.bursts.length) this.release(0);
            this.trail.length = 0;
        }
        if (this.shot !== battle.shotId) {
            this.shot = battle.shotId;
            this.trail.length = 0;
        }
        const hud = this.hud;
        const g = hud.effects;
        g.clear();
        for (const event of battle.events) {
            if (event.kind === 'hit') {
                const recent = this.bursts.find(b => b.event.kind === 'hit' && b.event.target === event.target && b.age < .18);
                if (recent) {
                    recent.event.value += event.value;
                    recent.text.string = '−' + recent.event.value;
                    continue;
                }
            }
            if (this.bursts.length === 22) this.release(0);
            const text = this.free.pop() || this.makeLabel();
            text.color = color(event.kind === 'hurt' ? '#ff8272' : event.kind === 'hit' ? '#fffaf0' : '#ffd072');
            if (event.kind === 'sink') text.string = '处决  +' + event.value;
            else if (event.kind === 'kill') text.string = '+' + event.value;
            else if (event.kind === 'hit' || event.kind === 'hurt') text.string = '−' + event.value;
            else text.string = '';
            this.bursts.push({ event, text, age: 0 });
        }
        battle.events.length = 0;
        const cue = game.pool.cue;
        const cueScreen = hud.project(cue.position, this.centre);
        const cueRadius = hud.diameter(cueScreen.z) * .5;
        if (battle.raging && game.phase === 'play') {
            const pulse = Math.sin(battle.rageLeft * 8);
            disc(g,cueScreen.x,cueScreen.y,cueRadius + 9 + pulse * 3,'#ffbd473b',9);
            disc(g,cueScreen.x,cueScreen.y,cueRadius + 6 + pulse * 3,'#ffe599',2);
        }
        this.drawTrail(dt, cue, battle.moving, battle.raging || battle.combo >= 2);
        for (const ball of active) {
            if (ball.role !== 'enemy') continue;
            if (ball.hp === ball.maxHP && ball.number !== 8 && !ball.warning) continue;
            const p = hud.project(ball.position, this.point);
            if (!hud.visible(p)) continue;
            const diameter = hud.diameter(p.z);
            if (ball.hp < ball.maxHP || ball.number === 8) {
                const w = diameter;
                const left = p.x - w/2;
                const y = p.y + w*.68;
                rect(g,p.x,y,w+3,7,3,'#09201e');
                const length = w * ball.hp / ball.maxHP;
                rect(g,left+length/2,y,length,4,2,'#ffd578');
            }
            if (ball.warning > 0) {
                // Keep the countdown on the far side of the attacker. At a
                // shallow angle a full circle would be drawn over the cue.
                const heading = Math.atan2(p.y - cueScreen.y, p.x - cueScreen.x);
                const halfSpan = Math.PI * .55;
                const start = heading - halfSpan;
                const radius = diameter * .575;
                g.strokeColor = color('#ff512b99');
                g.lineWidth = 2;
                g.arc(p.x, p.y, radius, start, heading + halfSpan, true);
                g.stroke();
                g.strokeColor = color('#ff614d');
                g.lineWidth = 5;
                g.arc(p.x, p.y, radius, start, start + 2 * halfSpan * ball.warning / 1.2, true);
                g.stroke();
            }
        }
        for (let i = this.bursts.length-1; i >= 0; i--) {
            const burst = this.bursts[i];
            const {event, text} = burst;
            const t = (burst.age += dt) / .52;
            if (t >= 1) { this.release(i); continue; }
            const p = hud.project(event.point, this.point);
            text.node.active = hud.visible(p);
            if (!text.node.active) continue;
            const diameter = hud.diameter(p.z);
            const xLimit = hud.width/2 - 64;
            const award = event.kind === 'kill' || event.kind === 'sink';
            const rise = Math.max(44, diameter * .62) + (award ? 39 : 0) + 63 * (2*t - t*t);
            const lift = Math.abs(p.x - cueScreen.x) < cueRadius + 18 && p.y < cueScreen.y + cueRadius &&
                p.y > cueScreen.y - 2.4 * cueRadius ? cueScreen.y + cueRadius + 21 + (award ? 39 : 0) : -Infinity;
            text.node.setPosition(Math.min(xLimit,Math.max(-xLimit,p.x)), Math.max(lift, p.y + rise));
            const scale = Math.min(1.08, (1-t)*4, .86+Math.sin(t*Math.PI)*.24);
            text.node.setScale(scale,scale,1);
            if (event.kind === 'blast') {
                this.shockwave(g, event.point, event.value * Math.sqrt(t), t);
                continue;
            }
            if (event.kind === 'sink') disc(g,p.x,p.y,diameter*.5*(1-t),'#ffeaba',3);
            if (event.kind === 'hurt') disc(g,p.x,p.y,diameter*(.6+t),'#ff6544',6*(1-t));
            if (t > .58 || event.kind === 'hurt') continue;
            const count = award ? 11 : 6;
            for (let j=0; j<count; j++) {
                const angle = Math.PI*2*j/count + event.stepId + .23 * Math.sin(j*31 + event.target);
                const r = diameter * (.21 + (.29 + (j%4)*.15) * Math.sqrt(t*2));
                const dx = Math.sin(angle);
                const dy = Math.cos(angle);
                const tail = r * (award ? .62 + .61 * t : .86);
                g.strokeColor = color(j%2 ? '#ffbf61d9' : '#fff5d6ee');
                g.lineWidth = 3.3 - 5*t;
                g.moveTo(p.x+tail*dx,p.y+tail*dy);
                g.lineTo(p.x+r*dx,p.y+r*dy);
                g.stroke();
            }
        }
    }
}
