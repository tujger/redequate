import BackendListener from "../common/BackendListener";
import {extra as ExtraListener, posts as PostListener} from "../common/handlers";
import FirebaseBackendServer from "../firebase-server/src/FirebaseBackendServer";
import LocalBackend from "../local/LocalBackend";
import DatabaseBase from "../../../database/src/common/DatabaseBase";

it("stores the path and leaves unimplemented events absent", () => {
    class CreateOnly extends BackendListener {
        constructor(backend) { super(["items", "item_id"], backend); }
        onCreate() {}
    }
    const listener = new CreateOnly({});
    expect(listener.path).toEqual(["items", "item_id"]);
    expect(listener.onCreate).toBeInstanceOf(Function);
    expect(listener.onUpdate).toBeUndefined();
    expect(listener.onDelete).toBeUndefined();
    expect(listener.onRepair).toBeUndefined();
    expect(listener.onRebuild).toBeUndefined();
    expect(listener.onWrite).toBeUndefined();
});

it.each([[ExtraListener, ["extra", "extra_id"]], [PostListener, ["posts", "post_id"]]])(
    "constructs a listener at %j", (Listener, path) => {
        const listener = new Listener({});
        expect(listener).toBeInstanceOf(BackendListener);
        expect(listener.path).toEqual(path);
        for (const name of ["onCreate", "onDelete"]) expect(listener[name]).toBeInstanceOf(Function);
        if (Listener === PostListener) expect(listener.onUpdate).toBeInstanceOf(Function);
        else expect(listener.onUpdate).toBeUndefined();
        expect(listener.onWrite).toBeUndefined();
    }
);

it("keeps the protected backend on each listener instance", () => {
    class ContextListener extends BackendListener {
        constructor(backend) { super(["items", "item_id"], backend); }
        context() { return this.backend; }
    }
    const firstBackend = {}, secondBackend = {};
    const first = new ContextListener(firstBackend), second = new ContextListener(secondBackend);
    expect(first.context()).toBe(firstBackend);
    expect(second.context()).toBe(secondBackend);
    expect(Object.hasOwn(first, "backend")).toBe(true);
});

it.each([
    ["Local", () => new LocalBackend({storageId: "rebuild-checkpoint"})],
    ["Firebase", () => new FirebaseBackendServer()],
])("forwards rebuild and repair events to the %s listener", async (_provider, createBackend) => {
    const prototype = PostListener.prototype;
    const originals = Object.getOwnPropertyDescriptors(prototype);
    const onRepair = vi.fn().mockResolvedValue("repaired");
    const onRebuild = vi.fn().mockResolvedValue("rebuilt");
    const hooks = {onRepair, onRebuild};
    for (const [name, value] of Object.entries(hooks)) {
        Object.defineProperty(prototype, name, {value, configurable: true});
    }
    try {
        const database = new DatabaseBase();
        database.setBackend(createBackend());
        const checkpoint = {index: 3, key: "post", finished: false};

        await expect(database.rebuild(["posts"])).resolves.toBe("rebuilt");
        await database.rebuild(["posts", {tag_id: "BBB"}, "post_id"]);
        await database.rebuild(["posts"], null);
        await database.rebuild(["posts", {tag_id: "BBB"}], checkpoint);

        expect(onRebuild.mock.calls).toEqual([
            [{params: {}}],
            [{params: {tag_id: "BBB"}}],
            [{params: {}, checkpoint: null}],
            [{params: {tag_id: "BBB"}, checkpoint}],
        ]);

        await expect(database.repair(["posts", {tag_id: "BBB"}, {post_id: "AAA"}])).resolves.toBe("repaired");
        expect(onRepair).toHaveBeenCalledExactlyOnceWith({params: {tag_id: "BBB", post_id: "AAA"}});
    } finally {
        for (const name of Object.keys(hooks)) {
            if (originals[name]) Object.defineProperty(prototype, name, originals[name]);
            else delete prototype[name];
        }
    }
});
