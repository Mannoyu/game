import { Camera, EventTouch, geometry, input, Input, screen, Vec2, Vec3 } from 'cc';

const STROKE = .055;

export class ShotController {
    finger: number | null = null;
    readonly direction = new Vec3();
    power = 0;
    private stroke = 0;
    contact = false;

    get striking() { return this.stroke > 0; }
    get drawPower() { return this.striking ? this.power * (1 - (1 - this.stroke / STROKE) ** 2) : this.power; }
    private readonly origin = new Vec2();
    private readonly anchor = new Vec3();
    private readonly pull = new Vec2();
    private readonly ray = new geometry.Ray();

    constructor(private camera: Camera, private cue: () => Readonly<Vec3>, private canAim: () => boolean,
        private claim: () => void, private fire: (impulse: Vec3) => void, private ui: (point: Vec2) => boolean) {}

    enable() {
        input.on(Input.EventType.TOUCH_START, this.begin, this);
        input.on(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.on(Input.EventType.TOUCH_END, this.release, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
    }

    disable() {
        input.off(Input.EventType.TOUCH_START, this.begin, this);
        input.off(Input.EventType.TOUCH_MOVE, this.drag, this);
        input.off(Input.EventType.TOUCH_END, this.release, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
        this.reset();
    }

    // Commit the impulse on the frame where the tip reaches the ball.
    updateStroke(dt: number) {
        this.contact = false;
        if (!this.striking) return;
        this.stroke = Math.max(0, this.stroke - dt);
        if (this.striking) return;
        if (this.canAim()) {
            this.contact = true;
            this.fire(this.direction.clone().multiplyScalar(this.power * 24));
        }
        this.power = 0;
    }

    private project(point: Vec2) {
        this.camera.screenPointToRay(point.x, point.y, this.ray);
        return Vec3.scaleAndAdd(new Vec3(), this.ray.o, this.ray.d, -this.ray.o.y / this.ray.d.y);
    }

    private begin(e: EventTouch) {
        if (this.striking || this.finger !== null || this.ui(e.getLocation()) || !this.canAim()) return;
        this.finger = e.getID();
        this.origin.set(e.getLocation());
    }

    private drag(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        const point = e.getLocation();
        const { width, height } = screen.windowSize;
        const fraction = Vec2.distance(point, this.origin) / Math.min(width, height);
        if (fraction < .02) {
            this.power = 0;
            return;
        }
        if (!this.power) {
            if (!this.canAim()) return;
            this.claim();
            this.camera.worldToScreen(this.cue(), this.anchor);
        }
        // Keep the ray below the horizon on long upward drags. Scaling the entire
        // screen-space line preserves its direction through the cue centre.
        const dx = point.x - this.origin.x;
        const dy = point.y - this.origin.y;
        const scale = Math.min(1, height * .38 / Math.max(1, Math.hypot(dx,dy)));
        this.pull.set(this.anchor.x + dx * scale, this.anchor.y + dy * scale);
        this.direction.set(this.cue()).subtract(this.project(this.pull));
        this.direction.y = 0;
        this.direction.normalize();
        this.power = Math.min(1, fraction * 4);
    }

    private release(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        this.drag(e);
        this.finger = null;
        if (this.power && this.canAim()) this.stroke = STROKE;
        else this.reset();
    }

    private cancelTouch(e: EventTouch) {
        if (e.getID() === this.finger) this.reset();
    }

    reset() {
        this.finger = null;
        this.power = this.stroke = 0;
        this.contact = false;
    }
}
