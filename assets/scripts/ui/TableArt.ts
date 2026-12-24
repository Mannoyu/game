import { Camera, Color, EffectAsset, Material, Mesh, MeshRenderer, Node, primitives, resources, Texture2D,
    utils, Vec3, Vec4 } from 'cc';
import { Ball } from '../gameplay/PhysicsTable';
import { ShotController } from '../gameplay/ShotController';

function load<T extends Mesh | Texture2D | EffectAsset>(path: string, type: new () => T) {
    return new Promise<T>((resolve, reject) => resources.load(path, type, (error, asset) => {
        if (error) reject(error);
        else resolve(asset);
    }));
}

function child(parent: Node, name: string) {
    const node = new Node(name);
    node.parent = parent;
    return node;
}

export class TableArt {
    private materials: Material[] = [];
    private paint: Material[] = [];
    atlas!: Texture2D;
    detail!: Texture2D;
    private sphere!: Mesh;
    private plane = utils.createMesh(primitives.plane({ width: 1, length: 1, widthSegments: 1, lengthSegments: 1 }));
    private shade!: Material;
    private white!: Material;
    private flashing = new Map<Ball, number>();
    private sinks: { renderer: MeshRenderer, time: number, origin: Vec3 }[] = [];
    private stick!: Node;
    private shadow = new Map<Ball, Node>();
    private visual = new Map<Ball, MeshRenderer>();
    private lastPower = 0;
    private follow = 0;
    private aimOrigin = new Vec3();
    private assets: (Mesh | Texture2D | EffectAsset)[] = [];
    private readonly spin = new Map<Ball, number>();
    private readonly angles = new Vec3();

    constructor(private root: Node) {}

    async init() {
        const [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, detail] = await Promise.all([
            load('ClubSurface', EffectAsset), load('Table/Table', Mesh), load('Ball/Ball', Mesh), load('Cue/Cue', Mesh),
            ...['Walnut', 'Ivory', 'Shade', 'Maple', 'Club', 'Royal', 'Detail'].map(name => load(name + '/texture', Texture2D)),
        ] as const);
        if (!this.root.isValid) return;
        this.assets = [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, detail];
        this.atlas = atlas;
        this.detail = detail;
        this.white = new Material();
        this.white.initialize({ effectName: 'builtin-unlit' });
        this.white.setProperty('mainColor', new Color(255,241,190));
        this.materials.push(this.white);
        for (const asset of this.assets) asset.addRef();
        this.sphere = sphere;
        this.shade = this.material(shade, true, true);
        const floor = child(this.root, 'Club');
        floor.setPosition(0, -1.88, 0);
        floor.setScale(185, 1, 185);
        this.render(floor, this.plane, this.material(club));
        const base = child(this.root, 'Table shadow');
        base.setScale(43, 1, 72);
        base.setPosition(.3, -1.8, .5);
        this.render(base, this.plane, this.shade);
        const cabinet = new Material();
        cabinet.initialize({ effectAsset: surface });
        cabinet.setProperty('surfaceMap', felt);
        this.materials.push(cabinet);
        this.render(child(this.root, 'Walnut'), table, cabinet);
        const palette = ['#fff8e4','#ffb90a','#135de9','#e11219','#8f35c6','#ff640d','#079357','#8d1536','#15151c'];
        for (let i = 0; i < palette.length; i++) {
            const paint = new Material();
            paint.initialize({ effectAsset: surface, defines: { BALL_SURFACE: true, USE_INSTANCING: true } });
            paint.setProperty('surfaceMap', ivory);
            const rgb = new Color().fromHEX(palette[i]);
            paint.setProperty('tint', new Vec4(rgb.r / 255, rgb.g / 255, rgb.b / 255, i));
            this.materials.push(paint);
            this.paint.push(paint);
        }
        this.stick = child(this.root, 'Maple');
        this.render(this.stick, cue, this.material(maple));
        this.stick.active = false;
    }

    private material(texture: Texture2D, alpha = false, instanced = false) {
        const material = new Material();
        material.initialize({ effectName: 'builtin-unlit', technique: alpha ? 1 : 0,
            defines: { USE_TEXTURE: true, USE_INSTANCING: instanced } });
        material.setProperty('mainTexture', texture);
        this.materials.push(material);
        return material;
    }

    private render(node: Node, mesh: Mesh, material: Material) {
        const renderer = node.addComponent(MeshRenderer);
        renderer.mesh = mesh;
        renderer.setSharedMaterial(material, 0);
        return renderer;
    }

    show(ball: Ball) {
        this.flashing.delete(ball);
        this.spin.set(ball, 0);
        if (!this.visual.has(ball)) {
            const skin = child(ball.node, 'Lacquer');
            this.visual.set(ball, this.render(skin, this.sphere, this.paint[ball.number]));
            const node = child(this.root, 'Contact shadow');
            this.render(node, this.plane, this.shade);
            const size = ball.role === 'split' ? 1.44 : 2.55;
            node.setScale(size, 1, size);
            this.shadow.set(ball, node);
        }
        this.visual.get(ball)!.setSharedMaterial(this.paint[ball.number], 0);
    }

    flash(id: number) {
        for (const [ball, renderer] of this.visual) {
            if (ball.id === id && ball.node.active) {
                renderer.setSharedMaterial(this.white, 0);
                this.flashing.set(ball, .085);
                break;
            }
        }
    }

    sink(position: Vec3, number: number) {
        let item = this.sinks.find(s => !s.renderer.node.active);
        if (!item) {
            const renderer = this.render(child(this.root, 'Sunk'), this.sphere, this.paint[number]);
            renderer.node.setRotationFromEuler(28, 0, 0);
            item = { renderer, time: 0, origin: new Vec3() };
            this.sinks.push(item);
        }
        item.renderer.setSharedMaterial(this.paint[number], 0);
        item.renderer.node.active = true;
        item.origin.set(position);
        item.time = 0;
    }

    reset() {
        this.follow = this.lastPower = 0;
        for (const item of this.sinks) item.renderer.node.active = false;
        this.flashing.clear();
    }

    update(dt: number, cue: Ball, shot: ShotController, moving: boolean, camera: Camera) {
        for (const [ball, remaining] of this.flashing) {
            if (remaining > dt) this.flashing.set(ball, remaining-dt);
            else {
                this.visual.get(ball)!.setSharedMaterial(this.paint[ball.number],0);
                this.flashing.delete(ball);
            }
        }
        for (const item of this.sinks) {
            const node = item.renderer.node;
            if (!node.active) continue;
            const scale = Math.max(0, 1 - (item.time += dt) / .24);
            node.setPosition(item.origin.x, scale * .7 - .38, item.origin.z);
            node.setScale(scale,scale,scale);
            node.active = scale > 0;
        }
        for (const [ball, node] of this.shadow) {
            node.active = ball.node.active;
            if (!node.active) continue;
            node.setPosition(ball.position.x, -.488, ball.position.z);
            const skin = this.visual.get(ball)!.node;
            // Spin during knockback. Ease the number back into view for the next shot.
            const speed = ball.velocity.length();
            let spin = this.spin.get(ball)!;
            if (speed >= 2) spin = (spin + speed * dt * 114.59) % 360;
            else spin += (Math.round(spin / 180) * 180 - spin) * (1 - Math.exp(-12 * dt));
            this.spin.set(ball, spin);
            const eye = this.angles.set(camera.node.position).subtract(ball.position);
            const pitch = Math.atan2(Math.hypot(eye.x, eye.z), eye.y) * 180 / Math.PI;
            const yaw = Math.atan2(eye.x, eye.z) * 180 / Math.PI;
            const tilt = (ball.id % 5 - 2) * 8;
            skin.setRotationFromEuler(pitch - 8 + spin, yaw + tilt, tilt * .5);
        }
        if (shot.power) {
            this.aimOrigin.set(cue.position);
            this.lastPower = shot.power;
            this.follow = 0;
            this.stick.setRotationFromEuler(7, Math.atan2(shot.direction.x, shot.direction.z) * 180 / Math.PI, 0);
        } else if (this.lastPower && moving) {
            this.follow += dt;
            if (this.follow > .11) this.lastPower = 0;
        } else this.lastPower = 0;
        this.stick.active = this.lastPower > 0;
        if (this.stick.active) {
            const pull = .52 + (.2 + this.lastPower * 1.8) * Math.max(0, 1 - this.follow / .075);
            this.stick.setPosition(this.aimOrigin.x - shot.direction.x * pull, .08, this.aimOrigin.z - shot.direction.z * pull);
        }
    }

    dispose() {
        this.plane.destroy();
        for (const material of this.materials) material.destroy();
        for (const asset of this.assets) asset.decRef();
    }
}
