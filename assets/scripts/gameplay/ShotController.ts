import { Camera, EventTouch, geometry, input, Input, screen, Vec2, Vec3 } from 'cc';

export class ShotController {
    finger: number | null = null;
    readonly direction = new Vec3();
    power = 0;
    private duration = 0;
    private readonly origin = new Vec2();
    private readonly start = new Vec3();
    private readonly ray = new geometry.Ray();

    constructor(private camera: Camera, private canAim: () => boolean,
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
        this.start.set(this.project(this.origin));
        this.duration = 0;
    }

    private drag(e: EventTouch) {
        if (e.getID() !== this.finger) return;
        const point = e.getLocation();
        const { width, height } = screen.windowSize;
        const fraction = Vec2.distance(point, this.origin) / Math.min(width, height);
        this.direction.set(this.start).subtract(this.project(point));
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
