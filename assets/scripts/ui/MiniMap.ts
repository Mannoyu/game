import { Graphics, Vec2, Vec3 } from 'cc';
import { Ball } from '../gameplay/PhysicsTable';
import { AimSegment } from '../gameplay/AimPredictor';
import { TableGeometry } from '../gameplay/TableGeometry';
import { color, disc, Hud, layer, rect } from './Hud';

const colours = ['#fff8e8','#ffc135','#4896ff','#fb4d47','#ad7dff','#ff8e40','#54db95','#cb486e','#15161e'];
const scale = 10;

/** Fixed north-up XZ overview. Tap a position to turn the 3D camera towards it. */
export class MiniMap {
    private readonly g: Graphics;
    private readonly point = new Vec3();
    private readonly frame: Graphics;
    private obscured = false;
    private zoom = 1;
    private x = 0;
    private y = 0;

    constructor(private hud: Hud, private table: TableGeometry) {
        const root = layer(hud.root, 'Table overview');
        this.frame = root.addComponent(Graphics);
        this.g = layer(root, 'Balls and path').addComponent(Graphics);
        this.drawFrame();
    }

    private drawFrame() {
        const frame = this.frame;
        frame.clear();
        if (this.obscured) {
            // Cocos Graphics batches the fill colours directly. Use a single
            // translucent backing so the stacked borders cannot hide the ball.
            rect(frame,0,0,148,268,18,'#061f2442');
            frame.strokeColor = color('#d3aa6896');
            frame.lineWidth = 2;
            frame.roundRect(-74,-134,148,268,18);
            frame.stroke();
        } else {
            rect(frame,0,-4,150,270,18,'#030b10ad');
            rect(frame,0,0,148,268,18,'#d3aa68');
            rect(frame,0,0,144,264,16,'#142226');
            rect(frame,0,0,130,250,12,'#325d51');
            rect(frame,0,0,120,240,9,'#0c473d');
        }
        rect(frame,0,-70,116,1,0,'#518471');
        disc(frame,0,0,2,'#629d88');
        for (const p of this.table.holes) {
            disc(frame,p.x*scale,-p.z*scale,8,'#b49157');
            disc(frame,p.x*scale,-p.z*scale,6.5,'#060d11');
        }
    }

    locate(p: Vec2) {
        const dx = (p.x - this.x) / this.zoom;
        const dy = (this.y - p.y) / this.zoom;
        if (Math.abs(dx) > 78 || Math.abs(dy) > 138) return null;
        return this.point.set(dx / scale, 0, dy / scale);
    }

    draw(active: Ball[], cue: Ball, direction: Vec3, path: AimSegment[]) {
        const g = this.g;
        const zoom = this.hud.width < 900 ? .735 : 1;
        const centerX = this.hud.width/2 - 16 - 74*zoom;
        const centerY = this.hud.top - 61 - 134*zoom;
        if (zoom !== this.zoom || centerX !== this.x || centerY !== this.y) {
            this.zoom = zoom;
            this.x = centerX;
            this.y = centerY;
            g.node.parent!.setScale(zoom, zoom, 1);
            g.node.parent!.setPosition(centerX, centerY);
        }
        // A small hysteresis prevents flicker along the edge of the map.
        let obscured = false;
        for (const ball of active) {
            const p = this.hud.project(ball.position, this.point);
            if (!this.hud.visible(p)) continue;
            const dx = Math.abs(p.x-this.x) - 74*this.zoom;
            const dy = Math.abs(p.y-this.y) - 134*this.zoom;
            const gap = Math.max(dx,dy) - this.hud.diameter(p.z)*.5;
            if (gap < (this.obscured ? 28 : 8)) {
                obscured = true;
                break;
            }
        }
        if (obscured !== this.obscured) {
            this.obscured = obscured;
            this.drawFrame();
        }
        g.clear();
        const x = cue.position.x * scale;
        const y = -cue.position.z * scale;
        // The cone shows the camera heading, independently of the intended shot.
        g.fillColor = color('#c6eccc28');
        g.moveTo(x,y);
        for (let i = -5; i <= 5; i++) {
            const angle = i * .089;
            const dx = (direction.x * Math.cos(angle) - direction.z * Math.sin(angle)) * 52;
            const dz = (direction.z * Math.cos(angle) + direction.x * Math.sin(angle)) * 52;
            g.lineTo(Math.max(-60,Math.min(60,x + dx)), Math.max(-120,Math.min(120,y - dz)));
        }
        g.close();
        g.fill();
        g.strokeColor = color('#ade8cc94');
        g.lineWidth = 1.6;
        g.moveTo(x,y);
        g.lineTo(Math.max(-60,Math.min(60,x + direction.x * 46)),Math.max(-120,Math.min(120,y - direction.z * 46)));
        g.stroke();
        g.strokeColor = color('#fff3c1');
        g.lineWidth = 2;
        for (const segment of path) {
            g.moveTo(segment.start.x*scale,-segment.start.z*scale);
            const endX = Math.max(-60, Math.min(60, segment.end.x*scale));
            const endY = Math.max(-120, Math.min(120, -segment.end.z*scale));
            g.lineTo(endX,endY);
            g.stroke();
            disc(g,endX,endY,3,'#ffcf70');
            if (segment.kind === 'ball') {
                const normal = segment.normal!;
                g.moveTo(segment.end.x*scale,-segment.end.z*scale);
                g.lineTo(Math.max(-60,Math.min(60,(segment.end.x+normal.x*2.6)*scale)),
                    Math.max(-120,Math.min(120,-(segment.end.z+normal.z*2.6)*scale)));
                g.strokeColor = color('#ffcc60');
                g.stroke();
            }
        }
        for (const ball of active) {
            if (ball === cue) continue;
            const px = ball.position.x*scale;
            const py = -ball.position.z*scale;
            if (ball.warning) disc(g,px,py,8,'#ff7369',2);
            if (ball.number === 8) disc(g,px,py,6,'#fff3b8');
            disc(g,px,py,ball.role === 'split' ? 3 : 4.8,colours[ball.number]);
            disc(g,px-1,py+1,1.4,'#ffffffaf');
        }
        disc(g,x,y,8.2,'#ffcf70',1.7);
        disc(g,x,y,5.2,'#fffdf5');
    }
}
