import { Label, Vec3 } from 'cc';
import { BattleEvent } from '../combat/Battle';
import { GameManager } from '../core/GameManager';
import { Ball } from '../gameplay/PhysicsTable';
import { color, disc, Hud, label, rect } from './Hud';

type Burst = { event: BattleEvent, age: number, text: Label };

export class Feedback {
    private bursts: Burst[] = [];
    private free: Label[] = [];
    private trail: Vec3[] = [];
    private run = -1;
    private shot = 0;
    private point = new Vec3();

    constructor(private hud: Hud) {}

    private take() {
        const text = this.free.pop() || label(this.hud.root, 'Damage', 29);
        text.enableOutline = true;
        text.outlineColor = color('#102126');
        text.outlineWidth = 3;
        text.node.active = true;
        return text;
    }

    private release(i: number) {
        const { text } = this.bursts.splice(i,1)[0];
        text.node.active = false;
        this.free.push(text);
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
            const text = this.take();
            text.color = color(event.kind === 'hurt' ? '#ff8272' : event.kind === 'hit' ? '#fffaf0' : '#ffd072');
            if (event.kind === 'sink') text.string = '处决  +' + event.value;
            else if (event.kind === 'kill') text.string = '+' + event.value;
            else if (event.kind === 'hit' || event.kind === 'hurt') text.string = '−' + event.value;
            else text.string = '';
            this.bursts.push({ event, text, age: 0 });
        }
        battle.events.length = 0;
        const cue = game.pool.cue;
        if (battle.raging && game.phase === 'play') {
            const p = hud.project(cue.position, this.point);
            const radius = hud.diameter(p.z) * .5;
            const pulse = Math.sin(battle.rageLeft * 8);
            disc(g,p.x,p.y,radius + 10 + pulse * 3,'#ffbd473b',12);
            disc(g,p.x,p.y,radius + 6 + pulse * 3,'#ffe599',2.5);
        }
        if (battle.moving && cue.velocity.length() > 3) {
            const p = this.trail.length < 12 ? new Vec3() : this.trail.shift()!;
            this.trail.push(p.set(cue.position));
        } else this.trail.length = 0;
        for (let i = 1; i < this.trail.length - 1; i++) {
            const p = hud.project(this.trail[i],this.point);
            if (!hud.visible(p)) continue;
            const bright = battle.raging || battle.combo >= 2;
            disc(g,p.x,p.y,i * (bright ? 1.25 : .8),bright ? '#ffc2547f' : '#c7ffe555');
        }
        for (const ball of active) {
            if (ball.role !== 'enemy') continue;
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
                disc(g,p.x,p.y,diameter*.68,'#ff512b',2);
                g.strokeColor = color('#ff614d');
                g.lineWidth = 6;
                g.arc(p.x,p.y,diameter*.68,0,Math.PI*2*ball.warning/1.2,false);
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
            text.node.setPosition(Math.min(xLimit,Math.max(-xLimit,p.x)),p.y + (event.kind === 'kill' ? 66 : 22) + t * 62);
            const scale = Math.min(1.25, (1-t)*4, .85+Math.sin(t*Math.PI)*.4);
            text.node.setScale(scale,scale,1);
            if (event.kind === 'blast') {
                const radius = diameter * event.value * Math.sqrt(t);
                disc(g,p.x,p.y,radius,'#ffca6114');
                disc(g,p.x,p.y,radius,'#ffde8cbd',6*(1-t));
            }
            if (event.kind === 'sink') disc(g,p.x,p.y,diameter*.5*(1-t),'#ffeaba',3);
            if (event.kind === 'hurt') disc(g,p.x,p.y,diameter*(.6+t),'#ff6544',6*(1-t));
            if (t > .58 || event.kind === 'hurt') continue;
            const burstKill = event.kind === 'kill' || event.kind === 'sink';
            const count = burstKill ? 12 : 6;
            for (let j=0; j<count; j++) {
                const angle = Math.PI*2*j/count + event.stepId;
                const r = (24 + (j%4)*10) * Math.sqrt(t*2);
                const dx = Math.sin(angle);
                const dy = Math.cos(angle);
                const tail = r * (burstKill ? .56 + .7 * t : .86);
                g.strokeColor = color(j%2 ? '#ffbb51' : '#fffadd');
                g.lineWidth = 5 - 7*t;
                g.moveTo(p.x+tail*dx,p.y+tail*dy);
                g.lineTo(p.x+r*dx,p.y+r*dy);
                g.stroke();
            }
        }
    }
}
