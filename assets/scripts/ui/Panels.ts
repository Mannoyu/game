import { Graphics, Label, Node, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { TableArt } from './TableArt';
import { goods, skills } from '../../config/Rules';
import { GameManager, ShopAction } from '../core/GameManager';
import { color, Hud, label, layer, rect } from './Hud';

export class Panels {
    private panel?: Node;
    private opening?: Generator<void>;
    private key = '';
    private actions: { y: number, h: number, id: number, shop?: ShopAction, x?: number, width?: number }[] = [];

    private photo = new SpriteFrame();

    constructor(private hud: Hud, private art: TableArt) {}

    dispose() { this.photo.destroy(); }

    tap(point: Vec2, game: GameManager) {
        const p = this.hud.local(point);
        if (game.phase === 'play') {
            if (!this.hud.isPause(p)) return Math.abs(p.y) > this.hud.top - 61;
            game.action(0);
        } else {
            const action = this.actions.find(a => Math.abs(a.y - p.y) < a.h / 2 &&
                Math.abs((a.x ?? 0) - p.x) < (a.width ?? 520) / 2);
            if (action?.shop) game.shop(action.shop, action.id);
            else if (action) game.action(action.id);
        }
        return true;
    }

    draw(game: GameManager) {
        const { phase, battle } = game;
        if (phase === 'play' && !this.panel) return;
        const { choices, levels } = battle.skills;
        const key = [phase, this.hud.height, battle.runId, battle.coins, battle.hp, game.wave, ...choices, ...levels].join('/');
        if (key === this.key) {
            if (this.opening?.next().done) this.opening = undefined;
            return;
        }
        const entering = !this.panel;
        this.opening = undefined;
        this.panel?.destroy();
        this.panel = undefined;
        this.actions.length = 0;
        this.key = key;
        if (phase === 'play') return;
        const root = this.panel = layer(this.hud.root, 'Panel');
        const g = root.addComponent(Graphics);
        const text = (str: string, x: number, y: number, size: number, hex = '#fff0cc') => {
            const l = label(root, str, size, hex);
            // Whole-line textures avoid one GPU upload per new Chinese glyph on first entry.
            l.cacheMode = Label.CacheMode.NONE;
            l.node.setPosition(x, y);
            l.string = str;
        };
        const height = phase === 'shop' ? 1016 : 728;
        const top = height / 2;
        g.fillColor = color('#02090ccb');
        g.rect(-4096,-this.hud.height,8192,this.hud.height * 2);
        g.fill();
        rect(g,0,0,594,height,34,'#b58b50');
        rect(g,0,0,590,height-4,32,'#0b1d22');
        rect(g,0,0,572,height-22,26,'#614c32');
        rect(g,0,0,570,height-24,25,'#102329');
        if (phase === 'shop') {
            // Spread new text textures over the opening frames. Refresh purchases in place.
            const layout = this.shop(root, g, game, text, entering);
            if (!layout.next().done) this.opening = layout;
            return;
        }
        for (const sign of [-1,1]) rect(g,sign*173,top-60,116,2,1,'#987346');
        text('第 ' + (game.wave + 1) + ' 波',0,top-60,24,'#e5bc77');
        const titles = { pause: '已暂停', win: '清台成功', loss: '挑战结束' };
        text(titles[phase],0,top-120,46);
        const photo = layer(root,'Detail').addComponent(Sprite);
        photo.sizeMode = Sprite.SizeMode.CUSTOM;
        this.art.detail().then(texture => {
            if (!photo.isValid || !this.photo.isValid) return;
            if (!this.photo.texture) this.photo.texture = texture;
            photo.spriteFrame = this.photo;
        }).catch(error => console.warn('Detail',error));
        photo.node.getComponent(UITransform)!.setContentSize(506,204);
        photo.node.setPosition(0,77);
        text('击杀 ' + battle.killed + '    进袋 ' + battle.pocketed + '    最高连击 ' + battle.best,0,-77,26);
        const button = (id: number, y: number, title: string, primary: boolean) => {
            this.actions.push({id, y, h: 92});
            rect(g,0,y,498,92,16,primary ? '#efc681' : '#28494b');
            text(title,0,y,31,primary ? '#261e15' : '#fff1ce');
        };
        if (phase === 'pause') {
            button(0,-163,'继续游戏',true);
            button(1,-267,'重新开始',false);
        } else button(1,-211,'再来一局',true);
    }

    private *shop(root: Node, g: Graphics, game: GameManager,
        text: (s: string, x: number, y: number, size: number, hex?: string) => void, entering: boolean) {
        const { battle, wave } = game;
        const { levels, choices, pending } = battle.skills;
        text('第 ' + (wave + 1) + ' 波清台', -146, 434, 34);
        text('生命 ' + battle.hp + '/5', 58, 435, 22, '#ff9984');
        text('金币 ' + battle.coins, 193, 435, 24, '#ffd068');
        rect(g,0,393,510,2,0,'#735a38');
        text(pending ? '选择强化' : '本局强化', -184, 352, 30);
        text(pending ? '强化点  × ' + pending : '已分配', 178, 352, 24, '#9af6cc');
        for (let i = 0; i < choices.length; i++) {
            if (entering) yield;
            const id = choices[i];
            const y = 250 - i * 134;
            const skill = skills[id];
            const rank = levels[id];
            this.actions.push({ id, y, h: 120, shop: 'skill' });
            rect(g,0,y,520,120,16,'#657762');
            rect(g,0,y,516,116,14,'#193438');
            const icon = this.hud.sprite(root,skill.name,240*id,275,240,240);
            icon.node.setPosition(-198,y);
            icon.node.setScale(.82,.82,1);
            text(skill.name,-65,y+22,30,skill.color);
            text('Lv.' + (rank+1),196,y+22,22);
            text(skill.description(skill.values[rank]),50,y-23,21,'#ece5d7');
        }
        if (!pending) {
            skills.forEach((skill, id) => {
                const x = (id - 1.5) * 129;
                const icon = this.hud.sprite(root,skill.name,240*id,275,240,240);
                icon.node.setPosition(x,185);
                icon.node.setScale(.88,.88,1);
                text(skill.name,x,104,22,levels[id] ? skill.color : '#8fa1a2');
                text('Lv.' + levels[id],x,65,22);
            });
        }
        const energy = battle.raging ? '就绪' : battle.charge + '%';
        text('波间商店',-184,-136,30);
        text('杆头 ' + battle.powerLevel + '/3    狂暴 ' + energy,113,-137,21,'#c2d6d3');
        for (let id = 0; id < goods.length; id++) {
            if (entering) yield;
            const item = goods[id];
            const x = (id - 1) * 177;
            const available = battle.canBuy(id);
            const full = [battle.hp === 5, battle.powerLevel === 3, battle.raging][id];
            if (available) this.actions.push({ shop: 'buy', id, x, y: -260, h: 156, width: 164 });
            rect(g,x,-260,164,156,16,available ? '#a68150' : '#36505a');
            rect(g,x,-260,160,152,14,available ? '#293e3e' : '#192d33');
            text(item.name,x,-217,25,available ? '#fff3d8' : '#9fb0af');
            text(item.benefit,x,-258,20,'#b2cac5');
            text(full ? '已满' : item.price + ' 金币',x,-301,23,available ? '#ffcf74' : '#8ca2a3');
        }
        if (!pending) this.actions.push({ id: 0, shop: 'next', y: -414, h: 88 });
        rect(g,0,-414,520,88,16,pending ? '#293f43' : '#f5c173');
        text(pending ? '请先分配强化点' : '进入第 ' + (wave + 2) + ' 波',0,-414,30,pending ? '#9bb5af' : '#22190e');
    }
}
