import { Camera, Canvas, Color, Graphics, Label, Layers, Node, screen, Rect, Sprite, SpriteFrame, Texture2D, UITransform, Vec2, Vec3, view } from 'cc';
import type { GameManager } from '../core/GameManager';
import type { ShotController } from '../gameplay/ShotController';
import { rage, waves } from '../../config/Rules';
import { PREVIEW } from 'cc/env';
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

// Rasterize the first shot's glyphs while the loading cover is still up.
// Creator keys its CHAR cache by size, outline and colour as well as character.
export function warmGlyphs(text: Label, hex: string, glyphs: string) {
    text.color = color(hex);
    text.string = glyphs;
    text.updateRenderData(true);
    text.string = '';
}

export function rect(g: Graphics, x: number, y: number, w: number, h: number, r: number, hex: string) {
    g.fillColor = color(hex);
    g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w / 2, r));
    g.fill();
}

export const arcade = {
    base: '#111512', surface: '#272d29', edge: '#424a44', accent: '#ffbf37',
    ink: '#181711', text: '#fff6df', muted: '#bdc7bf',
};

// Keep the slant inside the control's existing touch bounds.
export function slant(g: Graphics, x: number, y: number, w: number, h: number, hex: string) {
    const left = x - w / 2, right = x + w / 2;
    const skew = Math.min(h * .16, w / 3);
    g.fillColor = color(hex);
    g.moveTo(left, y - h / 2);
    g.lineTo(right - skew, y - h / 2);
    g.lineTo(right, y + h / 2);
    g.lineTo(left + skew, y + h / 2);
    g.close();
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
    private counter: Sprite[] = [];
    private badges: Sprite[] = [];
    private frames = new Map<string, SpriteFrame>();
    private trim!: Sprite;
    private atlas!: Texture2D;
    private readonly level: Label;
    private readonly hint: Label;
    private readonly combo: Label;
    private readonly focus: Label;
    private readonly temp = new Vec3();
    private size = new Vec2();
    private viewport = new Vec2();
    private scale = 1;
    private last = '';
    height = 1280;
    width = 720;
    private readonly shade: Graphics;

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
        this.shade = layer(this.root, 'Overlay').addComponent(Graphics);
        this.header = layer(this.root, 'Status').addComponent(Graphics);
        this.wave = label(this.root, 'Wave', 29, '#ffe4ac');
        this.wave.enableOutline = true;
        this.wave.outlineColor = color('#081514');
        this.wave.outlineWidth = 2;
        this.level = label(this.root, 'Level', 19, '#ffdc8f');
        this.hint = label(this.root, 'Guide', 24);
        this.focus = label(this.root, 'Focus', 23, '#94ffe5');
        this.combo = label(this.root, 'Combo', 32, '#ffd17b');
        this.hint.enableOutline = true;
        this.hint.outlineColor = color('#05251e');
        this.hint.outlineWidth = 2;
        warmGlyphs(this.hint, '#ffe4ac', '后拉蓄力松手击球出杆0123456789%');
        warmGlyphs(this.hint, '#ffdba3', '滚动中·停球后出杆');
        warmGlyphs(this.focus, arcade.accent, '狂暴0123456789%');
        this.combo.fontSize = 34;
        warmGlyphs(this.combo, arcade.accent, '234连击');
        this.resize();
    }

    mount(texture: Texture2D) {
        this.atlas = texture;
        this.trim = this.sprite(this.root, 'Crest', 0, 0, 1440, 260);
        this.wave.node.setSiblingIndex(-1);
        for (let i = 0; i < 2; i++) this.counter.push(this.sprite(this.root, 'Count', 7, 536, 90, 110));
        for (let i = 0; i < 4; i++) this.badges.push(this.sprite(this.root, 'Skill', 240 * i, 275, 240, 240));
        this.header.node.setSiblingIndex(-1);
        this.level.node.setSiblingIndex(-1);
        this.hint.node.setSiblingIndex(-1);
        this.focus.node.setSiblingIndex(-1);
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
        // On Chrome the frame and Creator's visible rect can resize on different ticks.
        const visible = view.getVisibleSize();
        if (width === this.size.x && height === this.size.y &&
            visible.width === this.viewport.x && visible.height === this.viewport.y) return false;
        this.size.set(width, height);
        this.viewport.set(visible.width, visible.height);
        const unit = Math.min(visible.width, visible.height * .57) / 720;
        this.height = visible.height / unit;
        this.scale = this.height / height;
        this.root.setScale(unit, unit, unit);
        // The editor can centre a 720 px preview canvas inside a narrower browser.
        const clipped = PREVIEW && typeof window !== 'undefined' ? window.innerWidth * window.devicePixelRatio : width;
        this.width = Math.min(width, clipped) * this.scale;
        this.shade.clear();
        const wide = this.width > 1490;
        const rowHeight = wide ? 3 : 7;
        for (const sign of [-1,1]) {
            for (let i = 0; i < 40; i++) {
                const alpha = Math.round((wide ? 119 : 196) * (1 - i / 40) ** 1.49);
                const hex = ('0' + alpha.toString(16)).slice(-2);
                this.shade.fillColor = color('#031116' + hex);
                this.shade.rect(-this.width/2, sign * (this.height/2 - (i+.5)*rowHeight) - rowHeight/2,
                    this.width, rowHeight);
                this.shade.fill();
            }
        }
        this.last = '';
        return true;
    }

    local(point: Vec2) {
        return new Vec2((point.x - this.size.x / 2) * this.scale, (point.y - this.size.y / 2) * this.scale);
    }

    project(p: Readonly<Vec3>, out = new Vec3()) {
        const depth = this.depth(p);
        this.camera.worldToScreen(p, out);
        out.set((out.x - this.size.x / 2) * this.scale, (out.y - this.size.y / 2) * this.scale, depth);
        return out;
    }

    depth(p: Readonly<Vec3>) {
        const { forward, position } = this.camera.node;
        return (p.x-position.x)*forward.x + (p.y-position.y)*forward.y + (p.z-position.z)*forward.z;
    }

    diameter(depth: number) {
        return this.height / (2 * Math.tan(this.camera.fov * Math.PI / 360) * Math.max(1, depth));
    }

    visible(p: Vec3) {
        return p.z > 1 && Math.abs(p.x) < this.width/2 + 64 && Math.abs(p.y) < this.height/2 + 64;
    }

    get top() { return this.height/2 - 80; }
    private get statusX() { return this.width > 1490 ? 360 - this.width/2 : 0; }

    status(game: GameManager, shot: ShotController) {
        const battle = game.battle;
        const { hp, level, xp, combo, moving, shotId } = battle;
        const { levels } = battle.skills;
        const wave = game.wave + 1;
        const remaining = game.pool.count;
        const power = Math.round(shot.power * 100);
        const seconds = Math.ceil(battle.rageLeft * 10);
        const meter = battle.raging ? battle.rageLeft / rage.duration : battle.charge / rage.max;
        const aiming = shot.finger !== null || shot.striking;
        const ready = game.canAim && !shot.striking;
        const top = this.top;
        const bottom = -top;
        // On wide screens keep the cue's entire draw and the near pocket clear.
        const controlX = this.width > 1490 ? -this.width/2 + 330 : 0;
        const info = [hp, wave, level, xp, combo, moving, shotId, ready, aiming, shot.striking, power, seconds, remaining, battle.charge, ...levels].join('/');
        if (info === this.last) return;
        this.last = info;
        const g = this.header;
        g.clear();
        const statusX = this.statusX;
        this.trim.node.setPosition(statusX, top);
        this.wave.string = (wave < 10 ? '0' : '') + wave + ' / ' + waves.length;
        this.wave.node.setPosition(statusX, top - 14);
        this.level.node.setPosition(statusX - 217, top - 21);
        this.level.string = 'Lv.' + level;
        this.counter.forEach((sprite, i) => {
            const digit = i ? remaining % 10 : Math.floor(remaining / 10);
            sprite.spriteFrame = this.frame(7 + 90 * digit, 536, 90, 110);
            sprite.node.setPosition(statusX + 188 + i * 22, top - 1);
        });
        for (let i = 0; i < 5; i++) {
            const x = statusX - 226 + i * 26.3;
            rect(g,x,top + 9,23,13,2,i < hp ? '#bc3336' : '#46252a');
            if (i < hp) rect(g,x,top + 12,23,6,2,'#ff7062');
        }
        const progress = xp / battle.nextLevelXP;
        if (xp > 0) rect(g,statusX - 186 + 40 * progress,top - 21.5,80 * progress,5,2,'#5bebc5');
        this.combo.node.setPosition(0,top - 119);
        this.combo.fontSize = combo >= 5 ? 44 : 34;
        this.combo.lineHeight = combo >= 5 ? 56 : 44;
        this.combo.string = combo > 1 && moving && !aiming ? combo + '  连击' : '';
        this.badges.forEach((badge, i) => {
            badge.node.active = !aiming;
            if (aiming) return;
            const x = controlX + (i - 1.5) * 110;
            badge.node.setScale(.76,.76,1);
            badge.node.setPosition(x,bottom + 10);
            badge.color = color(levels[i] ? '#ffffff' : '#93a3a4');
            for (let j = -1; j <= 1; j++) disc(g,x + j * 13,bottom - 37,3.5,j + 1 < levels[i] ? '#ffda77' : '#49605e');
        });
        const y = bottom + 100;
        const accent = battle.raging ? arcade.ink : arcade.accent;
        slant(g,controlX,y,570,54,battle.raging ? arcade.accent : '#111512ed');
        this.focus.node.setPosition(controlX-181,y);
        this.focus.color = color(accent);
        this.focus.string = battle.raging ? '狂暴  ' + (seconds / 10).toFixed(1) + ' 秒' : '狂暴  ' + battle.charge + '%';
        slant(g,controlX+83,y,360,16,battle.raging ? '#dda027' : arcade.edge);
        if (meter > 0) slant(g,controlX-97 + 180 * meter,y,360 * meter,16,accent);
        for (let i = 1; i < 4; i++) slant(g,controlX-97 + 90 * i,y,5,16,battle.raging ? arcade.accent : arcade.base);
        if (aiming) {
            slant(g,controlX,bottom + 3,570,106,'#111512ed');
            this.hint.node.setPosition(controlX,bottom + 24);
            this.hint.color = color('#ffe4ac');
            const mode = battle.raging ? '子弹时间  ·  ' : '';
            this.hint.string = shot.striking ? '出杆' : mode + (power ? '松手击球  ' + power + '%' : '后拉蓄力');
            slant(g,controlX,bottom - 15,508,14,arcade.edge);
            if (power) slant(g,controlX + 254 * (power / 100 - 1),bottom - 15,508 * power / 100,14,power > 88 ? '#ff7950' : arcade.accent);
            return;
        }
        this.hint.node.setPosition(controlX,bottom + 161);
        this.hint.color = color(ready && !battle.raging ? '#a3ffdf' : '#ffdba3');
        if (!shotId) this.hint.string = '向后拖动击球  ·  点小地图转向';
        else if (!remaining) this.hint.string = '清台';
        else if (!ready) this.hint.string = moving ? '滚动中  ·  停球后出杆' : '';
        else this.hint.string = battle.raging ? '子弹时间  ·  可连续出杆' : '可以击球';
    }

    isPause(point: Vec2) { return Math.hypot(point.x - this.statusX - 295, point.y - this.top) <= 46; }

    guide(path: AimSegment[], cue: Ball, time: number) {
        const g = this.aim;
        g.clear();
        const pos = this.project(cue.position);
        const radius = this.diameter(pos.z) * .5;
        if (!path.length) {
            const r = radius + 9 + 2 * Math.sin(time*3);
            g.strokeColor = color('#fff1c4d6');
            g.lineWidth = 2.5;
            for (let i=0; i<4; i++) {
                const a = Math.PI/2*i + Math.PI/4;
                g.arc(pos.x,pos.y,r,a-.175,a+.175,true);
                g.stroke();
            }
            return;
        }
        for (const segment of path) {
            const length = Vec3.distance(segment.start,segment.end);
            const stop = segment.kind === 'ball' ? .5 : .08;
            const b = this.project(segment.end);
            const ghost = segment.kind === 'ball' ? this.diameter(b.z) * .5 : 0;
            for (let i = segment === path[0] ? .62 : .16; i < length - stop; i += .22) {
                const p = Vec3.lerp(this.temp,segment.start,segment.end,i / length);
                this.project(p,p);
                // World spacing foreshortens at the address angle. Clip in screen
                // space too, so the guide never paints on the two silhouettes.
                if (!this.visible(p) || Math.hypot(p.x-pos.x, p.y-pos.y) < radius+7 ||
                    Math.hypot(p.x-b.x, p.y-b.y) < ghost+6) continue;
                const size = Math.min(4.3,this.diameter(p.z)*.03);
                disc(g,p.x,p.y,size+1.4,'#14261e65');
                disc(g,p.x,p.y,size,'#fff5d6e6');
            }
            if (!this.visible(b)) continue;
            if (segment.kind === 'rail') disc(g, b.x, b.y, 8, '#ffc561', 3);
            if (segment.kind === 'ball') {
                const end = this.project(Vec3.scaleAndAdd(new Vec3(), segment.end, segment.normal!, 2.94));
                const start = this.project(Vec3.scaleAndAdd(new Vec3(), segment.end, segment.normal!, 1));
                if (start.z < 1 || end.z < 1) continue;
                // Draw only the uncovered part of the ghost ball. A full circle
                // would cut across the target number in a low, straight shot.
                const heading = Math.atan2(start.y - b.y, start.x - b.x);
                const gap = Math.hypot(start.x - b.x, start.y - b.y);
                const halfArc = Math.acos(Math.min(1, gap / (ghost + this.diameter(start.z)*.5)));
                g.strokeColor = color('#fff4cdd9');
                g.lineWidth = 2.7;
                g.arc(b.x, b.y, ghost, heading + halfArc, heading + 2*Math.PI - halfArc, true);
                g.stroke();
                g.strokeColor = color('#ffd16f');
                g.lineWidth = 3;
                const offset = (this.diameter(start.z) * .5 + 5) / Math.max(.001, Math.hypot(end.x-start.x,end.y-start.y));
                if (offset >= 1) continue;
                Vec3.lerp(start, start, end, offset);
                g.moveTo(start.x, start.y);
                g.lineTo(end.x, end.y);
                g.stroke();
                disc(g, end.x, end.y, 5, '#ffd16f');
            }
        }
    }

    clearAim() { this.aim.clear(); }
}
