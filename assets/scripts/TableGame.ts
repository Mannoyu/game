import { _decorator, BoxCollider, Camera, Color, Component, EventTouch, input, Input,
    Material, MeshRenderer, Node, PhysicsMaterial, primitives, RigidBody, screen,
    SphereCollider, utils, Vec2, Vec3 } from 'cc';

const { ccclass } = _decorator;
const colors: Record<string, string> = {
    Cue: '#fff9ed', Black8: '#242035', Yellow: '#ffcf30', Blue: '#358bff',
    Red: '#ff473e', Violet: '#bd71ff', Orange: '#ff842e', Felt: '#13785b',
    Rail: '#a36239', Pocket: '#09121c', Aim: '#ecffbd',
};

@ccclass('TableGame')
export class TableGame extends Component {
    private camera!: Camera;
    private cue!: RigidBody;
    private balls: RigidBody[] = [];
    private holes: Node[] = [];
    private dots: Node[] = [];
    private origin = new Vec2();
    private shot = new Vec3();
    private finger: number | null = null;
    private speed = new Vec3();
    private elapsed = 0;
    private moving = false;
    private homes = new Map<RigidBody, Vec3>();

    start() {
        this.camera = this.node.scene.getComponentInChildren(Camera)!;
        const cube = utils.createMesh(primitives.box());
        const sphere = utils.createMesh(primitives.sphere(0.5, { segments: 20 }));
        const surface = new PhysicsMaterial();
        surface.restitution = 0.95;
        surface.friction = 0.02;
        const materials = new Map<string, Material>();
        const draw = (node: Node, kind: string, round: boolean) => {
            if (!materials.has(kind)) {
                const material = new Material();
                material.initialize({ effectName: 'builtin-unlit' });
                material.setProperty('mainColor', new Color().fromHEX(colors[kind]));
                materials.set(kind, material);
            }
            const renderer = node.addComponent(MeshRenderer);
            renderer.mesh = round ? sphere : cube;
            renderer.setSharedMaterial(materials.get(kind)!, 0);
        };
        for (const node of this.node.scene.children) {
            if (node.name === 'Felt') draw(node, 'Felt', false);
            else if (node.name.startsWith('Rail')) {
                draw(node, 'Rail', false);
                node.addComponent(BoxCollider).sharedMaterial = surface;
            } else if (node.name.startsWith('Pocket')) {
                draw(node, 'Pocket', true);
                this.holes.push(node);
            } else if (colors[node.name]) {
                draw(node, node.name, true);
                const body = node.addComponent(RigidBody);
                body.useGravity = false;
                body.linearFactor = new Vec3(1, 0, 1);
                body.linearDamping = 0.65;
                body.angularDamping = 0.8;
                node.addComponent(SphereCollider).sharedMaterial = surface;
                this.balls.push(body);
                this.homes.set(body, node.position.clone());
                if (node.name === 'Cue') this.cue = body;
            }
        }
        for (let i = 0; i < 40; i++) {
            const dot = new Node('Aim');
            dot.parent = this.node;
            dot.setScale(0.11, 0.11, 0.11);
            draw(dot, 'Aim', true);
            dot.active = false;
            this.dots.push(dot);
        }
        this.resize();
        console.log('RageBreak ready', this.balls.length, this.holes.length);
    }

    onEnable() {
        input.on(Input.EventType.TOUCH_START, this.begin, this);
        input.on(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.on(Input.EventType.TOUCH_END, this.release, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.cancel, this);
    }

    onDisable() {
        input.off(Input.EventType.TOUCH_START, this.begin, this);
        input.off(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.off(Input.EventType.TOUCH_END, this.release, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.cancel, this);
        this.cancel();
    }

    private resize() {
        const { width, height } = screen.windowSize;
        this.camera.orthoHeight = Math.max(13.6, 7.1 * height / Math.max(1, width));
    }

    private begin(event: EventTouch) {
        if (!this.cue || this.moving || this.finger !== null) return;
        this.finger = event.getID();
        this.origin.set(event.getLocation());
    }

    private drag(event: EventTouch) {
        if (event.getID() !== this.finger) return;
        const point = event.getLocation();
        const { width, height } = screen.windowSize;
        const fraction = Vec2.distance(point, this.origin) / Math.min(width, height);
        this.shot.set(this.origin.x - point.x, 0, point.y - this.origin.y).normalize();
        const dir = this.shot.clone();
        this.shot.multiplyScalar(fraction < 0.02 ? 0 : Math.min(1, fraction * 4) * 24);
        const pos = this.cue.node.position.clone();
        let visible = this.shot.length() > 0;
        let reflected = false;
        for (const dot of this.dots) {
            pos.x += dir.x * 0.36;
            pos.z += dir.z * 0.36;
            if (this.inPocket(pos)) visible = false;
            if (Math.abs(pos.x) > 5.5 || Math.abs(pos.z) > 11.5) {
                if (reflected) visible = false;
                reflected = true;
                if (Math.abs(pos.x) > 5.5) {
                    pos.x = Math.sign(pos.x) * 11 - pos.x;
                    dir.x *= -1;
                }
                if (Math.abs(pos.z) > 11.5) {
                    pos.z = Math.sign(pos.z) * 23 - pos.z;
                    dir.z *= -1;
                }
            }
            if (this.balls.some(b => b !== this.cue && b.node.active && Vec3.distance(pos, b.node.position) < 1)) visible = false;
            dot.active = visible;
            if (visible) dot.setPosition(pos.x, 0.52, pos.z);
        }
    }

    private cancel() {
        this.finger = null;
        for (const dot of this.dots) dot.active = false;
    }

    private release(event: EventTouch) {
        if (event.getID() !== this.finger) return;
        this.drag(event);
        this.cancel();
        if (!this.shot.length()) return;
        this.cue.applyImpulse(this.shot);
        this.elapsed = 0;
        this.moving = true;
    }

    private inPocket(p: Readonly<Vec3>) {
        return this.holes.some(h => Math.hypot(p.x - h.position.x, p.z - h.position.z) < 0.88);
    }

    update(dt: number) {
        this.resize();
        if (!this.moving) return;
        this.elapsed += dt;
        let settled = this.elapsed > 0.2;
        for (const ball of this.balls) {
            if (!ball.node.active) continue;
            const pos = ball.node.position;
            if (this.inPocket(pos) || Math.abs(pos.x) > 6.6 || Math.abs(pos.z) > 12.6) {
                ball.clearState();
                ball.node.active = false;
                continue;
            }
            ball.getLinearVelocity(this.speed);
            if (this.speed.length() > 0.2) settled = false;
        }
        if (!settled && this.elapsed < 4) return;
        this.moving = false;
        const cleared = !this.balls.some(b => b !== this.cue && b.node.active);
        for (const ball of this.balls) {
            if (ball.node.active) ball.clearState();
            if (cleared) {
                ball.node.setPosition(this.homes.get(ball)!);
                ball.node.active = true;
            }
        }
        if (!this.cue.node.active) {
            for (let z = 9; z >= -9; z -= 2) {
                const point = new Vec3(0, 0, z);
                if (this.balls.some(b => b.node.active && Vec3.distance(point, b.node.position) < 1.05)) continue;
                this.cue.node.setPosition(point);
                this.cue.node.active = true;
                break;
            }
        }
    }
}
