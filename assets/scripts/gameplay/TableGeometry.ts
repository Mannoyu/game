import { Node, Vec3 } from 'cc';

export type Point = Pick<Vec3, 'x' | 'z'>;
export const POCKET_RADIUS = 0.78;
export const STEP = 1 / 240;
export function distanceSquared(a: Point, b: Point) {
    const dx = a.x - b.x, dz = a.z - b.z;
    return dx * dx + dz * dz;
}
export const distance = (a: Point, b: Point) => Math.sqrt(distanceSquared(a, b));

export interface Rail {
    node: Node;
    start: Vec3;
    end: Vec3;
    normal: Vec3;
}

export class TableGeometry {
    readonly rails: Rail[] = [];
    readonly holes: Vec3[] = [];

    constructor(nodes: readonly Node[]) {
        for (const node of nodes) {
            const { x, z } = node.position;
            if (node.name.startsWith('Pocket')) this.holes.push(new Vec3(x, 0, z));
            if (!node.name.startsWith('Rail')) continue;
            const w = node.scale.x / 2;
            const h = node.scale.z / 2;
            const normal = w < h ? new Vec3(-Math.sign(x), 0, 0) : new Vec3(0, 0, -Math.sign(z));
            const start = new Vec3(x - w, 0, z - h);
            const end = new Vec3(x + w, 0, z + h);
            if (w < h) start.x = end.x = x + normal.x * w;
            else start.z = end.z = z + normal.z * h;
            this.rails.push({ node, start, end, normal });
        }
    }

    // Distance from the pocket centre to the closest point on this substep.
    crossed(a: Point, b: Point): Vec3 | undefined {
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length2 = dx * dx + dz * dz;
        const maxX = POCKET_RADIUS + Math.abs(dx);
        const maxZ = POCKET_RADIUS + Math.abs(dz);
        for (const hole of this.holes) {
            const x = hole.x - a.x;
            const z = hole.z - a.z;
            if (Math.abs(x) > maxX || Math.abs(z) > maxZ) continue;
            const t = length2 ? Math.max(0, Math.min(1, (x * dx + z * dz) / length2)) : 0;
            if ((x - dx * t) ** 2 + (z - dz * t) ** 2 <= POCKET_RADIUS ** 2) return hole;
        }
    }

    safePoint(allowed: (point: Vec3) => boolean) {
        for (let z = 7; z >= -10; z--) {
            for (let i = 0; i <= 10; i++) {
                const p = new Vec3(Math.ceil(i / 2) * (i % 2 ? -1 : 1), 0, z);
                if (allowed(p) && this.holes.every(h => distance(h, p) > 1.35)) return p;
            }
        }
        throw new Error('No legal ball position');
    }
}
