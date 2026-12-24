import { Camera, Canvas, Color, Graphics, Label, Layers, Node, screen, Rect, Sprite, SpriteFrame, Texture2D, UITransform, Vec2, Vec3, view } from 'cc';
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
    text.string = '';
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
    private wave!: Sprite;
    private counter: Sprite[] = [];
    private badges: Sprite[] = [];
    private frames = new Map<string, SpriteFrame>();
    private trim!: Sprite;
    private atlas!: Texture2D;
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
        this.level = label(this.root, 'Level', 19, '#ffdc8f');
        this.hint = label(this.root, 'Guide', 25);
        this.combo = label(this.root, 'Combo', 32, '#ffd17b');
        this.hint.enableOutline = true;
        this.hint.outlineColor = color('#05251e');
        this.hint.outlineWidth = 2;
        this.resize();
    }

    mount(texture: Texture2D) {
        this.atlas = texture;
        this.trim = this.sprite(this.root, 'Crest', 0, 0, 1440, 260);
        this.wave = this.sprite(this.root, 'Wave', 985, 260, 240, 120);
        for (let i = 0; i < 2; i++) this.counter.push(this.sprite(this.root, 'Count', 7, 536, 90, 110));
        for (let i = 0; i < 4; i++) this.badges.push(this.sprite(this.root, 'Skill', 240 * i, 275, 240, 240));
        this.header.node.setSiblingIndex(-1);
        this.level.node.setSiblingIndex(-1);
        this.hint.node.setSiblingIndex(-1);
    }

    private frame(x: number, y: number, w: number, h: number) {
        const key = [x,y,w,h].join('-');
        if (!this.frames.has(key)) {
            const frame = new SpriteFrame();
            frame.texture = this.atlas;
            frame.rect = new Rect(x * .75, y * .75, w * .75, h * .75);
            this.frames.set(key, frame);
        }
        return this.frames.get(key)!;
    }

    sprite(parent: Node, name: string, x: number, y: number, w: number, h: number) {
        const sprite = layer(parent, name).addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frame(x,y,w,h);
        sprite.node.getComponent(UITransform)!.setContentSize(w / 2, h / 2);
        return sprite;
    }

    dispose() {
        for (const frame of this.frames.values()) frame.destroy();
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
        this.camera.node.setRotationFromEuler(-62, 0, 0);
        this.camera.node.setPosition(0, 30, 30 * Math.tan(28 * Math.PI / 180) + .2);
        this.camera.orthoHeight = Math.max(this.height * 8.04 / 720, this.height * 12.5 / (this.height - 292));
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

    get top() { return Math.min(this.height / 2 - 70, this.unit * 12.5 + 83); }

    status(hp: number, wave: number, level: number, xp: number, combo: number, hint: string, power: number,
        remaining = 6, levels = [0,0,0,0]) {
        const top = this.top;
        const bottom = -top;
        const info = [hp, wave, level, xp, combo, hint, Math.round(power * 100), remaining, ...levels].join('/');
        if (info === this.last) return;
        this.last = info;
        const g = this.header;
        g.clear();
        this.trim.node.setPosition(0, top);
        this.wave.spriteFrame = this.frame(985, 260 + 124 * (wave - 1), 240, 120);
        this.wave.node.setPosition(0, top - 14);
        this.level.node.setPosition(-217, top - 21);
        this.level.string = 'Lv.' + level;
        this.counter.forEach((sprite, i) => {
            const digit = i ? remaining % 10 : Math.floor(remaining / 10);
            sprite.spriteFrame = this.frame(7 + 90 * digit, 536, 90, 110);
            sprite.node.setPosition(188 + i * 22, top - 1);
        });
        for (let i = 0; i < 5; i++) {
            const x = -226 + i * 26.3;
            rect(g,x,top + 9,23,13,2,i < hp ? '#bc3336' : '#46252a');
            if (i < hp) rect(g,x,top + 12,23,6,2,'#ff7062');
        }
        if (xp > 0) rect(g,-186 + 40 * xp / 15,top - 21.5,80 * xp / 15,5,2,'#5bebc5');
        this.badges.forEach((badge, i) => {
            badge.node.active = power === 0;
            if (power) return;
            const x = (i - 1.5) * 128;
            badge.node.setPosition(x,bottom + 6);
            badge.color = color(levels[i] ? '#ffffff' : '#9caaaf');
            for (let j = -1; j <= 1; j++) disc(g,x + j * 15,bottom - 51,4,j + 1 < levels[i] ? '#ffda77' : '#49605e');
        });
        for (const sign of [-1,1]) {
            rect(g,sign * 294,bottom + 6,74,2,1,'#967546');
            disc(g,sign * 256,bottom + 6,4,'#e9be7c');
        }
        this.hint.node.setPosition(0,-this.unit * 9.13);
        this.hint.string = power ? '力度   ' + Math.round(power * 100) + '%' : hint;
        this.combo.node.setPosition(0,this.unit * 8.8);
        this.combo.fontSize = combo >= 5 ? 44 : 32;
        this.combo.lineHeight = combo >= 5 ? 54 : 42;
        this.combo.string = combo > 1 && !hint && !power ? combo + '  连击' : '';
        if (power) {
            this.hint.node.setPosition(0,bottom + 26);
            rect(g,0,bottom + 6,472,96,18,'#0b1d22');
            rect(g,0,bottom - 10,422,18,9,'#906b36');
            rect(g,0,bottom - 10,418,14,7,'#06141b');
            rect(g,207 * (power - 1),bottom - 10,414 * power,10,5,power > .88 ? '#ffc75b' : '#6dfac2');
        }
    }

    isPause(point: Vec2) { return Math.hypot(point.x - 295, point.y - this.top) <= 46; }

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
