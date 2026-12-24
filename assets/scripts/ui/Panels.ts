import { Graphics, Node, Sprite, SpriteFrame, UITransform, Vec2 } from 'cc';
import { TableArt } from './TableArt';
import { skills } from '../../config/Rules';
import { GameManager } from '../core/GameManager';
import { color, Hud, label, layer, rect } from './Hud';

export class Panels {
    private panel?: Node;
    private key = '';
    private actions: { y: number, h: number, id: number }[] = [];

    private photo = new SpriteFrame();

    constructor(private hud: Hud, private art: TableArt) {}

    dispose() { this.photo.destroy(); }

    tap(point: Vec2, game: GameManager) {
        const p = this.hud.local(point);
        if (game.phase === 'play') {
            if (game.battle.skills.pending && this.hud.isUpgrade(p)) game.openSkills();
            else if (this.hud.isPause(p)) game.action(0);
            else return Math.abs(p.y) > this.hud.top - 61;
        } else {
            if (Math.abs(p.x) > 264) return true;
            const action = this.actions.find(a => Math.abs(a.y - p.y) < a.h / 2);
            if (action) game.action(action.id);
        }
        return true;
    }

    draw(game: GameManager) {
        const { phase, battle } = game;
        if (phase === 'play' && !this.panel) return;
        const { choices, levels } = battle.skills;
        const key = [phase, this.hud.height, battle.runId, ...choices, ...levels].join('/');
        if (key === this.key) return;
        this.panel?.destroy();
        this.panel = undefined;
        this.actions.length = 0;
        this.key = key;
        if (phase === 'play') return;
        const root = this.panel = layer(this.hud.root, 'Panel');
        const g = root.addComponent(Graphics);
        const text = (str: string, x: number, y: number, size: number, hex = '#fff0cc') => {
            const l = label(root, str, size, hex);
            l.node.setPosition(x, y);
            l.string = str;
        };
        const height = phase === 'choice' ? 298 + choices.length * 152 : 728;
        const top = height / 2;
        g.fillColor = color('#02090ccb');
        g.rect(-4096,-this.hud.height,8192,this.hud.height * 2);
        g.fill();
        rect(g,0,0,594,height,34,'#b58b50');
        rect(g,0,0,590,height-4,32,'#0b1d22');
        rect(g,0,0,572,height-22,26,'#614c32');
        rect(g,0,0,570,height-24,25,'#102329');
        for (const sign of [-1,1]) rect(g,sign*173,top-60,116,2,1,'#987346');
        text('第 ' + (game.wave + 1) + ' 波',0,top-60,24,'#e5bc77');
        const titles = { choice: '选择强化', pause: '已暂停', win: '清台成功', loss: '挑战结束' };
        text(titles[phase],0,top-120,46);
        if (phase === 'choice') {
            choices.forEach((id, i) => {
                const y = top - 246 - i * 152;
                const skill = skills[id];
                const rank = levels[id];
                this.actions.push({ id, y, h: 136 });
                rect(g,0,y,520,134,16,'#5b644f');
                rect(g,0,y,516,130,14,'#193438');
                const icon = this.hud.sprite(root,skill.name,240*id,275,240,240);
                icon.node.setPosition(-196,y);
                icon.node.setScale(.92,.92,1);
                text(skill.name,-65,y+23,31,skill.color);
                text('Lv.' + (rank+1),196,y+23,22);
                text(skill.description(skill.values[rank]),48,y-24,21,'#ece5d7');
            });
            const y = -top + 68;
            this.actions.push({ id: -1, y, h: 92 });
            rect(g,0,y,520,82,16,'#254346');
            text('稍后再选    ·    已存 ' + battle.skills.pending + ' 次',0,y,26,'#ffe0a4');
            return;
        }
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
}
