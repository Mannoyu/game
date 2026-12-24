import { Vec3 } from 'cc';
import { POCKET_RADIUS, TableGeometry } from './TableGeometry';

export interface AimSegment {
    start: Vec3;
    end: Vec3;
    normal?: Vec3;
    kind: 'ball' | 'rail' | 'hole' | 'limit';
}

function rayCircle(p: Vec3, dir: Vec3, centre: Readonly<Vec3>, radius: number) {
    const x = centre.x - p.x;
    const z = centre.z - p.z;
    const along = x * dir.x + z * dir.z;
    const discriminant = radius * radius - (x * dir.z - z * dir.x) ** 2;
    if (along <= 0 || discriminant < 0) return Infinity;
    return Math.max(0, along - Math.sqrt(discriminant));
}

export function predict(table: TableGeometry, origin: Readonly<Vec3>, direction: Vec3,
    targets: readonly Readonly<Vec3>[]): AimSegment[] {
    const path: AimSegment[] = [];
    let start = origin.clone();
    const dir = direction.clone().normalize();
    for (let bounce = 0; bounce <= 1; bounce++) {
        let nearest = 30;
        const hit: AimSegment = { start, end: new Vec3(), kind: 'limit' };
        function accept(t: number, kind: AimSegment['kind'], normal?: Vec3) {
            if (t < -0.0001 || t >= nearest) return;
            nearest = Math.max(0, t);
            hit.kind = kind;
            hit.normal = normal;
        }
        for (const rail of table.rails) {
            const { start: a, end: b, normal } = rail;
            const speed = Vec3.dot(dir, normal);
            if (speed < -0.00001) {
                const t = (Vec3.dot(a, normal) + 0.5 - Vec3.dot(start, normal)) / speed;
                const along = normal.x ? start.z + dir.z * t : start.x + dir.x * t;
                if (along >= (normal.x ? a.z : a.x) && along <= (normal.x ? b.z : b.x)) {
                    accept(t, 'rail', normal);
                }
            }
            for (const endpoint of [a, b]) {
                const t = rayCircle(start, dir, endpoint, 0.5);
                if (t < nearest) accept(t, 'rail', Vec3.scaleAndAdd(new Vec3(), start, dir, t).subtract(endpoint).normalize());
            }
        }
        for (const h of table.holes) accept(rayCircle(start, dir, h, POCKET_RADIUS), 'hole');
        for (const target of targets) {
            const t = rayCircle(start, dir, target, 1);
            if (t < nearest) {
                const contact = Vec3.scaleAndAdd(new Vec3(), start, dir, t);
                accept(t, 'ball', Vec3.subtract(new Vec3(), target, contact).normalize());
            }
        }
        Vec3.scaleAndAdd(hit.end, start, dir, nearest);
        path.push(hit);
        if (hit.kind !== 'rail') break;
        const n = hit.normal!;
        Vec3.scaleAndAdd(dir, dir, n, -2 * Vec3.dot(dir, n));
        start = Vec3.scaleAndAdd(new Vec3(), hit.end, dir, 0.001);
    }
    return path;
}
