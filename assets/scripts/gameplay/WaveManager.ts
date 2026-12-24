import { Node, Vec3 } from 'cc';
import { stats, waves } from '../../config/Rules';
import { Ball, PhysicsTable, Role } from './PhysicsTable';
import { distance } from './TableGeometry';
import { TableArt } from '../ui/TableArt';

// Pool complete physics objects. Listeners are bound once, IDs are assigned on checkout.
export class WaveManager {
    private readonly free: Record<Role, Ball[]> = { cue: [], enemy: [], split: [] };
    readonly cue: Ball;
    count = 0;

    constructor(private table: PhysicsTable, private art: TableArt, private root: Node) {
        const scene = root.scene;
        this.cue = table.create(scene.getChildByName('Cue')!, 'cue');
        for (const name of ['Yellow', 'Blue', 'Red', 'Violet', 'Orange', 'Black8']) {
            const ball = table.create(scene.getChildByName(name)!, 'enemy');
            ball.node.active = false;
            this.free.enemy.push(ball);
        }
    }

    reset() {
        for (const ball of this.table.active.slice()) this.recycle(ball);
        this.table.spawn(this.cue, 0, new Vec3(4.32, 0, 10.22), 5);
        this.art.show(this.cue);
        this.count = 0;
    }

    private take(role: 'enemy' | 'split') {
        const item = this.free[role].pop();
        if (item) return item;
        const node = new Node(role === 'enemy' ? 'EnemyBall' : 'SplitBall');
        node.parent = this.root;
        if (role === 'split') node.setScale(.58, .58, .58);
        return this.table.create(node, role);
    }

    recycle(ball: Ball) {
        if (!ball.node.active) return;
        this.table.remove(ball);
        if (ball.role === 'enemy') this.count--;
        if (ball.role !== 'cue') this.free[ball.role].push(ball);
    }

    private legal = (p: Vec3) => distance(this.cue.position, p) >= 3 &&
        this.table.active.every(b => distance(b.position, p) > 1.16) &&
        this.table.geometry.holes.every(h => distance(h, p) >= 2.2);

    private point() {
        const p = new Vec3();
        for (let k = 0; k < 32; k++) {
            p.set((Math.random() - .5) * 9.8, 0, (Math.random() - .5) * 20);
            if (this.legal(p)) return p;
        }
        return this.table.geometry.safePoint(this.legal);
    }

    spawn(index: number) {
        const { basic, fast, heavy, black } = waves[index];
        const opening = [[1.86, 6.71], [.53, 6.63], [2.36, 5.48], [-3.25, 3.12], [.82, 1.5]];
        const numbers: number[] = [];
        for (let i = 0; i < basic; i++) numbers.push(1 + i % 3);
        for (let i = 0; i < fast; i++) numbers.push(4 + i % 2);
        for (let i = 0; i < heavy; i++) numbers.push(6 + i % 2);
        for (let i = 0; i < black; i++) numbers.push(8);
        for (let i = 0; i < numbers.length; i++) {
            const number = numbers[i];
            const ball = this.take('enemy');
            const p = index ? this.point() : new Vec3(opening[i][0], 0, opening[i][1]);
            this.table.spawn(ball, number, p, stats(number).hp);
            ball.body.mass = stats(number).mass;
            this.art.show(ball);
            this.count++;
        }
    }

    split(power: number) {
        const v = this.cue.incoming;
        for (const side of [-1, 1]) {
            const ball = this.take('split');
            this.table.spawn(ball, 0, this.cue.previous, 1);
            ball.lifetime = 2;
            ball.multiplier = power;
            const dir = new Vec3(v.x * .57 - side * v.z * .82, 0, v.z * .57 + side * v.x * .82);
            ball.body.setLinearVelocity(dir.normalize().multiplyScalar(Math.max(14, v.length())));
            this.art.show(ball);
        }
    }
}
