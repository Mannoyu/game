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
    const frame = ['Table', 'Pocket0', 'Pocket1', 'Pocket2', 'Pocket3', 'Pocket4', 'Pocket5'];
    return Promise.all([
        load('ClubSurface', EffectAsset), Promise.all(frame.map(name => load('Table/' + name, Mesh))),
        load('Table/Slate', Mesh), load('Ball/Ball', Mesh), load('Cue/Cue', Mesh),
        ...['Walnut', 'Ivory', 'Shade', 'Maple', 'Club', 'Royal', 'Studio', 'Bed', 'Alloy', 'Finish', 'Salon']
            .map(name => load(name + '/texture', Texture2D)),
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

// The pole of the numbered insert is local +Y. Roll around that pole last,
// as in the Y-up conversion of the source scene's Z-X-Z rotation.
function orientBall(rotation: Quat, yaw: number, pitch: number, roll: number) {
    const rad = Math.PI / 180;
    Quat.fromAxisAngle(rotation, Vec3.UP, yaw * rad);
    Quat.rotateX(rotation, rotation, pitch * rad);
    Quat.rotateY(rotation, rotation, roll * rad);
}

// Four inward-facing walls share the baked club elevation. The camera can
// look across the floor from any bank without seeing the end of the parquet.
function salonWalls() {
    const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
    const corners = [[-22,-28], [22,-28], [22,28], [-22,28]];
    for (let i = 0; i < corners.length; i++) {
        const [x, z] = corners[i];
        const [endX, endZ] = corners[(i + 1) % corners.length];
        const offset = 4*i;
        positions.push(x,-13.5,z, endX,-13.5,endZ, endX,6.5,endZ, x,6.5,z);
        uvs.push(0,1, 1,1, 1,0, 0,0);
        indices.push(offset,offset+1,offset+2, offset,offset+2,offset+3);
    }
    return utils.createMesh({ positions, uvs, indices });
}

export class TableArt {
    private materials: Material[] = [];
    private paint: Material[] = [];
    private cabinet!: Material;
    private cloth!: Material;
    private display?: Node;
    private hidden: Node[] = [];
    atlas!: Texture2D;
    private photo?: Promise<Texture2D>;
    private sphere!: Mesh;
    private walls = salonWalls();
    private plane = utils.createMesh(primitives.plane({ width: 1, length: 1, widthSegments: 1, lengthSegments: 1 }));
    private shade!: Material;
    private readonly pigments: Float32Array[] = [];
    private readonly neighbour = new Float32Array(4);
    private readonly reflection = new Float32Array(4);
    private readonly shadowTilt = new Quat();
    private readonly cueLight = new Vec4();
    private readonly impactLight = new Vec4();
    private readonly shaftShadow = new Vec4();
    private rageGlow = 0;
    private flashing = new Map<Ball, number>();
    private sinks: { renderer: MeshRenderer, time: number, origin: Vec3 }[] = [];
    private stick!: Node;
    private shadow = new Map<Ball, Node>();
    private visual = new Map<Ball, MeshRenderer>();
    private readonly tip = new Vec3();
    private assets: (Mesh | Texture2D | EffectAsset)[] = [];

    constructor(private root: Node) {}

    async init() {
        const [surface, frame, slate, sphere, cue, felt, ivory, shade, maple, club, atlas, studio, bed, alloy, finish, salon] = await (opening ?? loadTable());
        opening = undefined;
        if (!this.root.isValid) return;
        this.assets = [surface, ...frame, slate, sphere, cue, felt, ivory, shade, maple, club, atlas, studio, bed, alloy, finish, salon];
        this.atlas = atlas;
        for (const asset of this.assets) asset.addRef();
        this.sphere = sphere;
        this.shade = this.material(shade, true, true);
        const floor = child(this.root, 'Club');
        floor.setPosition(0, -13.49, 0);
        floor.setScale(74, 1, 74);
        floor.setRotationFromEuler(0, 180, 0);
        this.render(floor, this.plane, this.material(club));
        this.render(child(this.root, 'Salon'), this.walls, this.material(salon));
        const cloth = this.cloth = new Material();
        cloth.initialize({ effectAsset: surface, defines: { BED_SURFACE: true } });
        cloth.setProperty('surfaceMap', felt);
        cloth.setProperty('bedMap', bed);
        this.materials.push(cloth);
        this.render(child(this.root, 'Slate'), slate, cloth);
        const cabinet = this.cabinet = new Material();
        cabinet.initialize({ effectAsset: surface });
        cabinet.setProperty('surfaceMap', felt);
        cabinet.setProperty('alloyMap', alloy);
        cabinet.setProperty('finishMap', finish);
        cabinet.setProperty('studioMap', studio);
        this.materials.push(cabinet);
        // Independent bounds let Creator cull offscreen pocket hardware.
        for (const part of frame) this.render(child(this.root, part.name), part, cabinet);
        const palette = ['#fff9e9','#ffaf0b','#1349d6','#d8090c','#8533b9','#fe6210','#069258','#941933','#101013'];
        for (let i = 0; i < palette.length; i++) {
            const rgb = new Color().fromHEX(palette[i]);
            const pigment = new Float32Array([rgb.r / 255, rgb.g / 255, rgb.b / 255, i]);
            this.pigments.push(pigment);
            // A single instanced draw covers all numbers. Devices without
            // instancing still need a uniform per colour.
            if (this.paint[0]?.passes[0].batchingScheme) continue;
            const paint = new Material();
            paint.initialize({ effectAsset: surface, defines: { BALL_SURFACE: true, USE_INSTANCING: true } });
            paint.setProperty('surfaceMap', ivory);
            paint.setProperty('studioMap', studio);
            paint.setProperty('tint', new Vec4(pigment[0], pigment[1], pigment[2], i));
            this.materials.push(paint);
            this.paint.push(paint);
        }
        this.stick = child(this.root, 'Maple');
        const varnish = new Material();
        varnish.initialize({ effectAsset: surface, defines: { CUE_SURFACE: true } });
        varnish.setProperty('surfaceMap', maple);
        varnish.setProperty('studioMap', studio);
        this.materials.push(varnish);
        const stick = this.render(this.stick, cue, varnish);
        // WebGL links programs on the first gpuShader access. Resolve the cue's
        // actual submodel variant before the loading cover is dismissed.
        const program = stick.model?.subModels[0]?.shaders[0];
        if (program && 'gpuShader' in program) void program.gpuShader;
        this.stick.active = false;
    }

    dress(outfit: Outfit) {
        const tint = (hex: string, id = 0) => {
            const rgb = new Color().fromHEX(hex);
            return new Vec4(rgb.r / 255, rgb.g / 255, rgb.b / 255, id);
        };
        const frame = finishes.frame[outfit.frame];
        const cloth = tint(finishes.cloth[outfit.cloth].color, outfit.balls);
        this.cloth.setProperty('clothTint', cloth);
        this.cabinet.setProperty('clothTint', cloth);
        this.cabinet.setProperty('frameTint', tint(frame.color, outfit.frame));
        this.cabinet.setProperty('trimTint', tint(frame.metal!));
        for (const material of this.paint) material.setProperty('clothTint', cloth);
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
        this.cloth.setProperty('cueLight', new Vec4(5.07, 10.73, 0, 1));
        this.cloth.setProperty('impactLight', new Vec4());
        this.cloth.setProperty('shaftShadow', new Vec4());
        for (const skin of this.visual.values()) hide(skin.node);
        for (const node of this.shadow.values()) hide(node);
        for (const sink of this.sinks) hide(sink.renderer.node);
        if (!this.display) {
            this.display = child(this.root, 'Club showcase');
            // Leave room behind the front pair for the eight through the whole dolly.
            const layout = [[0, 5.07, 10.73, 0, 0, 0], [1, 2.64, 10.62, 39, 56, -9],
                [8, 2.17, 9.05, 33, 54, 8], [3, 3.42, 9.73, 32, 57, -4]];
            const rotation = new Quat();
            for (const [number, x, z, yaw, pitch, roll] of layout) {
                const skin = child(this.display, 'Sample');
                skin.setPosition(x, 0, z);
                orientBall(rotation, yaw, pitch, roll);
                skin.setRotation(rotation);
                const renderer = this.renderBall(skin, number);
                const nearest = layout.filter(item => item[0] !== number).sort((a, b) =>
                    Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z))[0];
                this.reflectBall(renderer, nearest[1], nearest[2], .5, nearest[0], 0);
                const shadow = child(this.display, 'Contact shadow');
                this.placeShadow(shadow, x, z);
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
        // Let opaque table geometry reject the hidden floor and wall pixels.
        if (!alpha) material.passes[0].setPriority(0xff);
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

    private renderBall(node: Node, number: number) {
        const renderer = this.render(node, this.sphere, this.paint[number] ?? this.paint[0]);
        if (this.paint.length === 1) renderer.setInstancedAttribute('a_pigment', this.pigments[number]);
        return renderer;
    }

    private repaint(renderer: MeshRenderer, number: number) {
        if (this.paint.length === 1) renderer.setInstancedAttribute('a_pigment', this.pigments[number]);
        else renderer.setSharedMaterial(this.paint[number], 0);
    }

    show(ball: Ball) {
        this.flashing.delete(ball);
        if (!this.visual.has(ball)) {
            const skin = child(ball.node, 'Lacquer');
            // Split balls share the physics plane but their smaller shells still touch the bed.
            if (ball.role === 'split') skin.setPosition(0, .5 - .5 / ball.node.scale.y, 0);
            this.visual.set(ball, this.renderBall(skin, ball.number));
            const node = child(this.root, 'Contact shadow');
            this.render(node, this.plane, this.shade);
            this.shadow.set(ball, node);
        } else this.repaint(this.visual.get(ball)!, ball.number);
        // Start the inserts on the upper hemisphere. As the balls approach the
        // cue their actual rolling motion brings the numbers into view.
        const offset = (ball.number % 3 - 1) * 9;
        const pitch = ball.number ? -16 + 10 * Math.sin(ball.position.z * 4) : 24;
        orientBall(ball.shell, 35 + offset, pitch, offset - 5);
        const renderer = this.visual.get(ball)!;
        renderer.node.setRotation(ball.shell);
    }

    flash(id: number, point: Readonly<Vec3>) {
        this.impactLight.set(point.x, point.z, 1, 1.75);
        for (const ball of this.visual.keys()) {
            if (ball.id === id && ball.node.active) {
                this.flashing.set(ball, .085);
                break;
            }
        }
    }

    private placeShadow(node: Node, x: number, z: number, diameter = 1) {
        if (node.position.x === x && node.position.z === z && node.position.y === -.488 &&
            node.scale.z === 2.55 * diameter) return;
        node.setPosition(x, -.488, z);
        // The shadow and the reflected shade use the same centre as ClubSurface.
        const yaw = Math.atan2(-z - 2, x + 3);
        Quat.fromAxisAngle(this.shadowTilt, Vec3.UP, yaw);
        node.setRotation(this.shadowTilt);
        const size = 2.55 * diameter;
        const oblique = Math.hypot(x + 3, z + 2) / 14;
        node.setScale(size * (.65 + .37 * oblique), 1, size);
    }

    private reflectBall(renderer: MeshRenderer, x: number, z: number, radius: number, number: number, flash: number, glow = 0) {
        const tint = this.pigments[number];
        this.neighbour[0] = x;
        this.neighbour[1] = z;
        this.neighbour[2] = radius;
        this.neighbour[3] = flash;
        this.reflection[0] = tint[0];
        this.reflection[1] = tint[1];
        this.reflection[2] = tint[2];
        this.reflection[3] = glow;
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
            closest ? .5 * closest.node.scale.x : 0, closest?.number ?? 0, (this.flashing.get(ball) ?? 0) / .085,
            ball.role === 'cue' ? this.rageGlow : 0);
    }

    sink(position: Vec3, number: number, id: number) {
        let item = this.sinks.find(s => !s.renderer.node.active);
        if (!item) {
            const renderer = this.renderBall(child(this.root, 'Sunk'), number);
            item = { renderer, time: 0, origin: new Vec3() };
            this.sinks.push(item);
        } else {
            item.renderer.node.active = true;
            this.repaint(item.renderer, number);
        }
        for (const ball of this.visual.keys()) {
            if (ball.id === id) {
                item.renderer.node.setRotation(ball.shell);
                break;
            }
        }
        item.origin.set(position);
        item.time = 0;
    }

    reset() {
        this.stick.active = false;
        this.rageGlow = this.impactLight.z = 0;
        for (const item of this.sinks) item.renderer.node.active = false;
        this.flashing.clear();
    }

    update(dt: number, cue: Ball, shot: ShotController, active: readonly Ball[], raging: boolean) {
        this.rageGlow += ((raging ? 1 : 0) - this.rageGlow) * (1 - Math.exp(-11 * dt));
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
            this.placeShadow(node, ball.position.x, ball.position.z, ball.node.scale.x);
            const renderer = this.visual.get(ball)!;
            renderer.node.setRotation(ball.shell);
            this.shadeBall(ball, renderer, active);
        }
        this.stick.active = !!shot.power || shot.contact;
        if (this.stick.active) this.positionCue(cue.position, shot);
        else this.shaftShadow.w = 0;
        this.cueLight.set(cue.position.x, cue.position.z, this.rageGlow, cue.node.active ? 1 : 0);
        this.cloth.setProperty('cueLight', this.cueLight);
        this.cloth.setProperty('shaftShadow', this.shaftShadow);
        this.cloth.setProperty('impactLight', this.impactLight);
        this.impactLight.z *= Math.exp(-16 * dt);
        this.impactLight.w = .58 + 1.17 * this.impactLight.z;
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
        // The cloth rises from the nose to the top of the cushion backing.
        const pitch = Math.max(.085, Math.atan2(.201 + radius + .025, distance),
            Math.atan2(.36 + radius + .025, distance + .24));
        const pull = .5 + 1.22 * shot.drawPower;
        const reach = pull * Math.cos(pitch);
        this.tip.set(origin.x + dx * reach, origin.y + pull * Math.sin(pitch), origin.z + dz * reach);
        this.shaftShadow.set(dx, dz, reach, Math.tan(pitch));
        this.stick.setRotationFromEuler(pitch * 180 / Math.PI, Math.atan2(-dx, -dz) * 180 / Math.PI, 0);
        this.stick.setPosition(this.tip);
    }

    dispose() {
        this.plane.destroy();
        this.walls.destroy();
        for (const material of this.materials) material.destroy();
        for (const asset of this.assets) asset.decRef();
    }
}
