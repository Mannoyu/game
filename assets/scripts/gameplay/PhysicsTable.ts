import { BoxCollider, Collider, ICollisionEvent, ITriggerEvent, Node, PhysicsMaterial, PhysicsSystem,
    Quat, RigidBody, SphereCollider, Vec3 } from 'cc';
import { distance, POCKET_RADIUS, STEP, TableGeometry } from './TableGeometry';

export type Role = 'cue' | 'enemy' | 'split';
const group = { cue: 2, enemy: 4, split: 8, rail: 16, hole: 32 };
const balls = group.cue | group.enemy | group.split;

export class Ball {
    readonly body: RigidBody;
    readonly collider: SphereCollider;
    readonly previous = new Vec3();
    readonly shell = new Quat();
    readonly incoming = new Vec3();
    readonly velocity = new Vec3();
    id = 0;
    number = 0;
    hp = 0;
    maxHP = 0;
    warning = 0;
    flying = false;
    depth = -1;
    multiplier = 1;
    lifetime = 0;
    pocket: Vec3 | undefined;
    recovered = false;

    constructor(readonly node: Node, readonly role: Role, material: PhysicsMaterial) {
        const body = this.body = node.addComponent(RigidBody);
        body.useGravity = false;
        body.linearFactor = new Vec3(1, 0, 1);
        body.angularFactor = Vec3.ZERO;
        body.allowSleep = false;
        body.linearDamping = role === 'cue' ? .42 : .56;
        body.angularDamping = 0.8;
        this.collider = node.addComponent(SphereCollider);
        this.collider.sharedMaterial = material;
        body.setGroup(group[role]);
        body.setMask(group.hole | group.rail | (role === 'enemy' ? balls : group.enemy));
        body.useCCD = true;
    }

    get position() { return this.node.position; }

    reset(id: number, number: number, point: Readonly<Vec3>, hp: number) {
        this.id = id;
        this.number = number;
        this.maxHP = this.hp = hp;
        this.depth = this.role === 'enemy' ? -1 : 0;
        this.multiplier = 1;
        this.warning = 0;
        this.flying = false;
        this.lifetime = 0;
        this.pocket = undefined;
        this.recovered = false;
        this.node.active = true;
        this.place(point);
    }

    place(point: Readonly<Vec3>) {
        this.node.setPosition(point.x, 0, point.z);
        this.body.clearState();
        this.velocity.set(0, 0, 0);
        this.previous.set(this.position);
    }
}

export interface Contact {
    a: Ball;
    b?: Ball;
    speed: number;
    rail?: Node;
}

export class PhysicsTable {
    readonly geometry: TableGeometry;
    readonly active: Ball[] = [];
    readonly contacts: Contact[] = [];
    // Keep the strongest onset across all physics substeps of this display frame.
    ballImpact = 0;
    railImpact = 0;
    private readonly byNode = new Map<Node, Ball>();
    private readonly triggers = new Map<Collider, Vec3>();
    private readonly surface = new PhysicsMaterial();
    private readonly cushion = new PhysicsMaterial();
    private readonly physics = PhysicsSystem.instance;
    private readonly automatic = this.physics.autoSimulation;
    private nextId = 1;
    private accumulator = 0;
    private readonly axis = new Vec3();
    private readonly turn = new Quat();

    constructor(nodes: readonly Node[]) {
        this.geometry = new TableGeometry(nodes);
        this.physics.autoSimulation = false;
        this.surface.friction = this.cushion.friction = 0.015;
        this.surface.restitution = 0.97;
        this.cushion.restitution = 1;
        for (const rail of this.geometry.rails) {
            const collider = rail.node.addComponent(BoxCollider);
            collider.sharedMaterial = this.cushion;
            collider.setGroup(group.rail);
            collider.setMask(balls);
        }
        for (const point of this.geometry.holes) {
            const node = new Node('PocketSensor');
            node.parent = this.geometry.rails[0].node.parent;
            node.setPosition(point);
            const sensor = node.addComponent(SphereCollider);
            sensor.radius = POCKET_RADIUS - 0.5;
            sensor.isTrigger = true;
            sensor.setGroup(group.hole);
            sensor.setMask(balls);
            this.triggers.set(sensor, point);
            sensor.on('onTriggerEnter', this.trigger, this);
        }
    }

    create(node: Node, role: Role) {
        const ball = new Ball(node, role, this.surface);
        this.byNode.set(node, ball);
        ball.collider.on('onCollisionEnter', this.hit, this);
        return ball;
    }

    spawn(ball: Ball, number: number, point: Readonly<Vec3>, hp: number) {
        ball.reset(this.nextId++, number, point, hp);
        this.active.push(ball);
    }

    remove(ball: Ball) {
        const index = this.active.indexOf(ball);
        if (index < 0) return;
        this.active.splice(index, 1);
        ball.body.clearState();
        ball.node.active = false;
    }

    respawn(ball: Ball) {
        ball.place(this.geometry.safePoint(p => this.active.every(b => b === ball || distance(b.position, p) > 1.1)));
        ball.pocket = undefined;
    }

    private trigger(event: ITriggerEvent) {
        const ball = this.byNode.get(event.otherCollider.node);
        const point = this.triggers.get(event.selfCollider);
        if (ball && point && distance(ball.position, point) <= POCKET_RADIUS) ball.pocket = point;
    }

    private hit(event: ICollisionEvent) {
        const a = this.byNode.get(event.selfCollider.node)!;
        const other = event.otherCollider.node;
        const b = this.byNode.get(other);
        if (!b) {
            this.contacts.push({ a, rail: other, speed: a.incoming.length() });
            return;
        }
        // Both colliders receive the same enter. Read the velocities before Bullet's solver.
        if (a.id > b.id) return;
        const dx = b.previous.x - a.previous.x;
        const dz = b.previous.z - a.previous.z;
        const closing = (a.incoming.x - b.incoming.x) * dx + (a.incoming.z - b.incoming.z) * dz;
        const speed = closing / Math.max(0.001, Math.hypot(dx, dz));
        this.ballImpact = Math.max(this.ballImpact, speed);
        this.contacts.push({ a, b, speed });
    }

    advance(dt: number, before: () => void, after: () => boolean) {
        this.ballImpact = this.railImpact = 0;
        this.accumulator += Math.min(0.1, dt);
        while (this.accumulator + 1e-9 >= STEP) {
            this.accumulator -= STEP;
            before();
            this.step();
            if (!after()) {
                this.accumulator = 0;
                break;
            }
        }
    }

    private step() {
        this.contacts.length = 0;
        for (const ball of this.active) {
            ball.previous.set(ball.position);
            ball.body.getLinearVelocity(ball.incoming);
            ball.pocket = undefined;
            ball.recovered = false;
        }
        this.physics.syncSceneToPhysics();
        this.physics.step(STEP);
        this.physics.emitEvents();
        this.physics.physicsWorld.syncAfterEvents();
        for (const contact of this.contacts) {
            if (contact.rail && contact.speed > 1) this.reflect(contact.a, contact.rail);
        }
        for (const ball of this.active) {
            const pos = ball.position;
            ball.body.getLinearVelocity(ball.velocity);
            ball.pocket ??= this.geometry.crossed(ball.previous, pos);
            if (!ball.pocket && (Math.abs(pos.x) > 6.6 || Math.abs(pos.z) > 12.6)) {
                ball.recovered = true;
                this.respawn(ball);
            } else this.roll(ball);
        }
    }

    // Integrate no-slip rotation per physics substep. The visual shell is independent
    // of Bullet's locked angular velocity. Teleports go through place(), outside this path.
    private roll(ball: Ball) {
        const dx = ball.position.x - ball.previous.x;
        const dz = ball.position.z - ball.previous.z;
        const travel = Math.sqrt(dx * dx + dz * dz);
        if (travel < .000001) return;
        this.axis.set(dz / travel, 0, -dx / travel);
        const radius = ball.node.scale.x * .5;
        Quat.fromAxisAngle(this.turn, this.axis, travel / radius);
        Quat.multiply(ball.shell, this.turn, ball.shell);
        Quat.normalize(ball.shell, ball.shell);
    }

    // Bullet's speculative contacts can change the angle depending on the substep phase.
    // Correct isolated flat-face hits only. Keep the solver for jaws and clusters.
    private reflect(ball: Ball, node: Node) {
        const rail = this.geometry.rails.find(r => r.node === node);
        if (!rail) return;
        const { normal, start, end } = rail;
        const incoming = Vec3.dot(ball.incoming, normal);
        if (incoming >= 0) return;
        this.railImpact = Math.max(this.railImpact, -incoming);
        if (this.contacts.some(c => c.b && (c.a === ball || c.b === ball))) return;
        const p = Vec3.scaleAndAdd(new Vec3(), ball.previous, ball.incoming, STEP);
        const along = normal.x ? p.z : p.x;
        if (along < (normal.x ? start.z : start.x) || along > (normal.x ? end.z : end.x)) return;
        const depth = Vec3.dot(start, normal) + ball.node.scale.x / 2 - Vec3.dot(p, normal);
        Vec3.scaleAndAdd(p, p, normal, Math.max(0, depth * 2));
        ball.node.setPosition(p);
        Vec3.scaleAndAdd(ball.velocity, ball.incoming, normal, -2 * incoming).multiplyScalar(.96);
        ball.body.setLinearVelocity(ball.velocity);
    }

    dispose() {
        for (const ball of this.byNode.values()) ball.collider.off('onCollisionEnter', this.hit, this);
        for (const sensor of this.triggers.keys()) sensor.off('onTriggerEnter', this.trigger, this);
        this.physics.autoSimulation = this.automatic;
        this.surface.destroy();
        this.cushion.destroy();
    }
}
