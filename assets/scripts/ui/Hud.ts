import { Camera, Canvas, Color, Graphics, Label, Layers, Node, screen, UITransform, Vec2, Vec3, view } from 'cc';
import { AimSegment } from '../gameplay/AimPredictor';
import { Ball } from '../gameplay/PhysicsTable';

const palette = new Map<string, Color>();
export function color(hex: string) {
    if (!palette.has(hex)) palette.set(hex, new Color().fromHEX(hex));
    return palette.get(hex)!;
}

export function layer(parent: Node, name: string) {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.parent = parent;
    return n;
}

export function label(parent: Node, name: string, size: number, hex = '#fff5d9') {
    const node = layer(parent, name);
    const text = node.addComponent(Label);
    text.fontSize = size;
    text.lineHeight = Math.ceil(size * 1.24);
    text.isBold = true;
    text.color = color(hex);
    text.cacheMode = Label.CacheMode.CHAR;
    return text;
}

export function rect(g: Graphics, x: number, y: number, w: number, h: number, r: number, hex: string) {
    g.fillColor = color(hex);
    g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w / 2, r));
    g.fill();
}

export function disc(g: Graphics, x: number, y: number, r: number, hex: string, width = 0) {
    g.circle(x, y, r);
    if (width) {
        g.strokeColor = color(hex);
        g.lineWidth = width;
        g.stroke();
    } else {
        g.fillColor = color(hex);
        g.fill();
    }
}

export class Hud {
    readonly root: Node;
    readonly effects: Graphics;
    private readonly header: Graphics;
    private readonly aim: Graphics;
    private readonly wave: Label;
    private readonly level: Label;
    private readonly hint: Label;
    private readonly combo: Label;
    private readonly temp = new Vec3();
    private size = new Vec2();
    private scale = 1;
    private last = '';
    height = 1280;

    constructor(scene: Node, private camera: Camera) {
        camera.visibility &= ~Layers.Enum.UI_2D;
        const canvasNode = layer(scene, 'Canvas');
        canvasNode.addComponent(UITransform);
        const canvas = canvasNode.addComponent(Canvas);
        const uiCamera = layer(canvasNode, 'HUD Camera').addComponent(Camera);
        uiCamera.projection = Camera.ProjectionType.ORTHO;
        uiCamera.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        uiCamera.visibility = Layers.Enum.UI_2D;
        uiCamera.priority = 10;
        uiCamera.near = 1;
        uiCamera.far = 2000;
        uiCamera.node.setPosition(0, 0, 1000);
        canvas.cameraComponent = uiCamera;
        this.root = layer(canvasNode, 'HUD');
        this.aim = layer(this.root, 'Aim').addComponent(Graphics);
        this.effects = layer(this.root, 'Effects').addComponent(Graphics);
        this.header = layer(this.root, 'Status').addComponent(Graphics);
        this.wave = label(this.root, 'Wave', 35);
        this.level = label(this.root, 'Level', 21, '#ffdc8f');
        this.hint = label(this.root, 'Guide', 25);
        this.combo = label(this.root, 'Combo', 32, '#ffd17b');
        this.resize();
    }

    resize() {
        const { width, height } = screen.windowSize;
        if (width === this.size.x && height === this.size.y) return false;
        this.size.set(width, height);
        const visible = view.getVisibleSize();
        const unit = Math.min(visible.width, visible.height * .57) / 720;
        this.height = visible.height / unit;
        this.scale = this.height / height;
        this.root.setScale(unit, unit, unit);
        this.camera.node.setRotationFromEuler(-70, 0, 0);
        this.camera.node.setPosition(0, 30, 30 * Math.tan(Math.PI / 9) - .11);
        this.camera.orthoHeight = Math.max(this.height * 7.78 / 720, this.height * 13.05 / (this.height - 242));
        this.last = '';
        return true;
    }

    local(point: Vec2) {
        return new Vec2((point.x - this.size.x / 2) * this.scale, (point.y - this.size.y / 2) * this.scale);
    }

    project(p: Readonly<Vec3>, out = new Vec3()) {
        this.camera.worldToScreen(p, out);
        out.set((out.x - this.size.x / 2) * this.scale, (out.y - this.size.y / 2) * this.scale, 0);
        return out;
    }

    get unit() { return this.height / (2 * this.camera.orthoHeight); }

    status(hp: number, wave: number, level: number, xp: number, combo: number, hint: string, power: number) {
        const top = Math.min(this.height / 2 - 62, this.unit * 12.6 + 79);
        const bottom = -top;
        const info = [hp, wave, level, xp, combo, hint, Math.round(power * 100)].join('/');
        if (info === this.last) return;
        this.last = info;
        const g = this.header;
        g.clear();
        this.wave.node.setPosition(0, top + 5);
        this.wave.string = '第 ' + wave + ' / 5 波';
        this.level.node.setPosition(190, top + 16);
        this.level.string = 'LV.' + level + '   ' + xp + '/15';
        this.hint.node.setPosition(0, bottom);
        this.hint.string = power ? '力度   ' + Math.round(power * 100) + '%' : hint;
        this.combo.node.setPosition(0, bottom);
        this.combo.string = combo && !hint && !power ? combo + '  连击' : '';
        for (let i = 0; i < 5; i++) {
            this.heart(-310 + i * 42, top, i < hp);
            rect(g, (i - 2) * 28, top - 27, 22, 5, 2, i < wave ? '#ffcd70' : '#3c5458');
        }
        rect(g, 190, top - 11, 132, 11, 5, '#07171f');
        if (xp) rect(g, 124 + xp * 4.4, top - 11, xp * 8.8, 9, 4, '#64f5b5');
        disc(g, 310, top, 32, '#315059');
        disc(g, 310, top + 1, 30, '#19333b');
        for (const sign of [-1, 1]) {
            rect(g, 310 + sign * 8, top + 1, 8, 26, 3, '#ffeec5');
            if (hint || power) rect(g, sign * 224, bottom, 105, 2, 1, '#ba9762');
        }
        if (power) {
            rect(g, 0, bottom - 34, 450, 12, 6, '#34474c');
            rect(g, 225 * (power - 1), bottom - 34, 450 * power, 12, 6, power > .88 ? '#ffc75b' : '#6dfac2');
        }
    }

    isPause(point: Vec2) {
        const top = Math.min(this.height / 2 - 62, this.unit * 12.6 + 79);
        return Math.hypot(point.x - 310, point.y - top) <= 44;
    }

    private heart(x: number, y: number, full: boolean) {
        const g = this.header;
        for (const offset of [-3, 0]) {
            const cy = y + offset;
            g.fillColor = color(!full ? '#3a5157' : offset ? '#a52937' : '#ff545c');
            g.moveTo(x, cy - 16);
            g.bezierCurveTo(x - 39, cy + 10, x - 10, cy + 24, x, cy + 10);
            g.bezierCurveTo(x + 10, cy + 24, x + 39, cy + 10, x, cy - 16);
            g.fill();
        }
        if (full) disc(g, x - 10, y + 9, 3.5, '#ffd6be');
    }

    guide(path: AimSegment[], cue: Ball, time: number) {
        const g = this.aim;
        g.clear();
        const radius = this.unit * .5;
        if (!path.length) {
            const pos = this.project(cue.position, this.temp);
            disc(g, pos.x, pos.y, radius + 7 + 2 * Math.sin(time * 4), '#ffdc86', 2.3);
            return;
        }
        for (const segment of path) {
            const a = this.project(segment.start);
            const b = this.project(segment.end);
            const length = Vec3.distance(a, b);
            for (let i = radius + 3; i < length - 3; i += 16) {
                const p = Vec3.lerp(this.temp, a, b, i / length);
                disc(g, p.x, p.y, 3.5, '#fff9de');
            }
            if (segment.kind === 'rail') disc(g, b.x, b.y, 8, '#ffc561', 3);
            if (segment.kind === 'ball') {
                disc(g, b.x, b.y, radius, '#fff9de', 2.5);
                const end = this.project(Vec3.scaleAndAdd(new Vec3(), segment.end, segment.normal!, 2.65));
                g.strokeColor = color('#ffd16f');
                g.lineWidth = 4;
                const start = this.project(Vec3.scaleAndAdd(new Vec3(), segment.end, segment.normal!, 1.48));
                g.moveTo(start.x, start.y);
                g.lineTo(end.x, end.y);
                g.stroke();
                disc(g, end.x, end.y, 5, '#ffd16f');
            }
        }
    }

    clearAim() { this.aim.clear(); }
}
