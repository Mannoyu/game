import { Camera, Graphics, Label, Node, Quat, Vec2, Vec3 } from 'cc';
import { categories, Finish, finishes } from '../core/ClubStyle';
import { GameManager } from '../core/GameManager';
import { arcade, color, disc, Hud, label, layer, rect, slant } from './Hud';
import { TableArt } from './TableArt';

const names = { cloth: '台呢', frame: '桌框', balls: '球组' };
const height = 536;

/** A live material preview over the paused simulation, using the playing camera. */
export class DressingRoom {
    private panel?: Node;
    private group: Finish = 'cloth';
    private selected = 0;
    private buttons: { x: number, y: number, w: number, h: number, press: () => void }[] = [];
    private elapsed = 0;
    private readonly position = new Vec3();
    private readonly rotation = new Quat();
    private fov = 0;
    private readonly target = new Vec3();
    private readonly eye = new Vec3();

    constructor(private hud: Hud, private camera: Camera, private art: TableArt,
        private game: GameManager, private exit: (play: boolean) => void) {}

    get active() { return !!this.panel; }

    open() {
        if (this.active || this.game.phase === 'play') return;
        this.position.set(this.camera.node.position);
        this.rotation.set(this.camera.node.rotation);
        this.fov = this.camera.fov;
        this.elapsed = 0;
        this.hud.root.active = false;
        this.art.showcase(true);
        const fresh = this.game.style.fresh;
        this.choose(categories.find(group => finishes[group].some(item => fresh.has(item))) || 'cloth');
        this.update(0, false);
    }

    private choose(group: Finish) {
        this.group = group;
        const style = this.game.style;
        const index = finishes[group].findIndex(item => style.fresh.has(item));
        this.preview(index < 0 ? style.equipped[group] : index);
    }

    private preview(id: number) {
        this.selected = id;
        const style = this.game.style;
        style.fresh.delete(finishes[this.group][id]);
        this.art.dress({ ...style.equipped, [this.group]: id });
        this.draw();
    }

    private close(play: boolean) {
        this.panel?.destroy();
        this.panel = undefined;
        this.buttons.length = 0;
        this.art.dress(this.game.style.equipped);
        this.art.showcase(false);
        this.camera.fov = this.fov;
        this.camera.node.setPosition(this.position);
        this.camera.node.setRotation(this.rotation);
        this.camera.camera.update();
        this.hud.root.active = true;
        this.exit(play);
    }

    update(dt: number, resized: boolean) {
        if (resized) this.draw();
        // Frame the corner pocket in the exposed part of the viewport on either aspect.
        // Zero speed and acceleration at both ends. Lower the camera as it moves
        // closer, keeping the numbers clear of the pocket and of each other.
        this.elapsed = Math.min(1, this.elapsed + dt / 6);
        const t = this.elapsed;
        const progress = t * t * t * (t * (6 * t - 15) + 10);
        const angle = (26 + 18 * progress) * Math.PI / 180;
        const pitch = (36 - 8 * progress) * Math.PI / 180;
        const x = Math.sin(angle), z = Math.cos(angle);
        const rise = Math.sin(pitch), run = Math.cos(pitch);
        const cover = height / this.hud.height;
        const frameHeight = 5.58 - 1.27 * progress;
        const span = Math.max(frameHeight / (1 - cover),
            (6.98 - .89 * progress) * this.hud.height / this.hud.width);
        const shift = span * cover / 2;
        const distance = frameHeight * 16 / 9 * 78 / 36;
        this.camera.fov = 360 / Math.PI * Math.atan(span / (2 * distance));
        // Keep the lens at the same point in the room as the source shot.
        // Tilt the optical axis down to allow for the swatches below the image.
        this.target.set(4.02 - .24 * progress, -.18, 10.69 - .15 * progress);
        this.eye.set(x * run, rise, z * run).multiplyScalar(distance).add(this.target);
        this.target.x += shift * rise * x;
        this.target.y -= shift * run;
        this.target.z += shift * rise * z;
        this.camera.node.setPosition(this.eye);
        this.camera.node.lookAt(this.target);
        this.camera.camera.update();
    }

    tap(point: Vec2) {
        const p = this.hud.local(point);
        p.y += this.hud.height / 2;
        const hit = this.buttons.find(b => Math.abs(p.x - b.x) <= b.w/2 && Math.abs(p.y - b.y) <= b.h/2);
        hit?.press();
    }

    private draw() {
        this.panel?.destroy();
        this.buttons.length = 0;
        const root = this.panel = layer(this.hud.root.parent!, 'Dressing room');
        const scale = this.hud.root.scale.x;
        root.setScale(scale, scale, 1);
        root.setPosition(0, -this.hud.height * scale / 2, 0);
        const g = root.addComponent(Graphics);
        const text = (value: string, x: number, y: number, size: number, hex = '#fff3db') => {
            const line = label(root, value, size, hex);
            line.cacheMode = Label.CacheMode.NONE;
            line.node.setPosition(x, y);
            line.string = value;
        };
        const { style, phase } = this.game;
        const menu = phase === 'menu';
        const equipped = style.equipped[this.group];
        const skin = finishes[this.group][this.selected];
        const available = style.unlocked(skin);
        const current = equipped === this.selected;
        rect(g,0,height/2,Math.max(this.hud.width, 720),height,0,arcade.base);
        rect(g,0,height-3,this.hud.width,6,0,arcade.accent);
        const back = menu ? '主菜单' : phase === 'shop' ? '商店' : phase === 'pause' ? '暂停' : '结算';
        text('‹  ' + back,-250,481,27,'#e6c790');
        this.buttons.push({ x:-250, y:481, w:164, h:86, press: () => this.close(false) });
        text('球房装扮',0,481,34);
        text('累计 ' + style.progress.gold + ' 金币',238,481,22,'#ffcf7f');
        for (const [i, group] of categories.entries()) {
            const x = (i - 1) * 216;
            const active = group === this.group;
            text(names[group],x,397,28, active ? arcade.accent : arcade.muted);
            rect(g,x,358,216,active ? 5 : 2,0,active ? arcade.accent : arcade.edge);
            if (finishes[group].some(item => style.fresh.has(item))) disc(g,x+48,407,6,'#ffac59');
            this.buttons.push({ x, y:397, w:212, h:74, press: () => this.choose(group) });
        }
        for (const [id, item] of finishes[this.group].entries()) {
            const x = (id - 1.5) * 164;
            const selected = this.selected === id;
            rect(g,x,267,151,139,3,selected ? arcade.accent : arcade.edge);
            rect(g,x,267,145,133,2,selected ? arcade.surface : arcade.base);
            if (this.group === 'balls') {
                disc(g,x,289,31,'#efe5ce');
                disc(g,x,291,28,id === 1 ? '#fff6e4' : item.color);
                if (id === 1) disc(g,x+7,289,6,item.color);
                if (id === 2) rect(g,x,291,53,16,7,'#fff1db');
                disc(g,x-10,304,7,'#ffffffc9');
            } else {
                rect(g,x,289,114,58,9,item.metal || item.color);
                if (item.metal) rect(g,x,289,114,44,3,item.color);
                rect(g,x,307,104,3,1,'#ffffff43');
            }
            const owned = style.unlocked(item);
            text(item.name,x,229,22,owned ? '#fff1da' : '#a1b7b7');
            if (id === equipped || !owned || style.fresh.has(item)) {
                const status = id === equipped ? '已用' : owned ? '新' : '锁定';
                rect(g,x+40,315,60,32,8,'#06171cf2');
                text(status,x+40,315,18,owned ? '#ffdb91' : '#c0cdce');
            }
            this.buttons.push({ x, y:267, w:151, h:139, press: () => this.preview(id) });
        }
        const hint = style.persistent || !available ? style.requirement(skin) : '存储不可用，装扮仅本次有效';
        text(hint,0,158,24, available ? '#b4cfca' : '#f2cb8b');
        if (menu) {
            slant(g,-182,79,280,84,arcade.surface);
            text('开始游戏',-182,79,28);
            this.buttons.push({ x:-182, y:79, w:280, h:84, press: () => this.close(true) });
        }
        const x = menu ? 151 : 0;
        const w = menu ? 342 : 480;
        const canEquip = available && !current;
        slant(g,x,79,w,84,canEquip ? arcade.accent : arcade.surface);
        text(current ? '已装备' : available ? '装备' : '仅预览',x,79,29,canEquip ? '#281905' : '#b0c6c3');
        if (canEquip) this.buttons.push({ x, y:79, w, h:84, press: () => {
            style.equip(this.group, this.selected);
            this.draw();
        } });
    }
}
