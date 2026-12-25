import { Graphics, Label, Node, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { TableArt } from './TableArt';
import type { TableSound } from './TableSound';
import { goods, skills } from '../../config/Rules';
import { GameManager, ShopAction } from '../core/GameManager';
import { arcade, color, disc, Hud, label, layer, rect, slant } from './Hud';

export class Panels {
    private panel?: Node;
    private opening?: Generator<void>;
    private panelScale = 1;
    private key = '';
    private actions: { y: number, h: number, id: number, dress?: boolean, sound?: boolean, shop?: ShopAction, x?: number, width?: number }[] = [];

    private photo = new SpriteFrame();

    constructor(private hud: Hud, private art: TableArt, private sound: TableSound, private dress: () => void) {}

    dispose() { this.photo.destroy(); }

    tap(point: Vec2, game: GameManager) {
        const p = this.hud.local(point);
        if (game.phase === 'play') {
            if (!this.hud.isPause(p)) return Math.abs(p.y) > this.hud.top - 61;
            game.action(0);
        } else {
            p.multiplyScalar(1 / this.panelScale);
            const action = this.actions.find(a => Math.abs(a.y - p.y) < a.h / 2 &&
                Math.abs((a.x ?? 0) - p.x) < (a.width ?? 520) / 2);
            if (action?.dress) this.dress();
            else if (action?.sound) this.sound.toggle();
            else if (action?.shop) {
                const { skills, coins } = game.battle;
                const pending = skills.pending;
                game.shop(action.shop, action.id);
                if (skills.pending < pending || game.battle.coins < coins) this.sound.upgrade();
            } else if (action) game.action(action.id);
        }
        return true;
    }

    draw(game: GameManager) {
        const { phase, battle } = game;
        if (phase === 'play' && !this.panel) return;
        const { choices, levels } = battle.skills;
        const key = [phase, this.hud.width, this.hud.height, battle.runId, battle.coins, battle.hp, game.wave,
            this.sound.muted, game.style.fresh.size, ...choices, ...levels].join('/');
        if (key === this.key) {
            if (this.opening?.next().done) this.opening = undefined;
            return;
        }
        const entering = !this.panel;
        this.opening = undefined;
        this.panelScale = 1;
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
        const height = phase === 'pause' ? 832 : 728;
        const top = height / 2;
        g.fillColor = color('#02090ccb');
        g.rect(-4096,-this.hud.height,8192,this.hud.height * 2);
        g.fill();
        if (phase === 'shop') {
            const layout = this.shop(root, g, game, entering);
            if (!layout.next().done) this.opening = layout;
            return;
        }
        rect(g,0,0,594,height,2,arcade.base);
        rect(g,0,top-4,594,8,0,arcade.accent);
        const caption = phase === 'menu' ? 'RAGEBREAK' : '第 ' + (game.wave + 1) + ' 波';
        text(caption,0,top-60,24,arcade.accent);
        const titles = { menu: '狂暴清台', pause: '已暂停', win: '清台成功', loss: '挑战结束' };
        text(titles[phase],0,top-120,46);
        const photo = layer(root,'Detail').addComponent(Sprite);
        photo.sizeMode = Sprite.SizeMode.CUSTOM;
        this.art.detail().then(texture => {
            if (!photo.isValid || !this.photo.isValid) return;
            if (!this.photo.texture) this.photo.texture = texture;
            photo.spriteFrame = this.photo;
        }).catch(error => console.warn('Detail',error));
        photo.node.getComponent(UITransform)!.setContentSize(506,204);
        photo.node.setPosition(0,top-287);
        const stats = phase === 'menu' ? '十波挑战  ·  击杀蓄能  ·  狂暴连射' :
            '击杀 ' + battle.killed + '    进袋 ' + battle.pocketed + '    最高连击 ' + battle.best;
        text(stats,0,top-441,26);
        const button = (id: number, y: number, title: string, primary: boolean) => {
            this.actions.push({id, y, h: 92});
            slant(g,0,y,506,92,primary ? arcade.accent : arcade.surface);
            text(title,0,y,31,primary ? arcade.ink : arcade.text);
        };
        const backY = 98 - top;
        const dressX = phase === 'menu' ? 0 : -127;
        this.actions.push({ id: 0, dress: true, x: dressX, y: backY, h: 86, width: 242 });
        text('球房装扮',dressX,backY,28,'#eac88f');
        if (game.style.fresh.size) disc(g,dressX+72,backY+10,6,'#ffac59');
        if (phase === 'menu') {
            button(1,top-527,'开始游戏',true);
            return;
        }
        if (phase === 'pause') {
            const soundY = top - 120;
            this.actions.push({ id: 0, sound: true, x: 184, y: soundY, h: 84, width: 148 });
            slant(g,184,soundY,136,58,arcade.surface);
            text(this.sound.muted ? '音效  关' : '音效  开',184,soundY,25,this.sound.muted ? arcade.muted : arcade.accent);
            button(0,top-527,'继续游戏',true);
            button(1,top-631,'重新开始',false);
        } else button(1,top-527,'再来一局',true);
        rect(g,0,backY,2,32,1,'#435455');
        this.actions.push({ id: 2, x:127, y:backY, h:86, width:242 });
        text('返回主菜单',127,backY,28,'#eac88f');
    }

    private *shop(root: Node, g: Graphics, game: GameManager, entering: boolean) {
        const { battle, wave } = game;
        const { levels, choices, pending } = battle.skills;
        const wide = this.hud.width >= 1380;
        const halfWidth = wide ? 654 : 330;
        const top = wide ? 430 : 570;
        const left = wide ? -320 : 0;
        const right = -left;
        const heading = top - 164;
        const supplies = wide ? heading : -30;
        const actionY = 86 - top;
        const ink = (str: string, x: number, y: number, size: number, hex: string, anchor = .5) => {
            const line = label(root, str, size, hex);
            line.cacheMode = Label.CacheMode.NONE;
            line.node.getComponent(UITransform)!.setAnchorPoint(anchor,.5);
            line.node.setPosition(x,y);
            line.string = str;
        };
        // Use one coordinate system for the drawn panel and its hit regions.
        this.panelScale = Math.min(1, (this.hud.width - 24) / (halfWidth * 2));
        root.setScale(this.panelScale, this.panelScale, 1);
        rect(g,0,0,halfWidth*2,top*2,2,arcade.base);
        rect(g,0,top-60,halfWidth*2,120,0,arcade.surface);
        rect(g,0,top-4,halfWidth*2,8,0,arcade.accent);
        if (wide) rect(g,0,0,2,top+72,0,arcade.edge);
        const crest = this.hud.sprite(root,'Crest',48,40,184,184);
        crest.node.setScale(.86,.86,1);
        crest.node.setPosition(64-halfWidth,top-63);
        ink('第 ' + (wave+1) + ' 波清台',114-halfWidth,top-62,32,'#fff2d9',0);
        ink('生命 ' + battle.hp + '/5',halfWidth-247,top-62,24,'#ffac9b');
        slant(g,halfWidth-108,top-63,158,60,arcade.base);
        ink('金币 ' + battle.coins,halfWidth-108,top-62,26,arcade.accent);

        ink(pending ? '选择强化' : '本局技能',left-294,heading,29,'#fff3dc',0);
        ink(pending ? '剩余 ' + pending + ' 点' : '已分配',left+294,heading,23,'#72e8bf',1);
        const step = wide ? 154 : 122;
        for (let i = 0; i < choices.length; i++) {
            if (entering) yield;
            const id = choices[i];
            const skill = skills[id];
            const rank = levels[id];
            const y = heading - (wide ? 116 : 94) - (i + (3-choices.length)/2) * step;
            const height = step - 12;
            this.actions.push({ shop: 'skill', id, x: left, y, h: height, width: 594 });
            rect(g,left,y,594,height,3,arcade.surface);
            rect(g,left-294,y,6,height,0,skill.color);
            const icon = this.hud.sprite(root,skill.name,240*id,275,240,240);
            icon.node.setPosition(left-230,y);
            icon.node.setScale(.76,.76,1);
            ink(skill.name,left-166,y+22,28,skill.color,0);
            ink('Lv.' + rank + ' → ' + (rank+1),left+214,y+22,22,'#ffdc99',1);
            ink(skill.description(skill.values[rank]),left-166,y-22,22,'#e3ede4',0);
            slant(g,left+252,y,52,48,arcade.accent);
            rect(g,left+252,y,22,4,0,arcade.ink);
            rect(g,left+252,y,4,22,0,arcade.ink);
        }
        if (!pending) {
            for (let i = 0; i < skills.length; i++) {
                const skill = skills[i];
                const x = left + (i % 2 ? 152 : -152);
                const y = heading - (wide ? 151 : 120) - Math.floor(i / 2) * (wide ? 214 : 172);
                rect(g,x,y,288,wide ? 194 : 156,3,arcade.surface);
                const icon = this.hud.sprite(root,skill.name,240*i,275,240,240);
                icon.node.setPosition(x-84,y);
                icon.node.setScale(.78,.78,1);
                icon.color = color(levels[i] ? '#ffffff' : '#838e91');
                ink(skill.name,x+48,y+22,26,levels[i] ? skill.color : '#9eaeac');
                ink(levels[i] ? 'Lv.' + levels[i] : '未获得',x+48,y-22,22,'#aec8c0');
            }
        }
        const energy = battle.raging ? '狂暴中' : '狂暴 ' + battle.charge + '%';
        ink('波间商店',right-294,supplies,29,'#fff3dc',0);
        ink('杆头 ' + battle.powerLevel + '/3    ' + energy,right+294,supplies,22,'#b5cec2',1);
        for (let id = 0; id < goods.length; id++) {
            if (entering) yield;
            const item = goods[id];
            const y = supplies - (wide ? 116 : 90) - id * (wide ? 154 : 108);
            const height = wide ? 142 : 98;
            const reason = battle.unavailable(id);
            const price = battle.price(id);
            rect(g,right,y,594,height,3,arcade.surface);
            this.itemIcon(g,id,right-236,y,item.color);
            ink(item.name,right-176,y+19,26,'#fff3dc',0);
            ink(item.benefit,right-176,y-19,22,item.color,0);

            if (!reason) this.actions.push({ shop: 'buy', id, x: right+190, y, h: height, width: 206 });
            slant(g,right+190,y,184,68,reason ? arcade.base : arcade.accent);
            ink(reason || '购买  ' + price + ' 金币',right+190,y,23,reason ? '#afc2be' : '#352311');
        }
        this.actions.push({ id:0, dress:true, x:-200, y:actionY, h:92, width:188 });
        slant(g,-200,actionY,188,92,arcade.surface);
        ink('球房装扮',-200,actionY,26,'#f5d294');
        if (game.style.fresh.size) disc(g,-130,actionY+18,7,'#ffac59');
        if (!pending) this.actions.push({ id: 0, shop: 'next', x:102, y:actionY, h:92, width:384 });
        slant(g,102,actionY,384,92,pending ? arcade.surface : arcade.accent);
        ink(pending ? '请先分配强化点' : '进入第 ' + (wave+2) + ' 波',102,actionY,30,pending ? '#bdcdc6' : '#2a1a0f');
    }

    private itemIcon(g: Graphics, id: number, x: number, y: number, tint: string) {
        disc(g,x,y,36,'#081d20');
        disc(g,x,y,34,tint,2);
        if (id === 0) {
            rect(g,x,y,36,12,2,tint);
            rect(g,x,y,12,36,2,tint);
        } else if (id === 1) {
            g.strokeColor = color(tint);
            g.lineWidth = 10;
            g.moveTo(x-14,y-14);
            g.lineTo(x+9,y+9);
            g.stroke();
            disc(g,x+13,y+13,6,'#fff4d3');
        } else {
            g.fillColor = color(tint);
            g.moveTo(x+5,y+24);
            g.lineTo(x-17,y-3);
            g.lineTo(x-2,y-3);
            g.lineTo(x-6,y-24);
            g.lineTo(x+17,y+5);
            g.lineTo(x+2,y+5);
            g.close();
            g.fill();
        }
    }
}
