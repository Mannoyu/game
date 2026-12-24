import { Camera, Color, EffectAsset, game, Game, Material, Mesh, MeshRenderer, Node, primitives, Quat, resources, Texture2D,
    utils, Vec3, Vec4 } from 'cc';
import { EDITOR } from 'cc/env';
import { Ball } from '../gameplay/PhysicsTable';
import { ShotController } from '../gameplay/ShotController';

function load<T extends Mesh | Texture2D | EffectAsset>(path: string, type: new () => T) {
    return new Promise<T>((resolve, reject) => resources.load(path, type, (error, asset) => {
        if (error) reject(error);
        else resolve(asset);
    }));
}

function loadTable() {
    return Promise.all([
        load('ClubSurface', EffectAsset), load('Table/Table', Mesh), load('Ball/Ball', Mesh), load('Cue/Cue', Mesh),
        ...['Walnut', 'Ivory', 'Shade', 'Maple', 'Club', 'Royal', 'Studio'].map(name => load(name + '/texture', Texture2D)),
    ] as const);
}

// Use the splash interval for mesh reads, texture decode and GPU upload.
let opening: ReturnType<typeof loadTable> | undefined;
if (!EDITOR) game.once(Game.EVENT_GAME_INITED, () => {
    opening = loadTable();
    opening.catch(() => { opening = undefined; });
});

function child(parent: Node, name: string) {
    const node = new Node(name);
    node.parent = parent;
    return node;
}

export class TableArt {
    private materials: Material[] = [];
    private paint: Material[] = [];
    atlas!: Texture2D;
    private photo?: Promise<Texture2D>;
    private sphere!: Mesh;
    private plane = utils.createMesh(primitives.plane({ width: 1, length: 1, widthSegments: 1, lengthSegments: 1 }));
    private shade!: Material;
    private white!: Material;
    private flashing = new Map<Ball, number>();
    private sinks: { renderer: MeshRenderer, time: number, origin: Vec3 }[] = [];
    private stick!: Node;
    private shadow = new Map<Ball, Node>();
    private visual = new Map<Ball, MeshRenderer>();
    private readonly tip = new Vec3();
    private assets: (Mesh | Texture2D | EffectAsset)[] = [];
    private readonly roll = new Map<Ball, { previous: Vec3, settling: number }>();
    private readonly axis = new Vec3();
    private readonly rotation = new Quat();

    constructor(private root: Node) {}

    async init() {
        const [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, studio] = await (opening ?? loadTable());
        opening = undefined;
        if (!this.root.isValid) return;
        this.assets = [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, studio];
        this.atlas = atlas;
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
        cabinet.setProperty('studioMap', studio);
        this.materials.push(cabinet);
        this.render(child(this.root, 'Walnut'), table, cabinet);
        const palette = ['#fff9e9','#ffb512','#1553d7','#d70e18','#8533b9','#fe6210','#069258','#941933','#0d0e16'];
        for (let i = 0; i < palette.length; i++) {
            const paint = new Material();
            paint.initialize({ effectAsset: surface, defines: { BALL_SURFACE: true, USE_INSTANCING: true } });
            paint.setProperty('surfaceMap', ivory);
            paint.setProperty('studioMap', studio);
            const rgb = new Color().fromHEX(palette[i]);
            paint.setProperty('tint', new Vec4(rgb.r / 255, rgb.g / 255, rgb.b / 255, i));
            this.materials.push(paint);
            this.paint.push(paint);
        }
        this.stick = child(this.root, 'Maple');
        const varnish = new Material();
        varnish.initialize({ effectAsset: surface, defines: { CUE_SURFACE: true } });
        varnish.setProperty('surfaceMap', maple);
        varnish.setProperty('studioMap', studio);
        this.materials.push(varnish);
        this.render(this.stick, cue, varnish);
        this.stick.active = false;
    }

    detail() {
        if (!this.photo) {
            this.photo = load('Detail/texture', Texture2D).then(texture => {
                if (this.root.isValid) {
                    texture.addRef();
                    this.assets.push(texture);
                }
                return texture;
            }).catch(error => {
                this.photo = undefined;
                throw error;
            });
        }
        return this.photo;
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
        if (!this.visual.has(ball)) {
            const skin = child(ball.node, 'Lacquer');
            this.visual.set(ball, this.render(skin, this.sphere, this.paint[ball.number]));
            const node = child(this.root, 'Contact shadow');
            this.render(node, this.plane, this.shade);
            const size = ball.role === 'split' ? 1.44 : 2.55;
            node.setScale(size, 1, size);
            this.shadow.set(ball, node);
            this.roll.set(ball, { previous: new Vec3(), settling: 0 });
        }
        const roll = this.roll.get(ball)!;
        roll.previous.set(ball.position);
        roll.settling = 0;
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
        this.stick.active = false;
        for (const item of this.sinks) item.renderer.node.active = false;
        this.flashing.clear();
    }

    update(dt: number, cue: Ball, shot: ShotController, camera: Camera) {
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
            if (ball.number) this.rollNumber(ball, camera, dt);
        }
        this.stick.active = !!shot.power || shot.contact;
        if (this.stick.active) this.positionCue(cue.position, shot);
    }

    private rollNumber(ball: Ball, camera: Camera, dt: number) {
        const skin = this.visual.get(ball)!.node;
        const roll = this.roll.get(ball)!;
        const dx = ball.position.x - roll.previous.x;
        const dz = ball.position.z - roll.previous.z;
        roll.previous.set(ball.position);
        // Integrate the actual travel, including slow motion and rail deflections.
        if (ball.velocity.lengthSqr() >= 4) {
            const distance = Math.hypot(dx, dz);
            if (distance < .00001) return;
            this.axis.set(dz / distance, 0, -dx / distance);
            Quat.fromAxisAngle(this.rotation, this.axis, distance / .5);
            Quat.multiply(this.rotation, this.rotation, skin.rotation);
            Quat.normalize(this.rotation, this.rotation);
            roll.settling = .4;
        } else {
            // Ease back to a legible number as knockback ends and pursuit resumes.
            const eye = this.axis.set(camera.node.position).subtract(ball.position);
            const pitch = Math.atan2(Math.hypot(eye.x, eye.z), eye.y) * 180 / Math.PI;
            const yaw = Math.atan2(eye.x, eye.z) * 180 / Math.PI;
            const tilt = (ball.id % 5 - 2) * 6;
            Quat.fromEuler(this.rotation, pitch - 8, yaw + tilt, tilt * .5);
            if (roll.settling > 0) {
                roll.settling = Math.max(0, roll.settling - dt);
                Quat.slerp(this.rotation, skin.rotation, this.rotation, 1 - Math.exp(-13 * dt));
            }
        }
        skin.setRotation(this.rotation);
    }

    private positionCue(origin: Readonly<Vec3>, shot: ShotController) {
        const dx = -shot.direction.x;
        const dz = -shot.direction.z;
        // Inflate the 12 x 24 playing field's rails by the butt radius. The highest
        // lip in Royal.blend is 0.36 above ball centre. Lift the entire draw axis.
        const radius = .16;
        const side = dx ? (6 - radius - Math.sign(dx) * origin.x) / Math.abs(dx) : Infinity;
        const end = dz ? (12 - radius - Math.sign(dz) * origin.z) / Math.abs(dz) : Infinity;
        const distance = Math.max(0, Math.min(side, end));
        // Cushion nose is 0.175 high. The brass and leather sit farther out.
        const pitch = Math.max(.085, Math.atan2(.175 + radius + .025, distance),
            Math.atan2(.36 + radius + .025, distance + .24));
        const pull = .5 + 1.22 * shot.drawPower;
        const reach = pull * Math.cos(pitch);
        this.tip.set(origin.x + dx * reach, origin.y + pull * Math.sin(pitch), origin.z + dz * reach);
        this.stick.setRotationFromEuler(pitch * 180 / Math.PI, Math.atan2(-dx, -dz) * 180 / Math.PI, 0);
        this.stick.setPosition(this.tip);
    }

    dispose() {
        this.plane.destroy();
        for (const material of this.materials) material.destroy();
        for (const asset of this.assets) asset.decRef();
    }
}
