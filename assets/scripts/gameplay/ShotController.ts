import { Camera, EventTouch, geometry, input, Input, screen, Vec2, Vec3 } from 'cc';

export class ShotController {
    finger: number | null = null;
    readonly direction = new Vec3();
    power = 0;
    private duration = 0;
    private readonly origin = new Vec2();
    private readonly anchor = new Vec3();
    private readonly pull = new Vec2();
    private readonly ray = new geometry.Ray();

    constructor(private camera: Camera, private cue: () => Readonly<Vec3>, private canAim: () => boolean,
        private fire: (impulse: Vec3) => void, private ui: (point: Vec2) => boolean) {}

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

    simulationTime(dt: number) {
        if (this.finger === null) return dt;
        const slow = Math.min(dt, Math.max(0, 3 - this.duration));
        this.duration += dt;
        return dt - slow * 0.85;
    }

    private project(point: Vec2) {
        this.camera.screenPointToRay(point.x, point.y, this.ray);
        return Vec3.scaleAndAdd(new Vec3(), this.ray.o, this.ray.d, -this.ray.o.y / this.ray.d.y);
    }

    private begin(e: EventTouch) {
        if (this.finger !== null || this.ui(e.getLocation()) || !this.canAim()) return;
        this.finger = e.getID();
        this.origin.set(e.getLocation());
        // Anchor the gesture to the projected cue, even if the finger starts elsewhere.
        this.camera.worldToScreen(this.cue(), this.anchor);
        this.duration = 0;
    }

    private drag(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        const point = e.getLocation();
        const { width, height } = screen.windowSize;
        const fraction = Vec2.distance(point, this.origin) / Math.min(width, height);
        // Keep the ray below the horizon on long upward drags. Scaling the entire
        // screen-space line preserves its direction through the cue centre.
        const dx = point.x - this.origin.x;
        const dy = point.y - this.origin.y;
        const scale = Math.min(1, height * .38 / Math.max(1, Math.hypot(dx,dy)));
        this.pull.set(this.anchor.x + dx * scale, this.anchor.y + dy * scale);
        this.direction.set(this.cue()).subtract(this.project(this.pull));
        this.direction.y = 0;
        this.direction.normalize();
        this.power = fraction < 0.02 ? 0 : Math.min(1, fraction * 4);
    }

    private release(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        this.drag(e);
        const power = this.power;
        this.reset();
        if (power && this.canAim()) this.fire(this.direction.clone().multiplyScalar(power * 24));
    }

    private cancelTouch(e: EventTouch) {
        if (e.getID() === this.finger) this.reset();
    }

    reset() {
        this.finger = null;
        this.power = 0;
        this.duration = 0;
    }
}
