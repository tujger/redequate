import createService from "../../../../../src/__tests__/createService";
import {vi} from "vitest";
import {key as dateKey} from "firebase-key";
import FirebaseDatabase from "../../firebase";
import {composeCursor} from "../../common/ComposedDatabaseCursor";
import DatabaseCursor from "../../common/DatabaseCursor";
import DatabaseBase from "../../common/DatabaseBase";
import FirebaseCursor from "../../firebase/cursor";
import {createFirebase} from "../fixtures/firebase";

vi.mock("firebase/database", () => import("../fixtures/firebase").then(module => module.firebaseDatabaseMock()));

let fixture, database, backend;
beforeEach(() => {
    fixture = createFirebase();
    backend = {request: vi.fn(async (_name, _path, value, options) => options.mode === "read"
        ? {value: null, etag: "initial"}
        : {committed: true, value})};
    database = createService(FirebaseDatabase, {firebase: fixture.firebase, backend});
});
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

it("starts before the first record, exposes readonly metadata and has no reset", () => {
    const a = database.cursor(["records"]), b = database.cursor(["records"]);
    expect(a.id).not.toBe(b.id);
    expect(a.order).toBe("asc");expect(a.count).toBe(0);
    expect(a.position).toEqual({index: -1, key: undefined, finished: false});
    expect(a).not.toHaveProperty("reset");
    expect(Reflect.set(a, "count", 99)).toBe(false);
    expect(Reflect.set(a, "order", "desc")).toBe(false);
    expect(Reflect.set(a, "id", "other")).toBe(false);
    expect(() => { a.position.index = 2; }).toThrow();
});
it("treats a trailing array string as identity metadata for pages and subscriptions", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({u1: {name: "Ann"}, u2: {name: "Bob"}}));
    const cursor = database.cursor(["users_public", "user_id"], {orderBy: ["name"]});
    expect(cursor.path).toEqual(["users_public"]);
    expect(await cursor.next(2)).toEqual([
        {key: "u1", value: {name: "Ann"}}, {key: "u2", value: {name: "Bob"}}
    ]);
    expect(fixture.sdk.once.mock.calls[0][0]).toMatchObject({path: "users_public", query: {orderByChild: ["name"]}});
    const events = [];
    const sub = cursor.subscribe(event => events.push(event));
    await flush();
    fixture.emit("child_added", {name: "Cara"}, "u3");
    expect(events).toEqual([{type: "add", entry: {key: "u3", value: {name: "Cara"}}}]);
    sub.unsubscribe();
    expect(database.cursor(["users_public", {user_id: "user_id"}]).path).toEqual(["users_public", {user_id: "user_id"}]);
    expect(database.cursor(["users_public", {user_id: "u1"}]).path).toEqual(["users_public", {user_id: "u1"}]);
});
it("notifies the Discover cursor for a new root post", async () => {
    const cursor = database.cursor(["posts", "post_id"], {orderBy: ["to"], equalTo: 0, order: "desc"});
    const events = [];
    const subscription = cursor.subscribe(event => events.push(event));
    await flush();
    fixture.emit("child_added", {to: 0, text: "second"}, "second");
    expect(fixture.sdk.listeners.find(item => item.type === "child_added").ref.query)
        .toMatchObject({orderByChild: ["to"], equalTo: [0]});
    expect(events).toEqual([{type: "add", entry: {key: "second", value: {to: 0, text: "second"}}}]);
    subscription.unsubscribe();
});
it.each([0, -1, 1.5, NaN, Infinity, "1"])("rejects next(%j) before querying Firebase", async n => {
    await expect(database.cursor(["records"]).next(n)).rejects.toMatchObject({code: "database/invalid-argument"});
    expect(fixture.sdk.once).not.toHaveBeenCalled();
});
it.each([null, [], 1])("rejects invalid options %j", options => {
    expect(() => database.cursor(["records"], options)).toThrow();
});
it.each([
    [{order: "sideways"}], [{orderBy: 1}],
    [{equalTo: false, start: 0}], [{equalTo: 0, end: 1}], [{handle: true}],
])("rejects incompatible selection %j", options => {
    expect(() => database.cursor(["records"], options)).toThrow();
});
it("reads inclusive continuation boundaries without returning the boundary twice", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: 1, b: 2})).mockResolvedValueOnce(fixture.snapshot({b: 2, c: 3}));
    const cursor = database.cursor(["records"]);
    expect(await cursor.next(2)).toEqual([{key: "a", value: 1}, {key: "b", value: 2}]);
    expect(await cursor.next(2)).toEqual([{key: "c", value: 3}]);
    expect(cursor.position).toEqual({index: 2, key: "c", finished: true});expect(cursor.count).toBe(3);
    expect(fixture.sdk.once.mock.calls[1][0].query).toEqual({orderByKey: [], startAt: ["b"], limitToFirst: [3]});
    expect(await cursor.next()).toEqual([]);expect(fixture.sdk.once).toHaveBeenCalledTimes(2);
});
it("keeps all rows when a continuation boundary was deleted", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: 1, b: 2})).mockResolvedValueOnce(fixture.snapshot({c: 3, d: 4, e: 5}));
    const cursor = database.cursor(["records"]);await cursor.next(2);
    expect((await cursor.next(2)).map(entry => entry.key)).toEqual(["c", "d"]);
    expect((await cursor.next()).map(entry => entry.key)).toEqual(["e"]);
    expect(cursor.count).toBe(5);
});
it("uses field value and key for descending continuation", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {score: 5}, b: {score: 5}})).mockResolvedValueOnce(fixture.snapshot({a: {score: 5}}));
    const cursor = database.cursor(["records"], {orderBy: ["score"], order: "desc"});
    expect((await cursor.next(2)).map(entry => entry.key)).toEqual(["b", "a"]);
    expect(await cursor.next(2)).toEqual([]);
    expect(fixture.sdk.once.mock.calls[1][0].query).toEqual({orderByChild: ["score"], endAt: [5, "a"], limitToLast: [3]});
});
it.each([
    [{equalTo: false}, {orderByValue: [], equalTo: [false]}],
    [{orderBy: ["nested", "name"], start: "Al"}, {orderByChild: ["nested/name"], startAt: ["Al"], endAt: ["Al\uf8ff"]}],
    [{orderBy: ["score"], start: 0, end: 5}, {orderByChild: ["score"], startAt: [0], endAt: [5]}],
])("configures selection %j", async (options, expected) => {
    await database.cursor(["records"], options).next();
    const {limitToFirst, ...query} = fixture.sdk.once.mock.calls[0][0].query;
    expect(limitToFirst).toEqual([1]);expect(query).toEqual(expected);
});
it("applies date key bounds before handle even when ordering by a field", async () => {
    const startDate = new Date(1000), endDate = new Date(2000), inside = dateKey(1500, "min");
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({[dateKey(500, "min")]: {score: 1}, [inside]: {score: 2}, [dateKey(3000, "min")]: {score: 3}}));
    const handle = vi.fn();
    const cursor = database.cursor(["records"], {orderBy: ["score"], startDate, endDate, handle});
    expect(await cursor.next(10)).toEqual([{key: inside, value: {score: 2}}]);
    expect(handle).toHaveBeenCalledExactlyOnceWith({key: inside, value: {score: 2}});expect(cursor.count).toBe(1);
    await database.cursor(["records"], {startDate, endDate}).next();
    expect(fixture.sdk.once.mock.calls.at(-1)[0].query).toMatchObject({startAt: [dateKey(startDate, "min")], endAt: [dateKey(endDate, "max")]});
});
it("isolates handle mutations, awaits replacements, skips deletions and rereads saved values", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {n: 1}, b: {n: 2}, c: {n: 3}})).mockResolvedValueOnce(fixture.snapshot({n: 30, resolved: true}));
    const handle = vi.fn(async ({value, key}) => {
        if (key === "a") { value.n = 100; return undefined; }
        if (key === "b") return null;
        return {n: 30};
    });
    const cursor = database.cursor(["records"], {handle});
    expect(await cursor.next(10)).toEqual([{key: "a", value: {n: 1}}, {key: "c", value: {n: 30, resolved: true}}]);
    expect(handle.mock.calls.map(([{key}]) => key)).toEqual(["a", "b", "c"]);
    expect(backend.request.mock.calls).toEqual([
        ["database.update", ["records", "b"], null, {mode: "read"}],
        ["database.update", ["records", "b"], null, {mode: "replace", etag: "initial"}],
        ["database.update", ["records", "c"], null, {mode: "read"}],
        ["database.update", ["records", "c"], {n: 30}, {mode: "replace", etag: "initial"}],
    ]);
    expect(fixture.sdk.set).not.toHaveBeenCalled();
    expect(cursor.count).toBe(2);expect(cursor.position.index).toBe(1);
});
it.each([false, 0, "", [1, 2]])("writes handle replacement %j", async value => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {n: 1}})).mockResolvedValueOnce(fixture.snapshot(value));
    expect(await database.cursor(["records"], {handle: () => value}).next(2)).toEqual([{key: "a", value}]);
});
it.each([{path: []}, {path: ["groups", {group_id: "g1"}, {records: "records"}]}])("uses the injected backend for cursor path %j", async ({path}) => {
    const request = vi.fn(backend.request.getMockImplementation());
    const customDatabase = createService(FirebaseDatabase, {firebase: fixture.firebase,
        backend: {request}});
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {old: true}}))
        .mockResolvedValueOnce(fixture.snapshot({saved: true}));
    expect(await customDatabase.cursor(path, {handle: () => ({saved: true})}).next(2))
        .toEqual([{key: "a", value: {saved: true}}]);
    const childPath = [...path, "a"];
    expect(request.mock.calls).toEqual([
        ["database.update", childPath, null, {mode: "read"}],
        ["database.update", childPath, {saved: true}, {mode: "replace", etag: "initial"}],
    ]);
    expect(backend.request).not.toHaveBeenCalled();
    expect(fixture.sdk.set).not.toHaveBeenCalled();
});
it("retries an ETag conflict without invoking handle again", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {old: true}}))
        .mockResolvedValueOnce(fixture.snapshot({saved: true}));
    backend.request.mockResolvedValueOnce({value: {old: true}, etag: "first"})
        .mockResolvedValueOnce({committed: false, value: {concurrent: true}, etag: "second"});
    const handle = vi.fn(async () => ({saved: true}));
    expect(await database.cursor(["records"], {handle}).next(2)).toEqual([{key: "a", value: {saved: true}}]);
    expect(handle).toHaveBeenCalledTimes(1);
    expect(backend.request.mock.calls).toEqual([
        ["database.update", ["records", "a"], null, {mode: "read"}],
        ["database.update", ["records", "a"], {saved: true}, {mode: "replace", etag: "first"}],
        ["database.update", ["records", "a"], {saved: true}, {mode: "replace", etag: "second"}],
    ]);
});
it("reports conflict exhaustion without invoking handle again", async () => {
    vi.useFakeTimers();
    try {
        fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {old: true}}));
        backend.request.mockResolvedValue({committed: false, value: {}, etag: "conflict"})
            .mockResolvedValueOnce({value: {}, etag: "initial"});
        const handle = vi.fn(() => ({saved: true})), onError = vi.fn();
        const cursor = database.cursor(["records"], {handle, onError});
        const pending = cursor.next();
        await vi.runAllTimersAsync();
        expect(await pending).toBeUndefined();
        expect(backend.request).toHaveBeenCalledTimes(26);
        expect(handle).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({code: "database/conflict"}), "cursor.next", {path: ["records"], n: 1});
        expect(cursor.count).toBe(0);
    } finally {
        vi.useRealTimers();
    }
});
it("does not write when handle returns undefined", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {n: 1}}));
    expect(await database.cursor(["records"], {handle: () => undefined}).next(2))
        .toEqual([{key: "a", value: {n: 1}}]);
    expect(backend.request).not.toHaveBeenCalled();
    expect(fixture.sdk.set).not.toHaveBeenCalled();
});
it.each(["read", "replace"])("reports backend %s errors through cursor onError", async mode => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {old: true}}));
    const error = new Error("backend failed"), onError = vi.fn();
    if (mode === "replace") backend.request.mockResolvedValueOnce({value: {}, etag: "initial"});
    backend.request.mockRejectedValueOnce(error);
    const cursor = database.cursor(["records"], {handle: () => null, onError});
    expect(await cursor.next()).toBeUndefined();
    expect(onError).toHaveBeenCalledExactlyOnceWith(error, "cursor.next", {path: ["records"], n: 1});
    expect(cursor.count).toBe(0);
});
it("retries the failed candidate and counts only batches returned successfully", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: 1, b: 2}));
    const error = new Error("retry"), onError = vi.fn();let fail = true;
    const cursor = database.cursor(["records"], {onError, handle: ({value, key}) => { if (key === "b" && fail) { fail = false; throw error; } }});
    expect(await cursor.next(3)).toBeUndefined();expect(cursor.count).toBe(0);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error, "cursor.next", {path: ["records"], n: 3});
    expect(await cursor.next(3)).toEqual([{key: "b", value: 2}]);expect(cursor.count).toBe(1);
});
it("suppresses baseline events and updates count before delivering live notifications", async () => {
    const cursor = database.cursor(["records"]), events = [];
    const subscription = cursor.subscribe(event => events.push([event, cursor.count]));
    fixture.emit("child_added", 0, "initial");expect(events).toEqual([]);await flush();
    fixture.emit("child_added", {n: 1}, "a");fixture.emit("child_changed", {n: 2}, "a");fixture.emit("child_removed", {n: 2}, "a");
    expect(events).toEqual([
        [{type: "add", entry: {key: "a", value: {n: 1}}}, 1],
        [{type: "change", entry: {key: "a", value: {n: 2}}}, 1],
        [{type: "remove", entry: {key: "a", value: {n: 2}}}, 0],
    ]);
    expect(subscription).toMatchObject({id: cursor.id, subscribed: expect.any(Date), active: true, added: 1, changed: 1, removed: 1});
    expect(cursor.position.index).toBe(-1);subscription.unsubscribe();subscription.unsubscribe();
    expect(subscription.active).toBe(false);expect(fixture.sdk.listeners).toHaveLength(0);
});
it("counts independent deliveries and cleans up a failed composed subscription", async () => {
    const cursor = database.cursor(["records"]), a = cursor.subscribe(vi.fn()), b = cursor.subscribe(vi.fn());await flush();
    fixture.emit("child_added", 1);expect(cursor.count).toBe(2);a.unsubscribe();fixture.emit("child_removed", 1);expect(cursor.count).toBe(1);b.unsubscribe();
    const error = new Error("listen failed"), onError = vi.fn();let registered = 0;
    fixture.sdk.on.mockImplementation(() => { if (++registered === 4) throw error; });
    const composed = database.cursor([{path: ["one"]}, {path: ["two"]}], {onError});
    expect(composed.subscribe(vi.fn())).toBeUndefined();expect(fixture.sdk.listeners).toHaveLength(0);expect(onError).toHaveBeenCalledTimes(1);
});
it("inherits source options and deduplicates equivalent custom cursor paths", async () => {
    const sources = [], options = [];
    const create = (path, effective) => {
        options.push(effective);
        class Source extends DatabaseCursor {
            constructor() { super(path, effective); }
            async next(n) {
                await super.next(n);
                if (this.position.finished) return [];
                this._position = Object.freeze({index: 0, key: "a", finished: true});
                this._count++;
                return [{key: "a", value: path}];
            }
        }
        const source = new Source();sources.push(source);return source;
    };
    const cursor = composeCursor([{path: ["records"], order: "desc"}, {path: ["records"], orderBy: undefined}],
        {orderBy: ["score"], order: "asc"}, create, operation => operation());
    expect(options[0]).toMatchObject({orderBy: ["score"], order: "desc"});expect(options[1].orderBy).toBeUndefined();
    expect(await cursor.next(3)).toEqual([{key: "a", value: ["records"]}]);
    expect(cursor.count).toBe(1);expect(sources.map(source => source.count)).toEqual([1, 1]);expect(cursor.position.finished).toBe(true);
});
it("fills composition buffers once per source and consumes them without per-record reads", async () => {
    fixture.sdk.once.mockImplementation(ref => Promise.resolve(fixture.snapshot(ref.path === "one" ? {a: 1, c: 3, e: 5} : {b: 2, d: 4, f: 6})));
    const cursor = database.cursor([{path: ["one"]}, {path: ["two"]}]);
    expect((await cursor.next(3)).map(entry => entry.key)).toEqual(["a", "b", "c"]);
    expect(cursor.count).toBe(3);
    expect((await cursor.next(3)).map(entry => entry.key)).toEqual(["d", "e", "f"]);
    expect(cursor.count).toBe(6);expect(fixture.sdk.once).toHaveBeenCalledTimes(2);
    expect(fixture.sdk.once.mock.calls.map(([ref]) => ref.query.limitToFirst)).toEqual([[3], [3]]);
});
it("applies date bounds to subscriptions and reports callback/cancellation failures once", async () => {
    const onError = vi.fn(), callback = vi.fn(() => { throw new Error("callback"); });
    const cursor = database.cursor(["records"], {startDate: new Date(1000), endDate: new Date(2000), onError});
    const subscription = cursor.subscribe(callback);await flush();
    fixture.emit("child_added", 1, dateKey(500, "min"));expect(callback).not.toHaveBeenCalled();
    const inside = dateKey(1500, "min");fixture.emit("child_added", 2, inside);
    expect(callback).toHaveBeenCalledExactlyOnceWith({type: "add", entry: {key: inside, value: 2}});
    expect(cursor.count).toBe(1);
    expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({message: "callback"}), "cursor.subscribe", {path: ["records"]});
    const permission = new Error("permission");
    for (const {onError: cancel} of fixture.sdk.listeners) cancel(permission);
    expect(onError).toHaveBeenCalledTimes(2);
    subscription.unsubscribe();
});
it("retains staged source results across a suppressed composition failure", async () => {
    const onError = vi.fn();
    class Source extends DatabaseCursor {
        fail = false;
        async next(n) {
            await super.next(n);
            if (this.fail) { this.fail = false; throw new Error("second failed"); }
            if (this.position.finished) return [];
            this._position = Object.freeze({index: 0, key: "a", finished: true});
            this._count++;
            return [{key: "a", value: 1}];
        }
    }
    const first = new Source(["one"], {}), second = new Source(["two"], {});second.fail = true;
    const owner = new DatabaseBase({onError});
    const cursor = composeCursor([first, second], {onError}, vi.fn(), owner.run.bind(owner));
    expect(await cursor.next(2)).toBeUndefined();
    expect(first.count).toBe(1);expect(second.count).toBe(0);expect(cursor.count).toBe(0);expect(onError).toHaveBeenCalledTimes(1);
    expect(await cursor.next(2)).toEqual([{key: "a", value: 1}, {key: "a", value: 1}]);
    expect(cursor.count).toBe(2);
});

it.each(["asc", "desc"])("fills %s pages while skipping missing nested fields before handle", async order => {
    const handle = vi.fn();
    const missing = fixture.snapshot({a: {}, b: {nested: {}}});
    const valid = {c: {nested: {score: false}}, d: {nested: {score: 0}}, e: {nested: {score: ""}}};
    fixture.sdk.once.mockResolvedValueOnce(missing)
        .mockResolvedValueOnce(fixture.snapshot(order === "asc" ? {b: {}, ...valid} : {...valid, a: {}}))
        .mockResolvedValueOnce(fixture.snapshot({}));
    const cursor = database.cursor(["records"], {orderBy: ["nested", "score"], order, handle});
    const entries = [...await cursor.next(2), ...await cursor.next(2)];
    expect(entries.map(entry => entry.key)).toEqual(order === "asc" ? ["c", "d", "e"] : ["e", "d", "c"]);
    expect(handle.mock.calls.map(([entry]) => entry.key)).toEqual(entries.map(entry => entry.key));
    expect(cursor.count).toBe(3);
    expect(cursor.position.finished).toBe(true);
});
it("does not skip falsy whole values with root orderBy", async () => {
    const orderBy = [];
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: false, b: 0, c: ""}));
    expect(await database.cursor(["records"], {orderBy}).next(10)).toEqual([
        {key: "a", value: false}, {key: "b", value: 0}, {key: "c", value: ""}
    ]);
});
it("tracks ordered-field appearance and disappearance without initial subscription notifications", async () => {
    const notify = vi.fn();
    const subscription = database.cursor(["records"], {orderBy: ["nested", "score"]}).subscribe(notify);
    fixture.emit("child_added", {nested: {score: 0}}, "existing");
    fixture.emit("child_added", {}, "missing");
    await flush();
    expect(notify).not.toHaveBeenCalled();
    fixture.emit("child_changed", {nested: {score: false}}, "missing");
    fixture.emit("child_changed", {}, "existing");
    fixture.emit("child_changed", {nested: {score: ""}}, "missing");
    fixture.emit("child_removed", {nested: {score: ""}}, "missing");
    fixture.emit("child_removed", {}, "existing");
    expect(notify.mock.calls.map(([event]) => event)).toEqual([
        {type: "add", entry: {key: "missing", value: {nested: {score: false}}}},
        {type: "remove", entry: {key: "existing", value: {nested: {score: 0}}}},
        {type: "change", entry: {key: "missing", value: {nested: {score: ""}}}},
        {type: "remove", entry: {key: "missing", value: {nested: {score: ""}}}}
    ]);
    subscription.unsubscribe();
});
it("omits a replacement that no longer contains the ordered field", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: {score: 1}}))
        .mockResolvedValueOnce(fixture.snapshot({text: "changed"}, "a"))
        .mockResolvedValueOnce(fixture.snapshot({}));
    const cursor = database.cursor(["records"], {orderBy: ["score"], handle: () => ({text: "changed"})});
    expect(await cursor.next()).toEqual([]);
    expect(cursor.count).toBe(0);
});

it("accepts the native firebase context directly without an adapter", async () => {
    fixture.sdk.once.mockResolvedValueOnce(fixture.snapshot({a: 1, b: 2}))
        .mockResolvedValueOnce(fixture.snapshot({b: 2, c: 3}));
    const cursor = new FirebaseCursor(["records", "record_id"], {},
        {backend, database, firebase: fixture.firebase});
    expect(cursor.path).toEqual(["records"]);
    expect(await cursor.next(2)).toEqual([{key: "a", value: 1}, {key: "b", value: 2}]);
    expect(await cursor.next(2)).toEqual([{key: "c", value: 3}]);
    expect(cursor.position.finished).toBe(true);
    expect(fixture.sdk.once.mock.calls[1][0].query)
        .toEqual({orderByKey: [], startAt: ["b"], limitToFirst: [3]});
});
