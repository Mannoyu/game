import { Color, EffectAsset, game, Game, Material, Mesh, MeshRenderer, Node, primitives, Quat, resources, Texture2D,
    utils, Vec3, Vec4 } from 'cc';
import { EDITOR } from 'cc/env';
import { finishes, Outfit } from '../core/ClubStyle';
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
        ...['Walnut', 'Ivory', 'Shade', 'Maple', 'Club', 'Royal', 'Studio', 'Bed', 'Alloy', 'Finish'].map(name => load(name + '/texture', Texture2D)),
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
    private cabinet!: Material;
    private display?: Node;
    private hidden: Node[] = [];
    atlas!: Texture2D;
    private photo?: Promise<Texture2D>;
    private sphere!: Mesh;
    private plane = utils.createMesh(primitives.plane({ width: 1, length: 1, widthSegments: 1, lengthSegments: 1 }));
    private shade!: Material;
    private readonly pigments: Vec4[] = [];
    private readonly neighbour = new Float32Array(4);
    private readonly reflection = new Float32Array(4);
    private readonly shadowTilt = new Quat();
    private flashing = new Map<Ball, number>();
    private sinks: { renderer: MeshRenderer, time: number, origin: Vec3 }[] = [];
    private stick!: Node;
    private shadow = new Map<Ball, Node>();
    private visual = new Map<Ball, MeshRenderer>();
    private readonly tip = new Vec3();
    private assets: (Mesh | Texture2D | EffectAsset)[] = [];

    constructor(private root: Node) {}

    async init() {
        const [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, studio, bed, alloy, finish] = await (opening ?? loadTable());
        opening = undefined;
        if (!this.root.isValid) return;
        this.assets = [surface, table, sphere, cue, felt, ivory, shade, maple, club, atlas, studio, bed, alloy, finish];
        this.atlas = atlas;
        for (const asset of this.assets) asset.addRef();
        this.sphere = sphere;
        this.shade = this.material(shade, true, true);
        const floor = child(this.root, 'Club');
        floor.setPosition(0, -13.49, 0);
        floor.setScale(74, 1, 74);
        floor.setRotationFromEuler(0, 180, 0);
        this.render(floor, this.plane, this.material(club));
        const cabinet = this.cabinet = new Material();
        cabinet.initialize({ effectAsset: surface });
        cabinet.setProperty('surfaceMap', felt);
        cabinet.setProperty('bedMap', bed);
        cabinet.setProperty('alloyMap', alloy);
        cabinet.setProperty('finishMap', finish);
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
            const pigment = new Vec4(rgb.r / 255, rgb.g / 255, rgb.b / 255, i);
            this.pigments.push(pigment);
            paint.setProperty('tint', pigment);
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

    dress(outfit: Outfit) {
        const tint = (hex: string, id = 0) => {
            const rgb = new Color().fromHEX(hex);
            return new Vec4(rgb.r / 255, rgb.g / 255, rgb.b / 255, id);
        };
        const frame = finishes.frame[outfit.frame];
        const cloth = tint(finishes.cloth[outfit.cloth].color, outfit.balls);
        this.cabinet.setProperty('clothTint', cloth);
        this.cabinet.setProperty('frameTint', tint(frame.color, outfit.frame));
        const trim = tint(frame.metal!);
        this.cabinet.setProperty('trimTint', trim);
        for (const material of this.paint) {
            material.setProperty('clothTint', cloth);
            material.setProperty('trimTint', trim);
        }
    }

    // The display uses the actual table and shaders. Only render nodes are hidden.
    showcase(visible: boolean) {
        if (!visible) {
            if (this.display) this.display.active = false;
            for (const node of this.hidden) node.active = true;
            this.hidden.length = 0;
            return;
        }
        const hide = (node: Node) => {
            if (node.active) this.hidden.push(node);
            node.active = false;
        };
        hide(this.stick);
        for (const skin of this.visual.values()) hide(skin.node);
        for (const node of this.shadow.values()) hide(node);
        for (const sink of this.sinks) hide(sink.renderer.node);
        if (!this.display) {
            this.display = child(this.root, 'Club showcase');
            const layout = [[0,5.04,10.8], [1,2.71,10.44], [8,2.41,9.42], [3,3.49,9.67]];
            for (const [number, x, z] of layout) {
                const skin = child(this.display, 'Sample');
                skin.setPosition(x, 0, z);
                skin.setRotationFromEuler(number ? 48 : 24, 36, (number - 4) * 4);
                const renderer = this.render(skin, this.sphere, this.paint[number]);
                const nearest = layout.filter(item => item[0] !== number).sort((a, b) =>
                    Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z))[0];
                this.reflectBall(renderer, nearest[1], nearest[2], .5, nearest[0], 0);
                const shadow = child(this.display, 'Contact shadow');
                this.placeShadow(shadow, x, z);
                shadow.setScale(2.55, 1, 2.55);
                this.render(shadow, this.plane, this.shade);
            }
        }
        this.display.active = true;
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
            // Split balls share the physics plane but their smaller shells still touch the bed.
            if (ball.role === 'split') skin.setPosition(0, .5 - .5 / ball.node.scale.y, 0);
            this.visual.set(ball, this.render(skin, this.sphere, this.paint[ball.number]));
            const node = child(this.root, 'Contact shadow');
            this.render(node, this.plane, this.shade);
            const size = ball.role === 'split' ? 1.44 : 2.55;
            node.setScale(size, 1, size);
            this.shadow.set(ball, node);
        }
        const tilt = (ball.id % 5 - 2) * 9;
        Quat.fromEuler(ball.shell, ball.number ? 48 + tilt * .45 : 24, 35 + tilt, tilt);
        const renderer = this.visual.get(ball)!;
        renderer.node.setRotation(ball.shell);
        renderer.setSharedMaterial(this.paint[ball.number], 0);
    }

    flash(id: number) {
        for (const ball of this.visual.keys()) {
            if (ball.id === id && ball.node.active) {
                this.flashing.set(ball, .085);
                break;
            }
        }
    }

    private placeShadow(node: Node, x: number, z: number) {
        node.setPosition(x, -.488, z);
        // The penumbra points away from the warm softbox at (-6, 14, -4).
        const yaw = Math.atan2(-z - 4, x + 6);
        Quat.fromAxisAngle(this.shadowTilt, Vec3.UP, yaw);
        node.setRotation(this.shadowTilt);
    }

    private reflectBall(renderer: MeshRenderer, x: number, z: number, radius: number, number: number, flash: number) {
        const tint = this.pigments[number];
        this.neighbour[0] = x;
        this.neighbour[1] = z;
        this.neighbour[2] = radius;
        this.neighbour[3] = flash;
        this.reflection[0] = tint.x;
        this.reflection[1] = tint.y;
        this.reflection[2] = tint.z;
        renderer.setInstancedAttribute('a_neighbour', this.neighbour);
        renderer.setInstancedAttribute('a_reflection', this.reflection);
    }

    // One nearby sphere per instance keeps reflection cost independent of the wave size.
    private shadeBall(ball: Ball, renderer: MeshRenderer, active: readonly Ball[]) {
        let closest: Ball | undefined;
        let best = 9;
        for (const other of active) {
            if (other === ball) continue;
            const dx = other.position.x - ball.position.x;
            const dz = other.position.z - ball.position.z;
            const gap = dx * dx + dz * dz;
            if (gap < best) {
                best = gap;
                closest = other;
            }
        }
        this.reflectBall(renderer, closest?.position.x ?? 0, closest?.position.z ?? 0,
            closest ? .5 * closest.node.scale.x : 0, closest?.number ?? 0, (this.flashing.get(ball) ?? 0) / .085);
    }

    sink(position: Vec3, number: number, id: number) {
        let item = this.sinks.find(s => !s.renderer.node.active);
        if (!item) {
            const renderer = this.render(child(this.root, 'Sunk'), this.sphere, this.paint[number]);
            item = { renderer, time: 0, origin: new Vec3() };
            this.sinks.push(item);
        }
        for (const ball of this.visual.keys()) {
            if (ball.id === id) {
                item.renderer.node.setRotation(ball.shell);
                break;
            }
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

    update(dt: number, cue: Ball, shot: ShotController, active: readonly Ball[]) {
        for (const [ball, remaining] of this.flashing) {
            if (remaining > dt) this.flashing.set(ball, remaining-dt);
            else this.flashing.delete(ball);
        }
        for (const item of this.sinks) {
            const node = item.renderer.node;
            if (!node.active) continue;
            const fall = Math.min(1, (item.time += dt) / .25);
            node.setPosition(item.origin.x, -1.78 * fall * fall, item.origin.z);
            node.active = fall < 1;
        }
        for (const [ball, node] of this.shadow) {
            node.active = ball.node.active;
            if (!node.active) continue;
            this.placeShadow(node, ball.position.x, ball.position.z);
            const renderer = this.visual.get(ball)!;
            renderer.node.setRotation(ball.shell);
            this.shadeBall(ball, renderer, active);
        }
        this.stick.active = !!shot.power || shot.contact;
        if (this.stick.active) this.positionCue(cue.position, shot);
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
